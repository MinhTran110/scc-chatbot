# Neo4j Knowledge Graph Schema Specification (K0)

**Status:** Design specification only. No Neo4j runtime adapter, migration, or database change is implemented by K0.

## 1. Purpose and boundaries

Neo4j is the graph store in the single entity-centric/local GraphRAG architecture. PostgreSQL + pgvector remains the document, chunk, metadata and embedding store. This specification defines the graph identity, provenance, verification and lifecycle contract; it does not implement retrieval or Metrics MCP.

Only facts supported by an evidence-bearing source may enter the graph. Extracted relationships are not automatically operational truth.

## 2. Canonical identity

### 2.1 Entity IDs

Every canonical entity uses:

```text
{normalized_entity_type}:{canonical_name}
```

Examples from the current extractor are `error:503_CONGESTION` and `carrier:VIETTEL`. The type prefix prevents a service and an error with the same display name from being merged.

Normalization rules:

- Unicode-normalize and trim whitespace.
- Preserve a documented canonical form per entity type.
- Current implementation uses uppercase for `Error` and `Carrier`, lowercase for `Service`.
- Aliases are evidence for lookup, not permission to merge two canonical IDs.
- A source-system ID, when available and authoritative, takes precedence over display-name similarity.

The current `entity_id` format is a stable application key and must be stored as Neo4j `entity_id`; it is not a Neo4j internal ID.

### 2.2 Document and chunk IDs

- `Document.document_id`: stable hash of normalized source URI, as currently implemented.
- `Document.content_hash`: SHA-256 of normalized document content.
- `Chunk.chunk_id`: `{document_id}:{ordinal}` in the current implementation.
- `Chunk.content_hash`: SHA-256 of chunk text.

Because a chunk ID currently includes ordinal but not chunk hash, changed chunk boundaries can reuse an ID. The adapter must upsert by the current contract and retain `content_hash`; a future version should either include the hash in the chunk identity or explicitly version chunk records.

## 3. Node labels and properties

All nodes must have a stable `id`-like property and timestamps where applicable. Neo4j internal IDs must never be used as application references.

### 3.1 `:KnowledgeEntity`

Required properties:

| Property | Type | Meaning |
|---|---|---|
| `entity_id` | string | Canonical application identity; unique |
| `entity_type` | string | Controlled type, e.g. `Error`, `Service`, `Carrier` |
| `canonical_name` | string | Canonical display/lookup value |
| `aliases` | list<string> | Controlled aliases, never standalone merge proof |
| `access_scope` | string | Document-derived access boundary; default is not elevated access |
| `verification_status` | string | `unverified`, `partially_verified`, or `verified` |
| `first_seen_at` / `last_seen_at` | datetime | Ingestion observations |

Domain labels such as `:Error`, `:Service`, and `:Carrier` may be added only when `entity_type` is in the approved registry. The base `:KnowledgeEntity` label remains mandatory.

K0 does not approve additional SCC domain entity types merely because they appear in the project plan. `System`, `Component`, `Node`, `Metric`, `Runbook`, `Incident`, and `Dependency` require source evidence and registry approval before use.

### 3.2 `:Document`

Required properties:

`document_id`, `source_uri`, `title`, `source_type`, `content_hash`, `version`, `access_scope`, `metadata`, `verification_status`, `created_at`, `updated_at`, and optional `deleted_at`.

`source_uri` is provenance, not permission. `access_scope` must be enforced by retrieval and ingestion policy.

### 3.3 `:Chunk`

Required properties:

`chunk_id`, `document_id`, `parent_id`, `ordinal`, `content_hash`, `content_preview`, `metadata`, `access_scope`, `created_at`, and optional `deleted_at`.

Full chunk content and embeddings remain in PostgreSQL/pgvector. Neo4j should store only the minimum text needed for provenance/traversal unless a later decision explicitly requires full content.

### 3.4 `:RelationshipAssertion`

Extracted relationships map to assertion nodes first, rather than directly becoming trusted graph edges.

Required properties:

