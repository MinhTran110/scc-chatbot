from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any


@dataclass(frozen=True)
class SourceDocument:
    document_id: str
    source_uri: str
    title: str
    source_type: str
    content_hash: str
    version: str | None = None
    access_scope: str = "default"
    metadata: dict[str, Any] = field(default_factory=dict)
    source_commit: str | None = None
    manifest_sha256: str | None = None
    authority: str = "unknown"
    status: str = "unknown"
    corpus_namespace: str = "chatbot-development"

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class DocumentChunk:
    chunk_id: str
    document_id: str
    parent_id: str | None
    ordinal: int
    text: str
    content_hash: str
    metadata: dict[str, Any] = field(default_factory=dict)
    source_commit: str | None = None
    manifest_sha256: str | None = None
    authority: str = "unknown"
    status: str = "unknown"
    corpus_namespace: str = "chatbot-development"

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class Entity:
    entity_id: str
    entity_type: str
    canonical_name: str
    aliases: tuple[str, ...] = ()
    source_chunk_ids: tuple[str, ...] = ()

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class Relationship:
    relationship_id: str
    subject_id: str
    predicate: str
    object_id: str
    source_chunk_id: str
    evidence_text: str
    verification_status: str = "unverified"

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class Evidence:
    chunk_id: str
    document_id: str
    source_uri: str
    title: str
    excerpt: str
    score: float
    provenance: dict[str, Any]

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)
