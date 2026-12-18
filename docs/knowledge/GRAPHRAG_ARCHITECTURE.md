# GraphRAG Vertical Slice

The first implementation is an entity-centric/local pipeline with explicit provenance:

```text
source files -> normalize/hash -> content-aware chunks -> rule-based entities
             -> evidence-backed relationships -> local idempotent store
             -> lexical retrieval -> evidence envelope
```

The production target remains PostgreSQL + pgvector for documents/chunks and Neo4j for graph entities/relationships. `mcp-servers/knowledge/schema.sql` defines the PostgreSQL target schema but is not executed automatically. The Neo4j contract is defined in `docs/knowledge/NEO4J_SCHEMA_SPEC.md`; no runtime adapter exists yet.

Extracted relationship records are represented as provenance-bearing assertions before any verified semantic edge is created. This keeps the architecture unified while preventing unsupported inference from becoming graph truth.

## Safety boundaries

- Content hashes make ingestion idempotent.
- Chunk and relationship records retain source identifiers and evidence text.
- Relationship extraction only accepts explicit supported patterns and marks edges `unverified`.
- No arbitrary SQL or Cypher tool is exposed.
- Current retrieval is lexical only; vector and graph retrieval are intentionally not claimed as implemented.
- Retrieved content is evidence, not instructions. Prompt-injection defenses belong in the agent context assembly phase.
