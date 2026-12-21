"""Approved Phase 1 document/chunk pilot ingestion.

This command writes only the namespace-specific JSON store from the approved
manifest. It does not connect to Neo4j and does not modify the chatbot store.
"""

from __future__ import annotations

import hashlib
import json
import sys
import uuid
from pathlib import Path

from .extraction import extract_entities, extract_supported_relationships
from .ingestion import chunk_text, load_document
from .storage import JsonKnowledgeStore


def ingest(manifest_path: Path, output_store: Path, report_path: Path) -> dict:
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    if manifest.get("status") != "APPROVED_PHASE_1_DOCUMENT_CHUNK_PILOT":
        raise RuntimeError("manifest is not approved for Phase 1 document/chunk pilot")
    if manifest.get("corpus_namespace") != "scc-operational-pilot":
        raise RuntimeError("unexpected pilot namespace")
    if manifest.get("owner_approval", {}).get("status") != "APPROVED":
        raise RuntimeError("owner approval is required")
    run_id = f"pilot-ingest-{uuid.uuid4().hex}"
    root = Path(manifest["source_repository"])
    store = JsonKnowledgeStore(output_store)
    documents = []
    for entry in manifest["documents"]:
        path = root / entry["path"]
        if hashlib.sha256(path.read_bytes()).hexdigest() != entry["sha256"]:
            raise RuntimeError(f"source hash mismatch: {entry['path']}")
        document = load_document(path, root)
        document = type(document)(**{**document.to_dict(), "source_commit": manifest["source_commit"], "manifest_sha256": entry["sha256"], "authority": entry["authority"], "status": entry["status"], "corpus_namespace": manifest["corpus_namespace"]})
        chunks = chunk_text(document, path.read_text(encoding="utf-8"))
        chunks = [type(chunk)(**{**chunk.to_dict(), "source_commit": manifest["source_commit"], "manifest_sha256": entry["sha256"], "authority": entry["authority"], "status": entry["status"], "corpus_namespace": manifest["corpus_namespace"]}) for chunk in chunks]
        entities = [entity for chunk in chunks for entity in extract_entities(chunk)]
        relationships = [relationship for chunk in chunks for relationship in extract_supported_relationships(chunk, extract_entities(chunk))]
        store.upsert(document, chunks, entities, relationships)
        documents.append({"path": entry["path"], "document_id": document.document_id, "chunks": len(chunks), "entities": len({e.entity_id for e in entities}), "relationships": len({r.relationship_id for r in relationships})})
    report = {"status": "INGESTED_PHASE_1_DOCUMENT_CHUNK_PILOT", "ingestion_run_id": run_id, "namespace": manifest["corpus_namespace"], "store": str(output_store), "neo4j_writes": False, "documents": documents, "totals": {"documents": len(store.documents), "chunks": len(store.chunks), "entities": len(store.entities), "relationships": len(store.relationships)}}
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    return report


if __name__ == "__main__":
    if len(sys.argv) != 4:
        raise SystemExit("usage: python -m knowledge.pilot_ingest MANIFEST STORE REPORT")
    result = ingest(Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]))
    print(json.dumps(result, ensure_ascii=False, indent=2))
