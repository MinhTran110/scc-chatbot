"""Neo4j runtime foundation.

This module intentionally contains no ingestion, resolution, traversal, or MCP
transport. It provides bounded CRUD and schema bootstrap operations only.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Any, Callable

from .neo4j_schema import (
    APPROVED_LABELS,
    APPROVED_RELATIONSHIPS,
    SCHEMA_STATEMENTS,
    validate_label,
    validate_properties,
    validate_relationship_type,
)

try:  # Keep local ingestion/tests usable without the optional driver installed.
    from neo4j import Driver, GraphDatabase
except ImportError:  # pragma: no cover - exercised in environments without neo4j
    Driver = Any  # type: ignore[misc,assignment]
    GraphDatabase = None


@dataclass(frozen=True)
class Neo4jConfig:
    uri: str
    username: str
    password: str
    database: str = "neo4j"
    encrypted: bool = True

    @classmethod
    def from_env(cls) -> "Neo4jConfig":
        uri = os.getenv("KNOWLEDGE_NEO4J_URI") or os.getenv("NEO4J_URI")
        username = os.getenv("KNOWLEDGE_NEO4J_USERNAME") or os.getenv("NEO4J_USERNAME")
        password = os.getenv("KNOWLEDGE_NEO4J_PASSWORD") or os.getenv("NEO4J_PASSWORD")
        if not uri or not username or not password:
            raise ValueError("Neo4j configuration requires URI, username, and password")
        return cls(uri=uri, username=username, password=password,
                   database=os.getenv("KNOWLEDGE_NEO4J_DATABASE", os.getenv("NEO4J_DATABASE", "neo4j")))


class Neo4jAdapter:
    transport_name = "bolt"

    def __init__(self, config: Neo4jConfig, driver: Driver | None = None):
        if driver is None and GraphDatabase is None:
            raise RuntimeError("neo4j package is required for the Neo4j runtime adapter")
        self.config = config
        self._driver = driver or GraphDatabase.driver(config.uri, auth=(config.username, config.password))

    @staticmethod
    def _serialize(value: Any) -> Any:
        if isinstance(value, dict):
            return {k: Neo4jAdapter._serialize(v) for k, v in value.items()}
        if isinstance(value, (list, tuple)):
            return [Neo4jAdapter._serialize(v) for v in value]
        if hasattr(value, "items") and not isinstance(value, (str, bytes)):
            try:
                return {k: Neo4jAdapter._serialize(v) for k, v in dict(value).items()}
            except Exception:
                return str(value)
        return value

    def query(self, statement: str, parameters: dict[str, Any] | None = None) -> list[dict[str, Any]]:
        result = self._driver.execute_query(statement, database_=self.config.database, **(parameters or {}))
        return [self._serialize(record.data()) for record in result.records]

    def _request(self, statement: str, parameters: dict[str, Any] | None = None) -> list[dict[str, Any]]:
        return self.query(statement, parameters)

    def close(self) -> None:
        self._driver.close()

    def verify_connectivity(self) -> dict[str, Any]:
        self._driver.verify_connectivity()
        result = self._driver.execute_query(
            "RETURN 1 AS ok, $database AS database", database_=self.config.database, database=self.config.database
        )
        record = result.records[0]
        return {"ok": bool(record["ok"]), "database": record["database"]}

    def _execute(self, query: str, **params: Any):
        return self._driver.execute_query(query, database_=self.config.database, **params)

    def upsert_node(self, label: str, identity_key: str, identity_value: str, properties: dict[str, Any]) -> dict[str, Any]:
        validate_label(label)
        validate_properties(properties)
        if identity_key not in {"entity_id", "document_id", "chunk_id", "assertion_id"}:
            raise ValueError("identity key is not approved")
        query = f"MERGE (n:{label} {{{identity_key}: $identity_value}}) SET n += $properties RETURN n"
        result = self._execute(query, identity_value=identity_value, properties=properties)
        return dict(result.records[0]["n"])

    def get_node(self, label: str, identity_key: str, identity_value: str) -> dict[str, Any] | None:
        validate_label(label)
        if identity_key not in {"entity_id", "document_id", "chunk_id", "assertion_id"}:
            raise ValueError("identity key is not approved")
        result = self._execute(f"MATCH (n:{label} {{{identity_key}: $identity_value}}) RETURN n", identity_value=identity_value)
        return dict(result.records[0]["n"]) if result.records else None

    def update_node(self, label: str, identity_key: str, identity_value: str, properties: dict[str, Any]) -> dict[str, Any] | None:
        validate_label(label)
        validate_properties(properties)
        if identity_key not in {"entity_id", "document_id", "chunk_id", "assertion_id"}:
            raise ValueError("identity key is not approved")
        result = self._execute(
            f"MATCH (n:{label} {{{identity_key}: $identity_value}}) SET n += $properties RETURN n",
            identity_value=identity_value, properties=properties,
        )
        return dict(result.records[0]["n"]) if result.records else None

    def upsert_relationship(self, relationship_type: str, subject_id: str, object_id: str, properties: dict[str, Any]) -> dict[str, Any]:
        validate_relationship_type(relationship_type)
        validate_properties(properties)
        query = f"""
        MATCH (subject:KnowledgeEntity {{entity_id: $subject_id}})
        MATCH (object:KnowledgeEntity {{entity_id: $object_id}})
        MERGE (subject)-[r:{relationship_type} {{relationship_id: $relationship_id}}]->(object)
        SET r += $properties
        RETURN r
        """
        relationship_id = properties.get("relationship_id") or f"{subject_id}|{relationship_type}|{object_id}"
        result = self._execute(query, subject_id=subject_id, object_id=object_id,
                               relationship_id=relationship_id, properties={**properties, "relationship_id": relationship_id})
        if not result.records:
            raise ValueError("relationship endpoints must be existing KnowledgeEntity nodes")
        return dict(result.records[0]["r"])

    def get_relationships(self, entity_id: str, relationship_type: str | None = None) -> list[dict[str, Any]]:
        suffix = ""
        if relationship_type:
            validate_relationship_type(relationship_type)
            suffix = f":{relationship_type}"
        result = self._execute(
            f"MATCH (n:KnowledgeEntity {{entity_id: $entity_id}})-[r{suffix}]-(other:KnowledgeEntity) "
            "RETURN r, other.entity_id AS other_id", entity_id=entity_id,
        )
        return [{"relationship": dict(record["r"]), "other_id": record["other_id"]} for record in result.records]

    def apply_schema(self) -> list[str]:
        applied = []
        for statement in SCHEMA_STATEMENTS:
            self._execute(statement)
            applied.append(statement)
        return applied

    def inspect_schema(self) -> dict[str, list[dict[str, Any]]]:
        constraints = self._execute("SHOW CONSTRAINTS").records
        indexes = self._execute("SHOW INDEXES").records
        return {"constraints": [record.data() for record in constraints], "indexes": [record.data() for record in indexes]}

    def find_duplicate_ids(self) -> list[dict[str, Any]]:
        result = self._execute(
            "MATCH (n:KnowledgeEntity) WHERE n.entity_id IS NOT NULL "
            "WITH n.entity_id AS entity_id, count(n) AS count WHERE count > 1 "
            "RETURN entity_id, count ORDER BY entity_id"
        )
        return [record.data() for record in result.records]

    def run_read(self, query_name: str, parameters: dict[str, Any] | None = None) -> list[dict[str, Any]]:
        """Run only registered, application-owned read queries."""
        queries: dict[str, str] = {
            "entity_by_id": "MATCH (n:KnowledgeEntity {entity_id: $entity_id}) RETURN n",
            "entity_neighbors": "MATCH (n:KnowledgeEntity {entity_id: $entity_id})-[r]-(other:KnowledgeEntity) RETURN r, other",
        }
        if query_name not in queries:
            raise ValueError("unknown controlled graph query")
        result = self._execute(queries[query_name], **(parameters or {}))
        return [record.data() for record in result.records]
