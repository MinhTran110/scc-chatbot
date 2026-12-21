from __future__ import annotations

import math
import re
from collections import Counter

from .models import DocumentChunk, Evidence, SourceDocument


AUTHORITY_BOOST = {
    "high_for_declared_sql_behavior": 1.20,
    "high_for_scope_and_promotion_boundaries": 1.20,
    "high_for_time_semantics_with_scope": 1.15,
    "high_bounded_scope": 1.10,
    "candidate_authoritative_technical_source": 1.15,
    "candidate_canonical_overview": 1.10,
    "high_with_scope_metadata": 1.10,
    "medium_high_contract_not_runtime_proof": 1.00,
    "medium_shadow_only_until_promotion": 0.90,
}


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
            document = documents[chunk.document_id]
            lexical_score = score / math.sqrt(max(len(_tokens(chunk.text)), 1))
            authority = AUTHORITY_BOOST.get(document.metadata.get("authority", document.authority), 1.0)
            scored.append((lexical_score * authority, chunk))
    scored.sort(key=lambda item: (-item[0], item[1].chunk_id))
    return [
        Evidence(chunk_id=chunk.chunk_id, document_id=chunk.document_id, source_uri=documents[chunk.document_id].source_uri,
                 title=documents[chunk.document_id].title, excerpt=chunk.text[:500], score=float(score),
                 provenance={"retrieval": "lexical", "content_hash": chunk.content_hash,
                             "document_content_hash": documents[chunk.document_id].content_hash,
                             "source_commit": documents[chunk.document_id].source_commit,
                             "manifest_sha256": documents[chunk.document_id].manifest_sha256,
                             "authority": documents[chunk.document_id].authority,
                             "status": documents[chunk.document_id].status,
                             "corpus_namespace": documents[chunk.document_id].corpus_namespace,
                             "access_scope": documents[chunk.document_id].access_scope})
        for score, chunk in scored[:limit]
    ]


def reciprocal_rank_fusion(result_sets: list[list[Evidence]], limit: int = 10, k: int = 60) -> list[Evidence]:
    fused: dict[str, tuple[float, Evidence]] = {}
    for results in result_sets:
        for rank, evidence in enumerate(results, 1):
            previous, _ = fused.get(evidence.chunk_id, (0.0, evidence))
            fused[evidence.chunk_id] = (previous + 1 / (k + rank), evidence)
    return [evidence for _, evidence in sorted(fused.values(), key=lambda item: -item[0])[:limit]]
