from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from .models import DocumentChunk, Entity, Relationship, SourceDocument


class JsonKnowledgeStore:
    """Deterministic local store for development and tests.

    Production adapters should persist the same records in PostgreSQL/pgvector and
    Neo4j. Content hashes make document ingestion idempotent.
    """

    def __init__(self, path: Path):
        self.path = path
        self.documents: dict[str, dict[str, Any]] = {}
        self.chunks: dict[str, dict[str, Any]] = {}
        self.entities: dict[str, dict[str, Any]] = {}
        self.relationships: dict[str, dict[str, Any]] = {}
        if path.exists():
            data = json.loads(path.read_text(encoding="utf-8"))
            for key in ("documents", "chunks", "entities", "relationships"):
                getattr(self, key).update(data.get(key, {}))

    def upsert(self, document: SourceDocument, chunks: list[DocumentChunk], entities: list[Entity], relationships: list[Relationship]) -> bool:
        changed = self.documents.get(document.document_id, {}).get("content_hash") != document.content_hash
        self.documents[document.document_id] = document.to_dict()
        for chunk in chunks:
            self.chunks[chunk.chunk_id] = chunk.to_dict()
        for entity in entities:
            self.entities[entity.entity_id] = entity.to_dict()
        for relationship in relationships:
            self.relationships[relationship.relationship_id] = relationship.to_dict()
        self.flush()
        return changed

    def flush(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps({"documents": self.documents, "chunks": self.chunks, "entities": self.entities, "relationships": self.relationships}, indent=2, ensure_ascii=False), encoding="utf-8")

    def chunk_records(self) -> list[DocumentChunk]:
        return [DocumentChunk(**value) for value in self.chunks.values()]

    def document_records(self) -> dict[str, SourceDocument]:
        return {key: SourceDocument(**value) for key, value in self.documents.items()}
