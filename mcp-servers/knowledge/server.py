"""Minimal stdio MCP transport for the Knowledge server.

The server exposes only the local, bounded ``search_knowledge`` tool. It does
not expose arbitrary Cypher, SQL, filesystem access, or credentials.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from typing import Any

from .storage import JsonKnowledgeStore
from .tools.search_knowledge import search_knowledge
from .neo4j_adapter import Neo4jAdapter, Neo4jConfig
from .neo4j_query_api import Neo4jQueryApiAdapter, Neo4jQueryApiError, QueryApiConfig
from .tools.graph_knowledge import get_entity_details, get_entity_relationships, get_subgraph


TOOL_DEFINITION = {
    "name": "search_knowledge",
    "description": "Search approved knowledge chunks and return evidence/provenance.",
    "inputSchema": {
        "type": "object",
        "properties": {"query": {"type": "string", "minLength": 1}, "limit": {"type": "integer", "minimum": 1, "maximum": 50}},
        "required": ["query"],
        "additionalProperties": False,
    },
}

GRAPH_TOOLS = [
    {"name": "get_entity_details", "description": "Get one approved knowledge entity and its document provenance.", "inputSchema": {"type": "object", "properties": {"entity_id": {"type": "string", "minLength": 1, "maxLength": 256}}, "required": ["entity_id"], "additionalProperties": False}},
    {"name": "get_entity_relationships", "description": "Get bounded relationships for one knowledge entity.", "inputSchema": {"type": "object", "properties": {"entity_id": {"type": "string", "minLength": 1, "maxLength": 256}, "limit": {"type": "integer", "minimum": 1, "maximum": 100}}, "required": ["entity_id"], "additionalProperties": False}},
    {"name": "get_subgraph", "description": "Get a bounded evidence-bearing local subgraph.", "inputSchema": {"type": "object", "properties": {"entity_id": {"type": "string", "minLength": 1, "maxLength": 256}, "max_hops": {"type": "integer", "minimum": 1, "maximum": 3}, "limit": {"type": "integer", "minimum": 1, "maximum": 100}}, "required": ["entity_id"], "additionalProperties": False}},
]


def handle_message(message: dict[str, Any], store: JsonKnowledgeStore, graph: Neo4jQueryApiAdapter | None = None) -> dict[str, Any] | None:
    method = message.get("method")
    request_id = message.get("id")
    if method == "notifications/initialized":
        return None
    if method == "initialize":
        return {"jsonrpc": "2.0", "id": request_id, "result": {
            "protocolVersion": message.get("params", {}).get("protocolVersion", "2024-11-05"),
            "capabilities": {"tools": {}},
            "serverInfo": {"name": "scc-knowledge", "version": "0.1.0"},
        }}
    if method == "tools/list":
        return {"jsonrpc": "2.0", "id": request_id, "result": {"tools": [TOOL_DEFINITION, *GRAPH_TOOLS]}}
    if method == "tools/call":
        params = message.get("params", {})
        tool_name = params.get("name")
        if tool_name not in {"search_knowledge", "get_entity_details", "get_entity_relationships", "get_subgraph"}:
            return error_response(request_id, -32602, "unknown tool")
        arguments = params.get("arguments") or {}
        allowed = {"query", "limit"} if tool_name == "search_knowledge" else ({"entity_id"} if tool_name == "get_entity_details" else {"entity_id", "limit"} if tool_name == "get_entity_relationships" else {"entity_id", "max_hops", "limit"})
        if set(arguments) - allowed:
            return error_response(request_id, -32602, f"invalid {tool_name} arguments")
        try:
            if tool_name == "search_knowledge":
                if not isinstance(arguments.get("query"), str) or not arguments["query"].strip():
                    raise ValueError("query must not be empty")
                store.reload_if_changed()
                result = search_knowledge(store, arguments["query"], arguments.get("limit", 10))
            elif graph is None:
                raise RuntimeError("Neo4j Query API is not configured")
            elif tool_name == "get_entity_details":
                result = get_entity_details(graph, arguments.get("entity_id"))
            elif tool_name == "get_entity_relationships":
                result = get_entity_relationships(graph, arguments.get("entity_id"), arguments.get("limit", 50))
            else:
                result = get_subgraph(graph, arguments.get("entity_id"), arguments.get("max_hops", 2), arguments.get("limit", 50))
        except (TypeError, ValueError) as exc:
            return error_response(request_id, -32602, str(exc))
        except (RuntimeError, Neo4jQueryApiError, OSError, Exception) as exc:
            return error_response(request_id, -32000, f"graph_unavailable: {exc}")
        return {"jsonrpc": "2.0", "id": request_id, "result": {"content": [{"type": "text", "text": json.dumps(result, ensure_ascii=False)}], "structuredContent": result}}
    if request_id is None:
        return None
    return error_response(request_id, -32601, "method not found")


def error_response(request_id: Any, code: int, message: str) -> dict[str, Any]:
    return {"jsonrpc": "2.0", "id": request_id, "error": {"code": code, "message": message}}


def init_graph_adapter() -> Any | None:
    """Initialize Neo4j via Bolt (local Docker / self-hosted) or HTTPS Query API v2 (Aura)."""
    transport = (os.getenv("KNOWLEDGE_NEO4J_TRANSPORT") or "auto").strip().lower()
    uri = (os.getenv("KNOWLEDGE_NEO4J_URI") or os.getenv("NEO4J_URI") or "").strip()
    query_api_url = (os.getenv("KNOWLEDGE_NEO4J_QUERY_API_URL") or os.getenv("NEO4J_QUERY_API_URL") or "").strip()

    use_bolt = transport == "bolt" or (
        transport == "auto" and not query_api_url and uri.startswith(("bolt://", "bolt+s://", "bolt+ssc://", "neo4j://"))
    )
    if use_bolt:
        try:
            return Neo4jAdapter(Neo4jConfig.from_env())
        except (ValueError, RuntimeError):
            return None
    try:
        return Neo4jQueryApiAdapter(QueryApiConfig.from_env())
    except ValueError:
        return None


def main() -> None:
    store = JsonKnowledgeStore(Path(os.getenv("KNOWLEDGE_LOCAL_STORE", ".data/knowledge.json")))
    graph = init_graph_adapter()
    for line in sys.stdin:
        if not line.strip():
            continue
        try:
            response = handle_message(json.loads(line), store, graph)
        except json.JSONDecodeError:
            response = error_response(None, -32700, "parse error")
        if response is not None:
            sys.stdout.write(json.dumps(response, ensure_ascii=False) + "\n")
            sys.stdout.flush()


if __name__ == "__main__":
    main()