| Property | Meaning |
|---|---|
| `assertion_id` | Stable hash of subject, predicate, object and source chunk |
| `predicate` | Controlled predicate, e.g. `DEPENDS_ON` |
| `verification_status` | Starts as `unverified` |
| `source_chunk_id` | Evidence location |
| `evidence_text` | Exact supporting excerpt or bounded evidence |
| `extraction_method` | Rule/model/manual method identifier |
| `source_version` | Source document version/hash reference |
| `access_scope` | Effective access boundary |
| `created_at` / `updated_at` | Lifecycle timestamps |
| `deleted_at` | Tombstone timestamp when retracted |

This preserves multiple assertions from different chunks and prevents a later extraction from silently overwriting provenance.

## 4. Relationships

### 4.1 Structural relationships

| Type | From | To | Required properties |
|---|---|---|---|
| `HAS_CHUNK` | `Document` | `Chunk` | `ordinal`, `content_hash` |
| `MENTIONS` | `Chunk` | `KnowledgeEntity` | `mention_text`, `extraction_method` |
| `SUBJECT` | `RelationshipAssertion` | `KnowledgeEntity` | none beyond access scope |
| `OBJECT` | `RelationshipAssertion` | `KnowledgeEntity` | none beyond access scope |
| `SUPPORTED_BY` | `RelationshipAssertion` | `Chunk` | `source_version`, `evidence_hash` |
| `DOCUMENTED_IN` | `KnowledgeEntity` | `Document` | `verification_status`, `source_chunk_id` |

`DOCUMENTED_IN` is a provenance relation, not proof that the document is authoritative.

### 4.2 Approved semantic relationship registry

The initial registry is deliberately narrow:

- `DEPENDS_ON`
- `CONNECTS_TO`
- `CONTAINS`
- `GENERATES`
- `ASSOCIATED_WITH`
- `RESOLVES`
- `AFFECTS`

Semantic edges may be created directly only after an assertion is reviewed or otherwise meets an approved verification rule. They must carry `assertion_ids`, `source_chunk_ids`, `verification_status`, `source_versions`, `first_seen_at`, `last_seen_at`, and `access_scope`.

The current extractor supports `DEPENDS_ON` and `DOCUMENTED_IN` patterns only. Its current `Relationship` records therefore map to `RelationshipAssertion`, with `verification_status="unverified"`; they do not create trusted `DEPENDS_ON` edges automatically.

## 5. Constraints and indexes

The adapter must apply these constraints in a controlled deployment, not at import time:

```cypher
CREATE CONSTRAINT knowledge_entity_id IF NOT EXISTS
FOR (n:KnowledgeEntity) REQUIRE n.entity_id IS UNIQUE;

CREATE CONSTRAINT knowledge_document_id IF NOT EXISTS
FOR (n:Document) REQUIRE n.document_id IS UNIQUE;

CREATE CONSTRAINT knowledge_chunk_id IF NOT EXISTS
FOR (n:Chunk) REQUIRE n.chunk_id IS UNIQUE;

CREATE CONSTRAINT knowledge_assertion_id IF NOT EXISTS
FOR (n:RelationshipAssertion) REQUIRE n.assertion_id IS UNIQUE;

CREATE INDEX knowledge_entity_type IF NOT EXISTS
FOR (n:KnowledgeEntity) ON (n.entity_type);

CREATE INDEX knowledge_entity_name IF NOT EXISTS
FOR (n:KnowledgeEntity) ON (n.canonical_name);

CREATE INDEX knowledge_document_scope IF NOT EXISTS
FOR (n:Document) ON (n.access_scope);

CREATE INDEX knowledge_chunk_document IF NOT EXISTS
FOR (n:Chunk) ON (n.document_id);

CREATE INDEX knowledge_assertion_status IF NOT EXISTS
FOR (n:RelationshipAssertion) ON (n.verification_status);
```

Index/constraint syntax must be checked against the selected Neo4j version during adapter implementation. No statement above has been executed.

## 6. Entity resolution and duplicate handling

