"""Read-only dry-run for the SCC Tier 1 pilot corpus.

The command reads the manifest and source repository, then emits only a report.
It never writes the Knowledge Store, PostgreSQL, or Neo4j.
"""

from __future__ import annotations

import hashlib
import json
import sys
import uuid
from pathlib import Path

from .extraction import extract_entities, extract_supported_relationships
from .ingestion import chunk_text, load_document


def dry_run(manifest_path: Path, output_path: Path) -> dict:
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    run_id = f"pilot-dry-run-{uuid.uuid4().hex}"
    root = Path(manifest["source_repository"])
    documents = []
    totals = {"documents": 0, "chunks": 0, "entities": 0, "relationship_assertions": 0}
    all_entities: dict[str, dict] = {}
    all_relationships: dict[str, dict] = {}

    for entry in manifest["documents"]:
        path = root / entry["path"]
        raw = path.read_text(encoding="utf-8")
        actual_hash = hashlib.sha256(path.read_bytes()).hexdigest()
        document = load_document(path, root)
        chunks = chunk_text(document, raw)
        entities = [entity for chunk in chunks for entity in extract_entities(chunk)]
        relationships = [
            relationship
            for chunk in chunks
            for relationship in extract_supported_relationships(chunk, extract_entities(chunk))
        ]
        for entity in entities:
            all_entities[entity.entity_id] = entity.to_dict()
        for relationship in relationships:
            all_relationships[relationship.relationship_id] = relationship.to_dict()
        row = {
            "path": entry["path"],
            "title": entry["title"],
            "source_status": entry["status"],
            "manifest_sha256": entry["sha256"],
            "actual_sha256": actual_hash,
            "hash_match": actual_hash == entry["sha256"],
            "document_id": document.document_id,
            "content_hash": document.content_hash,
            "chunks": len(chunks),
            "entities": sorted({entity.entity_id for entity in entities}),
            "relationship_assertions": sorted({relationship.relationship_id for relationship in relationships}),
        }
        documents.append(row)
        totals["documents"] += 1
        totals["chunks"] += len(chunks)
        totals["entities"] += len({entity.entity_id for entity in entities})
        totals["relationship_assertions"] += len({relationship.relationship_id for relationship in relationships})

    report = {
        "status": "DRY_RUN_ONLY",
        "ingestion_run_id": run_id,
        "corpus_namespace": manifest.get("corpus_namespace", "unknown"),
        "excluded_namespaces": manifest.get("excluded_namespaces", []),
        "owner_approval_status": manifest.get("owner_approval", {}).get("status", "UNKNOWN"),
        "manifest": str(manifest_path),
        "source_repository": str(root),
        "source_commit": manifest["source_commit"],
        "writes_performed": False,
        "totals": totals,
        "hash_mismatches": [row["path"] for row in documents if not row["hash_match"]],
        "entity_registry": sorted(all_entities.values(), key=lambda item: item["entity_id"]),
        "relationship_assertions": sorted(all_relationships.values(), key=lambda item: item["relationship_id"]),
        "documents": documents,
    }
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    return report


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("usage: python -m knowledge.pilot_dry_run MANIFEST OUTPUT")
    result = dry_run(Path(sys.argv[1]), Path(sys.argv[2]))
    print(json.dumps({"status": result["status"], "ingestion_run_id": result["ingestion_run_id"], "corpus_namespace": result["corpus_namespace"], "owner_approval_status": result["owner_approval_status"], "totals": result["totals"], "hash_mismatches": result["hash_mismatches"], "writes_performed": result["writes_performed"]}, ensure_ascii=False, indent=2))
