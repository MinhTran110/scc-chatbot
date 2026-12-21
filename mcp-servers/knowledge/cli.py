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
            entities_by_id = {}
            relationships_by_id = {}
            for chunk in chunks:
                chunk_entities = extract_entities(chunk)
                for entity in chunk_entities:
                    current = entities_by_id.get(entity.entity_id)
                    if current:
                        entities_by_id[entity.entity_id] = type(entity)(
                            entity.entity_id, entity.entity_type, entity.canonical_name,
                            tuple(dict.fromkeys((*current.aliases, *entity.aliases))),
                            tuple(dict.fromkeys((*current.source_chunk_ids, *entity.source_chunk_ids))),
                        )
                    else:
                        entities_by_id[entity.entity_id] = entity
                for relationship in extract_supported_relationships(chunk, chunk_entities):
                    relationships_by_id[relationship.relationship_id] = relationship
            entities = list(entities_by_id.values())
            relationships = list(relationships_by_id.values())
            store.upsert(document, chunks, entities, relationships)
        print(f"ingested documents={len(store.documents)} chunks={len(store.chunks)} entities={len(store.entities)}")
    else:
        import json
        print(json.dumps(search_knowledge(store, args.query, config.max_results), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
