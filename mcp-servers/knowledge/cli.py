from __future__ import annotations

import argparse
from pathlib import Path

from .config import config
from .extraction import extract_entities, extract_supported_relationships
from .ingestion import ingest_directory
from .storage import JsonKnowledgeStore
from .tools.search_knowledge import search_knowledge


def main() -> None:
    parser = argparse.ArgumentParser(description="SCC knowledge ingestion and retrieval vertical slice")
    sub = parser.add_subparsers(dest="command", required=True)
    ingest = sub.add_parser("ingest")
    ingest.add_argument("source", type=Path)
    ingest.add_argument("--store", type=Path, default=Path(".data/knowledge.json"))
    search = sub.add_parser("search")
    search.add_argument("query")
    search.add_argument("--store", type=Path, default=Path(".data/knowledge.json"))
    args = parser.parse_args()
    store = JsonKnowledgeStore(args.store)
    if args.command == "ingest":
        for document, chunks in ingest_directory(args.source, config.chunk_size, config.chunk_overlap):
            entities = [entity for chunk in chunks for entity in extract_entities(chunk)]
            relationships = [relationship for chunk in chunks for relationship in extract_supported_relationships(chunk, extract_entities(chunk))]
            store.upsert(document, chunks, entities, relationships)
        print(f"ingested documents={len(store.documents)} chunks={len(store.chunks)} entities={len(store.entities)}")
    else:
        import json
        print(json.dumps(search_knowledge(store, args.query, config.max_results), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
