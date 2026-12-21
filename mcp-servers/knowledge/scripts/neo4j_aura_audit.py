"""Independent read-only Neo4j Aura audit package entrypoint."""

from __future__ import annotations

import json
import sys

from ..neo4j_query_api import Neo4jQueryApiAdapter, QueryApiConfig, Neo4jQueryApiError


def main() -> int:
    try:
        adapter = Neo4jQueryApiAdapter(QueryApiConfig.from_env())
        result = {
            "status": "CONNECTED",
            "connectivity": adapter.verify_connectivity(),
            "schema": adapter.inspect_schema(),
            "inventory": adapter.inspect_graph_inventory(),
            "duplicate_entity_ids": adapter.find_duplicate_ids(),
            "counts": adapter._request("MATCH (n) RETURN labels(n) AS labels, count(n) AS count ORDER BY count DESC"),
            "lineage_relationships": adapter._request(
                "MATCH (a)-[r]->(b) WHERE type(r) IN "
                "['CONTAINS_TABLE','HAS_COLUMN','PERSISTS_RAW_CDR_TO','PERSISTS_SHADOW_OUTPUT_TO',"
                "'PUBLISHES_TO','WRITES_TO','USES_FIELD','USES_MECHANISM','USES_PROCESSING_RULE',"
                "'CONSUMED_BY','REQUIRES_SUCCESSFUL','CONFIGURED_FOR_WINDOW'] "
                "RETURN labels(a) AS from_labels, properties(a) AS from_properties, type(r) AS relationship, "
                "properties(r) AS relationship_properties, labels(b) AS to_labels, properties(b) AS to_properties LIMIT 100"
            ),
            "knowledge_entity_graph": adapter._request(
                "MATCH (n:KnowledgeEntity)-[r]-(m) RETURN n.entity_id AS entity_id, type(r) AS relationship, "
                "labels(m) AS neighbor_labels, properties(m) AS neighbor LIMIT 100"
            ),
            "writes_performed": False,
        }
        adapter.close()
        print(json.dumps(result, ensure_ascii=False, default=str, indent=2))
        return 0
    except (ValueError, Neo4jQueryApiError, OSError) as exc:
        print(json.dumps({"status": "BLOCKED", "writes_performed": False, "error_type": type(exc).__name__, "message": str(exc)}, ensure_ascii=False))
        return 2


if __name__ == "__main__":
    sys.exit(main())
