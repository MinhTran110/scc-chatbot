from __future__ import annotations

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class KnowledgeConfig:
    chunk_size: int = 1200
    chunk_overlap: int = 150
    max_results: int = 10
    postgres_dsn: str | None = os.getenv("KNOWLEDGE_POSTGRES_DSN")
    neo4j_uri: str | None = os.getenv("KNOWLEDGE_NEO4J_URI")


config = KnowledgeConfig(
    chunk_size=int(os.getenv("KNOWLEDGE_CHUNK_SIZE", "1200")),
    chunk_overlap=int(os.getenv("KNOWLEDGE_CHUNK_OVERLAP", "150")),
    max_results=int(os.getenv("KNOWLEDGE_MAX_RESULTS", "10")),
)
