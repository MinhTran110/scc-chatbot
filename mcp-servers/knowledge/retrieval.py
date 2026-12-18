from __future__ import annotations

import math
import re
from collections import Counter

from .models import DocumentChunk, Evidence, SourceDocument


def _tokens(text: str) -> list[str]:
    return re.findall(r"[\w-]+", text.lower())


def lexical_search(query: str, chunks: list[DocumentChunk], documents: dict[str, SourceDocument], limit: int = 10) -> list[Evidence]:
    query_terms = Counter(_tokens(query))
    if not query_terms:
        return []
    scored: list[tuple[float, DocumentChunk]] = []
    for chunk in chunks:
        terms = Counter(_tokens(chunk.text))
        score = sum(min(terms[t], q) for t, q in query_terms.items())
        if score:
            scored.append((score / math.sqrt(max(len(_tokens(chunk.text)), 1)), chunk))
    scored.sort(key=lambda item: (-item[0], item[1].chunk_id))
    return [
        Evidence(chunk_id=chunk.chunk_id, document_id=chunk.document_id, source_uri=documents[chunk.document_id].source_uri,
                 title=documents[chunk.document_id].title, excerpt=chunk.text[:500], score=float(score),
                 provenance={"retrieval": "lexical", "content_hash": chunk.content_hash})
        for score, chunk in scored[:limit]
    ]


def reciprocal_rank_fusion(result_sets: list[list[Evidence]], limit: int = 10, k: int = 60) -> list[Evidence]:
    fused: dict[str, tuple[float, Evidence]] = {}
    for results in result_sets:
        for rank, evidence in enumerate(results, 1):
            previous, _ = fused.get(evidence.chunk_id, (0.0, evidence))
            fused[evidence.chunk_id] = (previous + 1 / (k + rank), evidence)
    return [evidence for _, evidence in sorted(fused.values(), key=lambda item: -item[0])[:limit]]
