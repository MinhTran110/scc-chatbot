# Knowledge Ingestion Specification — Initial Slice

Supported local source types: Markdown, text, HTML, Python, JSON, YAML and TOML.

Each document receives:

- stable document ID derived from source URI;
- SHA-256 content hash;
- source type, title, version placeholder and access scope;
- deterministic chunks with parent ID, ordinal and chunk hash.

Re-ingesting unchanged content is a no-op at the document level. Changed content updates the document and upserts chunks. Deletion/tombstones and production cross-store transactions are follow-up work before production ingestion.

For the Neo4j mapping, every entity mention retains its source chunk/document context, and every extracted relationship is initially an unverified assertion. The current `Entity` and `Relationship` models do not yet carry all graph lifecycle fields; see `NEO4J_SCHEMA_SPEC.md` before implementing an adapter.
