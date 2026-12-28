"""Neo4j Aura Query API v2 adapter for the K1 runtime foundation.

This is the preferred K1 transport when Bolt/Neo4j Driver connectivity is
unreliable. It deliberately exposes only controlled operations and sends all
Cypher values as parameters over HTTPS.
"""

from __future__ import annotations

import base64
import json
import os
import urllib.error
import urllib.request
from dataclasses import dataclass
from typing import Any

from .neo4j_schema import SCHEMA_STATEMENTS, validate_label, validate_properties, validate_relationship_type


@dataclass(frozen=True)
class QueryApiConfig:
    url: str
    username: str
    password: str
    database: str = "neo4j"
    timeout_seconds: float = 15.0

    @classmethod
    def from_env(cls) -> "QueryApiConfig":
        url = os.getenv("KNOWLEDGE_NEO4J_QUERY_API_URL") or os.getenv("NEO4J_QUERY_API_URL")
        # Aura also exposes a database URL in the console. Deriving it from the
        # Bolt URI keeps local setup simple when only the Aura host is supplied.
        if not url:
            uri = os.getenv("KNOWLEDGE_NEO4J_URI") or os.getenv("NEO4J_URI")
            if uri:
                host = uri.split("//", 1)[-1].split("/", 1)[0]
                url = f"https://{host}/db/{{database}}/query/v2"
        username = os.getenv("KNOWLEDGE_NEO4J_USERNAME") or os.getenv("NEO4J_USERNAME")
        password = os.getenv("KNOWLEDGE_NEO4J_PASSWORD") or os.getenv("NEO4J_PASSWORD")
        database = os.getenv("KNOWLEDGE_NEO4J_DATABASE") or os.getenv("NEO4J_DATABASE") or "neo4j"
        if not url or not username or not password:
            raise ValueError("Neo4j Query API configuration requires URL, username, and password")
        return cls(url=url.replace("{database}", database), username=username, password=password, database=database,
                   timeout_seconds=float(os.getenv("NEO4J_QUERY_API_TIMEOUT_SECONDS", "15")))


class Neo4jQueryApiError(RuntimeError):
    pass


