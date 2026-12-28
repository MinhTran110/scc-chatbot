from __future__ import annotations

from typing import Any

from ..neo4j_query_api import Neo4jQueryApiAdapter


def _envelope(
    tool: str,
    data: dict[str, Any],
    evidence: list[dict[str, Any]],
    limitations: list[str] | None = None,
    transport: str = "query_api",
) -> dict[str, Any]:
    source = "neo4j_local" if transport == "bolt" else "neo4j_aura"
    return {
        "tool": tool,
        "status": "success",
        "data": data,
        "evidence": evidence,
        "provenance": [{"source": source, "transport": transport, **item} for item in evidence],
        "limitations": limitations or [],
        "generated_at": "runtime",
        "request_id": "mcp",
    }


def _run_query(adapter: Any, statement: str, parameters: dict[str, Any]) -> list[dict[str, Any]]:
    if hasattr(adapter, "query"):
        return adapter.query(statement, parameters)
    return adapter._request(statement, parameters)


def get_entity_details(adapter: Any, entity_id: str) -> dict:
    if not isinstance(entity_id, str) or not entity_id.strip() or len(entity_id) > 256:
        raise ValueError("entity_id must be a non-empty string up to 256 characters")
    transport = getattr(adapter, "transport_name", "query_api")
    rows = _run_query(
        adapter,
        "MATCH (n:KnowledgeEntity {entity_id: $entity_id}) "
        "OPTIONAL MATCH (n)-[:DOCUMENTED_IN]->(d:Document) "
        "RETURN properties(n) AS n, collect(d.document_id) AS document_ids",
        {"entity_id": entity_id},
    )
    if not rows:
        return _envelope("get_entity_details", {"entity": None}, [], ["entity_not_found"], transport=transport)
    row = rows[0]
    entity = row.get("n", {})
    evidence = [{"entity_id": entity_id, "document_ids": [d for d in row.get("document_ids", []) if d]}]
    return _envelope("get_entity_details", {"entity": entity}, evidence, transport=transport)


def get_entity_relationships(adapter: Any, entity_id: str, limit: int = 50) -> dict:
    if not isinstance(entity_id, str) or not entity_id.strip() or len(entity_id) > 256:
        raise ValueError("entity_id must be a non-empty string up to 256 characters")
    if not isinstance(limit, int) or not 1 <= limit <= 100:
        raise ValueError("limit must be between 1 and 100")
    transport = getattr(adapter, "transport_name", "query_api")
    rows = _run_query(
        adapter,
        "MATCH (n:KnowledgeEntity {entity_id: $entity_id})-[r]-(other:KnowledgeEntity) "
        "RETURN type(r) AS relationship_type, properties(r) AS relationship, "
        "other.entity_id AS other_id LIMIT $limit",
        {"entity_id": entity_id, "limit": limit},
    )
    evidence = [{"entity_id": entity_id, "other_id": row.get("other_id"), "relationship_type": row.get("relationship_type")} for row in rows]
    return _envelope("get_entity_relationships", {"relationships": rows}, evidence, transport=transport)


def get_subgraph(adapter: Any, entity_id: str, max_hops: int = 2, limit: int = 50) -> dict:
    if not isinstance(entity_id, str) or not entity_id.strip() or len(entity_id) > 256:
        raise ValueError("entity_id must be a non-empty string up to 256 characters")
    if not isinstance(max_hops, int) or not 1 <= max_hops <= 3:
        raise ValueError("max_hops must be between 1 and 3")
    if not isinstance(limit, int) or not 1 <= limit <= 100:
        raise ValueError("limit must be between 1 and 100")
    transport = getattr(adapter, "transport_name", "query_api")
    rows = _run_query(
        adapter,
        f"MATCH p=(start:KnowledgeEntity {{entity_id: $entity_id}})-[*1..{max_hops}]-(node:KnowledgeEntity) "
        "WITH p, node LIMIT $limit "
        "RETURN [x IN nodes(p) | properties(x)] AS nodes, "
        "[x IN relationships(p) | {type: type(x), properties: properties(x)}] AS relationships",
        {"entity_id": entity_id, "limit": limit},
    )
    evidence = [{"entity_id": entity_id, "path_index": index} for index, _ in enumerate(rows)]
    return _envelope(
        "get_subgraph",
        {"paths": rows, "max_hops": max_hops},
        evidence,
        [f"path depth is bounded to {max_hops} hops by the approved query"],
        transport=transport,
    )
