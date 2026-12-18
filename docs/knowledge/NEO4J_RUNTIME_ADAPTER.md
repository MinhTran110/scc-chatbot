# Neo4j Runtime Adapter (K1)

**Implementation status:** PARTIAL — Query API and Driver adapters are implemented; Aura runtime verification is BLOCKED until non-secret connection configuration is available in the environment.

## Transport decision

K1 prefers the Neo4j Aura Query API over Bolt/Neo4j Driver when Driver connectivity is unstable. The Query API adapter uses HTTPS, Basic authentication from environment variables, parameterized Cypher, and the same allowlisted schema operations. The Neo4j Python Driver remains optional/legacy for environments where Bolt is stable; it is not required by the Query API path.

## Architecture

`mcp-servers/knowledge/neo4j_adapter.py` wraps the official Neo4j Python Driver. It uses driver-managed sessions through `execute_query`, parameterized values, and a controlled query registry. Dynamic labels and relationship types are never accepted directly from users; they are checked against `neo4j_schema.py` allowlists.

The adapter is intentionally limited to K1:

- connectivity verification and graceful close;
- node create/upsert, retrieval and property update;
- relationship upsert/retrieval with existing `KnowledgeEntity` endpoints;
- schema inspection and idempotent bootstrap;
- duplicate-ID preflight;
- registered read queries only.

It does not implement ingestion, entity resolution, traversal retrieval, verification workflow, deletion/tombstones, PostgreSQL integration, embeddings or MCP transport.

## Configuration

Use environment variables; never commit or print these values:

```text
KNOWLEDGE_NEO4J_URI=neo4j+s://<aura-host>
KNOWLEDGE_NEO4J_USERNAME=<username>
KNOWLEDGE_NEO4J_PASSWORD=<password>
KNOWLEDGE_NEO4J_DATABASE=neo4j
```

`NEO4J_URI`, `NEO4J_USERNAME`, `NEO4J_PASSWORD`, and `NEO4J_DATABASE` are accepted as fallback names. Aura normally requires encrypted `neo4j+s`/`neo4j+ssc` connectivity.

The Query API URL may be supplied explicitly as `KNOWLEDGE_NEO4J_QUERY_API_URL` or `NEO4J_QUERY_API_URL`. If omitted, it is derived from the Aura host as:

```text
https://<aura-host>/db/<database>/query/v2
```

## Schema operations

`apply_schema()` executes the approved constraints/indexes from `NEO4J_SCHEMA_SPEC.md` with `IF NOT EXISTS`. Before running it against Aura, call `inspect_schema()` and `find_duplicate_ids()`. Existing graph data is never deleted or rewritten by these methods. A conflicting existing constraint/index must be investigated rather than dropped.

## Testing

Unit tests, which do not prove runtime connectivity:

```bash
PYTHONPATH=mcp-servers python3 -m unittest discover -s mcp-servers/knowledge/tests -v
```

Runtime integration tests require an explicitly configured Aura environment and an isolated test database/data scope. They must create records with a unique test prefix and delete only those records after the test. No runtime integration test was run when the required configuration was unavailable.

## Safe runtime command

With credentials injected into the process environment, run from the repository root. The K1 check uses the HTTPS Query API and therefore does not require the optional `neo4j` Python package:

```bash
PYTHONPATH=mcp-servers python3 -m knowledge.scripts.neo4j_k1_check
```

This performs connectivity, schema and duplicate-ID inspection without changing graph data. Schema application is explicitly opt-in:

```bash
PYTHONPATH=mcp-servers python3 -m knowledge.scripts.neo4j_k1_check --apply-schema
```

The command blocks schema application when duplicate canonical IDs are found. It does not delete, recreate, or overwrite existing graph data. Output is JSON and excludes credential values.

An isolated CRUD integration check is also available:

```bash
PYTHONPATH=mcp-servers python3 -m knowledge.scripts.neo4j_k1_integration
```

It inventories labels/relationship types, creates two uniquely prefixed test entities, checks idempotent upsert/update, creates and reads a `DEPENDS_ON` relationship, verifies missing endpoints fail, executes a deliberate failing single-statement rollback probe, and removes only records under its generated `k1_test_` prefix. Query API v2 auto-commit rollback is verified for the failing statement; multi-statement session transactions remain outside this adapter.