class Neo4jQueryApiAdapter:
    transport_name = "query_api"

    def __init__(self, config: QueryApiConfig):
        self.config = config

    def query(self, statement: str, parameters: dict[str, Any] | None = None) -> list[dict[str, Any]]:
        return self._request(statement, parameters)

    def _request(self, statement: str, parameters: dict[str, Any] | None = None) -> list[dict[str, Any]]:
        payload = json.dumps({"statement": statement, "parameters": parameters or {}}).encode("utf-8")
        token = base64.b64encode(f"{self.config.username}:{self.config.password}".encode()).decode("ascii")
        request = urllib.request.Request(
            self.config.url,
            data=payload,
            method="POST",
            headers={"Authorization": f"Basic {token}", "Content-Type": "application/json", "Accept": "application/json"},
        )
        try:
            with urllib.request.urlopen(request, timeout=self.config.timeout_seconds) as response:
                body = json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            raise Neo4jQueryApiError(f"Neo4j Query API HTTP error: {exc.code}") from exc
        except (urllib.error.URLError, TimeoutError) as exc:
            raise Neo4jQueryApiError("Neo4j Query API connection failed") from exc
        errors = body.get("errors") or []
        if errors:
            raise Neo4jQueryApiError(f"Neo4j Query API query failed: {errors[0].get('code', 'unknown')}")
        data = body.get("data", {})
        fields = data.get("fields", [])
        values = data.get("values", [])
        if fields:
            return [dict(zip(fields, row)) for row in values]
        return values

    def close(self) -> None:
        """Keep the adapter lifecycle-compatible with the Driver adapter."""
        return None

    def verify_connectivity(self) -> dict[str, Any]:
        values = self._request("RETURN 1 AS ok, $database AS database", {"database": self.config.database})
        row = values[0] if values else {}
        return {"ok": row.get("ok") == 1, "database": row.get("database", self.config.database), "transport": "query_api"}

    def inspect_schema(self) -> dict[str, list[dict[str, Any]]]:
        return {"constraints": self._request("SHOW CONSTRAINTS"), "indexes": self._request("SHOW INDEXES")}

    def find_duplicate_ids(self) -> list[dict[str, Any]]:
        return self._request(
            "MATCH (n:KnowledgeEntity) WHERE n.entity_id IS NOT NULL "
            "WITH n.entity_id AS entity_id, count(n) AS count WHERE count > 1 "
            "RETURN entity_id, count ORDER BY entity_id"
        )

    def inspect_graph_inventory(self) -> dict[str, list[dict[str, Any]]]:
        """Return bounded label and relationship-type inventories."""
        return {
            "labels": self._request("CALL db.labels() YIELD label RETURN label ORDER BY label"),
            "relationship_types": self._request(
                "CALL db.relationshipTypes() YIELD relationshipType "
                "RETURN relationshipType ORDER BY relationshipType"
            ),
        }

    def upsert_node(self, label: str, identity_key: str, identity_value: str, properties: dict[str, Any]) -> dict[str, Any]:
        validate_label(label)
        validate_properties(properties)
        if identity_key not in {"entity_id", "document_id", "chunk_id", "assertion_id"}:
            raise ValueError("identity key is not approved")
        rows = self._request(f"MERGE (n:{label} {{{identity_key}: $identity_value}}) SET n += $properties RETURN n", {
            "identity_value": identity_value, "properties": properties,
        })
        if not rows:
            return {}
        row = rows[0]
        if isinstance(row, list):
            row = row[0] if row else {}
        return row.get("n", row) if isinstance(row, dict) else {}

    def upsert_relationship(self, relationship_type: str, subject_id: str, object_id: str, properties: dict[str, Any]) -> dict[str, Any]:
        validate_relationship_type(relationship_type)
        validate_properties(properties)
        relationship_id = properties.get("relationship_id") or f"{subject_id}|{relationship_type}|{object_id}"
        rows = self._request(f"""
            MATCH (subject:KnowledgeEntity {{entity_id: $subject_id}})
            MATCH (object:KnowledgeEntity {{entity_id: $object_id}})
            MERGE (subject)-[r:{relationship_type} {{relationship_id: $relationship_id}}]->(object)
            SET r += $properties
            RETURN r
        """, {"subject_id": subject_id, "object_id": object_id, "relationship_id": relationship_id,
               "properties": {**properties, "relationship_id": relationship_id}})
        if not rows:
            raise ValueError("relationship endpoints must exist")
        row = rows[0]
        if isinstance(row, list):
            row = row[0] if row else {}
        return row.get("r", row) if isinstance(row, dict) else {}

    def apply_schema(self) -> int:
        for statement in SCHEMA_STATEMENTS:
            self._request(statement)
        return len(SCHEMA_STATEMENTS)

    def cleanup_test_prefix(self, prefix: str) -> int:
        if not prefix.startswith("k1_test_"):
            raise ValueError("cleanup is restricted to k1_test_ prefix")
        rows = self._request(
            "MATCH (n) WHERE any(key IN keys(n) WHERE toString(n[key]) STARTS WITH $prefix) "
            "WITH collect(n) AS nodes, count(n) AS count "
            "FOREACH (node IN nodes | DETACH DELETE node) RETURN count",
            {"prefix": prefix},
        )
        return int(rows[0].get("count", 0)) if rows else 0

    def rollback_probe(self, entity_id: str) -> dict[str, Any]:
        """Verify Aura auto-commit rollback for one failing Cypher statement.

        Query API v2 is used here as a single auto-commit transaction. The
        statement creates only a test-prefixed node and deliberately fails
        afterwards; the caller verifies that the node does not remain.
        """
        if not entity_id.startswith("k1_test_"):
            raise ValueError("rollback probe is restricted to k1_test_ prefix")
        try:
            self._request(
                "CREATE (n:KnowledgeEntity {entity_id: $entity_id, entity_type: 'Service'}) "
                "RETURN 1 / 0 AS forced_failure",
                {"entity_id": entity_id},
            )
        except Neo4jQueryApiError:
            pass
        else:
            raise AssertionError("rollback probe unexpectedly succeeded")
        remaining = self._request(
            "MATCH (n:KnowledgeEntity {entity_id: $entity_id}) RETURN count(n) AS count",
            {"entity_id": entity_id},
        )
        count = int(remaining[0].get("count", 0)) if remaining else 0
        return {"rolled_back": count == 0, "remaining": count}
