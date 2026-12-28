"""Controlled Neo4j Driver adapter used by the local Neo4j 5 profile."""

from __future__ import annotations

from typing import Any

from .neo4j_adapter import Neo4jAdapter, Neo4jConfig


class Neo4jDriverAdapter:
    """Expose the graph-tool request shape over the official Python Driver."""

    transport = "bolt"

    def __init__(self, config: Neo4jConfig):
        self._adapter = Neo4jAdapter(config)

    def close(self) -> None:
        self._adapter.close()

    def verify_connectivity(self) -> dict[str, Any]:
        return {**self._adapter.verify_connectivity(), "transport": self.transport}

    def _request(self, statement: str, parameters: dict[str, Any] | None = None) -> list[dict[str, Any]]:
        result = self._adapter._execute(statement, **(parameters or {}))
        return [record.data() for record in result.records]
