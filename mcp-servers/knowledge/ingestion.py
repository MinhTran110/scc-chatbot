from __future__ import annotations

import hashlib
import re
from pathlib import Path

from .models import DocumentChunk, SourceDocument


SUPPORTED_SUFFIXES = {".md", ".txt", ".html", ".py", ".json", ".yaml", ".yml", ".toml"}


def sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def normalize_text(text: str) -> str:
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    return re.sub(r"[ \t]+\n", "\n", text).strip()


def infer_title(path: Path, text: str) -> str:
    for line in text.splitlines():
        if line.startswith("#"):
            return line.lstrip("# ").strip()
    return path.stem.replace("_", " ").replace("-", " ").title()


def load_document(path: Path, root: Path | None = None) -> SourceDocument:
    raw = path.read_text(encoding="utf-8")
    text = normalize_text(raw)
    relative = path.relative_to(root) if root else path
    source_uri = relative.as_posix()
    return SourceDocument(
        document_id=sha256_text(source_uri)[:24],
        source_uri=source_uri,
        title=infer_title(path, text),
        source_type=path.suffix.lstrip(".") or "text",
        content_hash=sha256_text(text),
        metadata={"path": source_uri, "size_bytes": len(raw.encode("utf-8"))},
    )


def chunk_text(document: SourceDocument, text: str, chunk_size: int = 1200, overlap: int = 150) -> list[DocumentChunk]:
    if chunk_size <= 0 or overlap < 0 or overlap >= chunk_size:
        raise ValueError("chunk_size must be positive and overlap must be smaller than chunk_size")
    normalized = normalize_text(text)
    chunks: list[DocumentChunk] = []
    start = 0
    ordinal = 0
    while start < len(normalized):
        end = min(len(normalized), start + chunk_size)
        if end < len(normalized):
            boundary = normalized.rfind("\n\n", start, end)
            if boundary > start + chunk_size // 2:
                end = boundary
        part = normalized[start:end].strip()
        if part:
            chunks.append(DocumentChunk(
                chunk_id=f"{document.document_id}:{ordinal}",
                document_id=document.document_id,
                parent_id=document.document_id,
                ordinal=ordinal,
                text=part,
                content_hash=sha256_text(part),
                metadata={"start": start, "end": end},
            ))
            ordinal += 1
        if end >= len(normalized):
            break
        start = max(end - overlap, start + 1)
    return chunks


def ingest_directory(root: Path, chunk_size: int = 1200, overlap: int = 150) -> list[tuple[SourceDocument, list[DocumentChunk]]]:
    result = []
    for path in sorted(p for p in root.rglob("*") if p.is_file() and p.suffix.lower() in SUPPORTED_SUFFIXES):
        document = load_document(path, root)
        result.append((document, chunk_text(document, path.read_text(encoding="utf-8"), chunk_size, overlap)))
    return result
