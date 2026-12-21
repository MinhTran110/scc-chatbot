from __future__ import annotations

from ..retrieval import lexical_search
from ..storage import JsonKnowledgeStore


def search_knowledge(store: JsonKnowledgeStore, query: str, limit: int = 10) -> dict:
    if not query.strip():
        raise ValueError("query must not be empty")
    limit = max(1, min(limit, 50))
    evidence = lexical_search(query, store.chunk_records(), store.document_records(), limit)
    return {
        "tool": "search_knowledge",
        "status": "success",
        "data": {"results": [item.to_dict() for item in evidence]},
        "evidence": [item.to_dict() for item in evidence],
        "provenance": [{"chunk_id": item.chunk_id, "document_id": item.document_id, "source_uri": item.source_uri, **item.provenance} for item in evidence],
        "limitations": ["Current vertical slice uses lexical retrieval; vector/graph adapters are not enabled."],
        "generated_at": "runtime",
        "request_id": "local",
    }
