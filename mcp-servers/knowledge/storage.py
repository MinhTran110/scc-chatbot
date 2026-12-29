from __future__ import annotations

import json
import os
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
        self._mtime_ns: int | None = None
        self._load_from_disk()

    def _load_from_disk(self) -> None:
        if not self.path.exists():
            self._mtime_ns = None
            return
        stat = self.path.stat()
        data = json.loads(self.path.read_text(encoding="utf-8"))
        for key in ("documents", "chunks", "entities", "relationships"):
            target = getattr(self, key)
            target.clear()
            target.update(data.get(key, {}))
        self._mtime_ns = stat.st_mtime_ns

    def reload_if_changed(self) -> bool:
        """Hot-reload store into memory when background reindex atomically replaces the file."""
        if not self.path.exists():
            return False
        try:
            current_mtime = self.path.stat().st_mtime_ns
        except OSError:
            return False
        if self._mtime_ns == current_mtime:
            return False
        try:
            self._load_from_disk()
            return True
        except Exception:
            return False

    def upsert(
        self,
        document: SourceDocument,
        chunks: list[DocumentChunk],
        entities: list[Entity],
        relationships: list[Relationship],
        *,
        auto_flush: bool = True,
    ) -> bool:
        changed = self.documents.get(document.document_id, {}).get("content_hash") != document.content_hash
        self.documents[document.document_id] = document.to_dict()
        for chunk in chunks:
            self.chunks[chunk.chunk_id] = chunk.to_dict()
        for entity in entities:
            self.entities[entity.entity_id] = entity.to_dict()
        for relationship in relationships:
            self.relationships[relationship.relationship_id] = relationship.to_dict()
        if auto_flush:
            self.flush()
        return changed

    def flush(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        payload = json.dumps(
            {
                "documents": self.documents,
                "chunks": self.chunks,
                "entities": self.entities,
                "relationships": self.relationships,
            },
            indent=2,
            ensure_ascii=False,
        )
        tmp_path = self.path.with_name(f".{self.path.name}.{os.getpid()}.tmp")
        tmp_path.write_text(payload, encoding="utf-8")
        os.replace(tmp_path, self.path)
        try:
            self._mtime_ns = self.path.stat().st_mtime_ns
        except OSError:
            pass

    def chunk_records(self) -> list[DocumentChunk]:
        return [DocumentChunk(**value) for value in self.chunks.values()]

    def document_records(self) -> dict[str, SourceDocument]:
        return {key: SourceDocument(**value) for key, value in self.documents.items()}