1. Resolve by exact canonical ID first.
2. Resolve by an approved source-system ID or alias map second.
3. Do not merge by fuzzy name similarity alone.
4. If two candidates conflict, create separate entities and record a resolution review item.
5. Keep aliases on the canonical node only after an approved mapping; preserve the source spelling on `MENTIONS`.
6. A repeated entity observation is an idempotent upsert, not a new node.
7. A changed canonical name does not delete the old identity; create an alias or a reviewed supersession record.
8. Duplicate assertions from the same chunk are deduplicated by `assertion_id`; assertions from different chunks remain separate evidence.
9. Conflicting assertions are retained with their evidence and status; they are not resolved by last-write-wins.

## 7. Graph update and deletion requirements

- Ingestion is idempotent by document/content hash.
- Document updates must reconcile chunks, mentions and assertions from the affected document version.
- Removed source content must be represented by tombstones or a versioned inactive state before physical deletion is considered.
- Deletion must remove or deactivate only provenance belonging to the deleted document version; shared entities and edges remain if other evidence supports them.
- A verified semantic edge must not be deleted merely because one supporting chunk was removed.
- Cross-store PostgreSQL/Neo4j consistency requires an outbox or reconciliation process; this is not implemented in K0.
- Failed partial updates require retry, reconciliation and a safe rollback/repair procedure.
- Physical deletion, retention and legal hold policy are unresolved and require ownership approval.

## 8. Mapping from current models

| Current model | Neo4j mapping |
|---|---|
| `SourceDocument` | `:Document` node |
| `DocumentChunk` | `:Chunk` node plus `Document-[:HAS_CHUNK]->Chunk` |
| `Entity` | `:KnowledgeEntity` plus approved domain label |
| `Relationship` | `:RelationshipAssertion` with `SUBJECT`, `OBJECT`, `SUPPORTED_BY` |
| `Evidence` | Retrieval response object; source properties resolve to `Document`/`Chunk` |

The current model is missing explicit `source_version`, `extraction_method`, `access_scope` on entities/relationships, lifecycle timestamps, and deletion/tombstone state. The adapter must derive or reject missing values; it must not invent verification.

## 9. Inconsistencies and required contract changes

1. The current `Entity` model has no provenance or access scope. Entity observations need to retain source chunk/document context through `MENTIONS`.
2. The current `Relationship` model has provenance and verification status, but no extraction method, source version, access scope, or lifecycle timestamps.
3. `verification_status` currently defaults to `unverified`, which is correct, but there is no defined promotion workflow to `verified`.
4. `version` is currently a placeholder on `SourceDocument`; graph updates need a stable source version/hash.
5. `DocumentChunk.parent_id` and `ordinal` support hierarchy only partially; parent-child chunk semantics need to be defined before graph traversal relies on them.
6. The current local store has no tombstone/deletion lifecycle and no cross-store transaction/reconciliation mechanism.
7. The current extractor's `DOCUMENTED_IN` semantic handling conflicts with the structural provenance relation of the same name. K0 reserves `DOCUMENTED_IN` for provenance and recommends representing extracted textual claims as assertions until a separate predicate is approved.
8. `schema.sql` currently defines PostgreSQL document/chunk storage but no graph-side provenance contract; this specification is the complementary graph contract, not a second RAG architecture.

## 10. Open questions before K1 adapter work

- Which Neo4j version and deployment topology will be supported?
- Which entity types and predicates are approved by knowledge owners?
- Which sources are authoritative, and what verification workflow promotes an assertion?
- How are access scopes mapped to users/roles at retrieval time?
- Is full text stored in Neo4j or only bounded excerpts?
- What is the retention/legal deletion policy?
- What source-version and outbox strategy will guarantee PostgreSQL/Neo4j reconciliation?
- What golden set will measure entity resolution, relation correctness and provenance completeness?

## K0 status

The schema design is complete as a reviewed contract. Runtime adapter implementation, Neo4j deployment, constraint execution, entity resolution automation and graph evaluation remain unimplemented and belong to later K phases.
