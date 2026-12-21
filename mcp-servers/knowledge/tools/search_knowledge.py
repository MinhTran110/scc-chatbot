from __future__ import annotations

from ..retrieval import lexical_search
from ..storage import JsonKnowledgeStore


def _is_evaluation_only(source_uri: str, metadata: dict) -> bool:
    normalized = source_uri.lower().replace("\\", "/")
    return (
        normalized.endswith("golden_questions.json")
        or "/evaluation/" in normalized
        or "/evaluations/" in normalized
        or metadata.get("evaluation_only") is True
    )


def search_knowledge(store: JsonKnowledgeStore, query: str, limit: int = 10) -> dict:
    if not query.strip():
        raise ValueError("query must not be empty")
    limit = max(1, min(limit, 50))
    documents = store.document_records()
    chunks = [
        chunk for chunk in store.chunk_records()
        if documents.get(chunk.document_id)
        and not _is_evaluation_only(documents[chunk.document_id].source_uri, documents[chunk.document_id].metadata)
        and not _is_evaluation_only(chunk.metadata.get("source_uri", ""), chunk.metadata)
    ]
    evidence = lexical_search(query, chunks, documents, limit)
    return {
        "tool": "search_knowledge",
        "status": "success",
        "data": {"results": [item.to_dict() for item in evidence]},
        "evidence": [item.to_dict() for item in evidence],
        "provenance": [{"chunk_id": item.chunk_id, "document_id": item.document_id, "source_uri": item.source_uri, **item.provenance} for item in evidence],
        "limitations": ["Evaluation-only JSON artifacts are excluded from operational retrieval.", "Current vertical slice uses lexical retrieval; vector/graph adapters are not enabled."],
        "generated_at": "runtime",
        "request_id": "local",
    }
