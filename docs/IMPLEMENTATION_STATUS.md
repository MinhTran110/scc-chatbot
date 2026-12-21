# Implementation Status

**Status date:** 2026-12-15  
**Baseline:** repository audit started from the v1.2 project plan.

## Current state

| Area | Status | Evidence / limitation |
|---|---|---|
| Backend Express service | Partial | Basic server, health endpoint and chat route exist. |
| LiteLLM/OpenAI client | Partial | Lazy initialization added; real provider/tool-calling route is not verified. |
| Chat contract | Partial | Basic message/answer contract only; conversations, streaming and persistence are missing. |
| Metrics MCP | Missing | Placeholder server only; SCC schema and read-only queries are not available in this repository. |
| Knowledge MCP/GraphRAG | Missing | Placeholder server only; sources, Neo4j and pgvector are not configured. |
| GraphRAG vertical slice | Partial | Local deterministic ingestion, hashing, chunking, rule-based evidence extraction, lexical retrieval and target PostgreSQL schema are implemented; production adapters are not enabled. |
| K0 Neo4j schema design | Complete (design only) | `docs/knowledge/NEO4J_SCHEMA_SPEC.md` defines nodes, relationships, identity, provenance, resolution, lifecycle and open questions; runtime adapter and database changes are not implemented. |
| K1 Neo4j runtime foundation | Partial | Aura Query API connectivity, runtime schema/index inspection, duplicate preflight, isolated CRUD/relationship integration and single-statement rollback are verified; multi-statement session transactions and broader Knowledge MCP integration remain outside K1. |
| Knowledge MCP transport foundation | Partial | Minimal stdio JSON-RPC transport exposes only validated `search_knowledge`; backend MCP client, remote storage tools and full K9 tool catalog are not implemented. |
| Retrieval-first orchestrator | Partial | Chat now retrieves bounded Knowledge MCP evidence before LLM generation and returns evidence/provenance; advanced intent decomposition, tool loops and persistence are deferred. |
| Backend → Knowledge MCP smoke integration | Complete (foundation) | Express-side stdio client now has process lifecycle/error handling and passes handshake/tool allowlist tests; live `/api/chat` with LiteLLM remains environment-dependent. |
| Retrieval-first orchestrator tests | Complete (foundation) | Tests cover evidence forwarding, provenance propagation and invalid MCP envelope handling without requiring LiteLLM credentials. |
| Bounded Neo4j retrieval in orchestrator | Partial | Explicit error/carrier IDs trigger allowlisted `get_entity_details` lookups and graph evidence fusion; general entity linking, relationship/subgraph planning and ranking remain deferred. |
| Knowledge graph population/evaluation | Partial | Entity normalization, source chunk IDs, deduplicated assertions, bounded relationship/subgraph calls and initial golden-set lexical metrics are implemented; Aura bulk population and semantic evaluation remain deferred. |
| SCC Tier 1 pilot corpus manifest | Complete (review required) | `docs/knowledge/SCC_PILOT_CORPUS_MANIFEST.json` records 10 approved candidates with source commit, SHA-256, domains and status metadata; ingestion and Aura writes remain blocked pending owner review. |
| SCC pilot approval/namespace/reproducibility gates | Partial / pending approval | Manifest requires owner approval and isolates `scc-operational-pilot` from `chatbot-development`; dry runs now record unique run IDs; ingestion remains blocked. |
| Pilot provenance/status governance | Partial | Phase 1 ingestion and lexical retrieval now carry source commit/hash, authority, status, namespace and access-scope metadata; semantic relationship approval remains pending. |
| SCC Phase 1 document/chunk pilot | Approved / ready to execute | User approved Phase 1 on 2026-12-18; namespace-specific ingestion command is available; Semantic Graph Phase 2 remains gated. |
| SCC Phase 2 semantic annotation | Partial / review required | `SCC_PHASE2_ANNOTATION_REVIEW.json` records 7 extracted candidates, 0 relationship assertions and explicit blockers; no Neo4j writes performed. |
| SCC Phase 2 validation/collision preflight | Complete / population blocked | Five error-code candidates are source-verified, one carrier is pending, one false positive is rejected, zero relationships are eligible, and Aura collision preflight found zero Knowledge Graph ID collisions without writes. |
| Relationship source audit | Partial / reviewed | SCC source relationship classes and non-supported causal edges are documented; semantic relationship population remains blocked without reviewed assertions. |
| React chat UI | Partial | Minimal Vite React UI added for `/api/chat` answer/evidence/provenance display; full SCC dashboard integration and visual QA remain deferred. |
| Aura read-only audit package | Complete (script) / live blocked | `neo4j_aura_audit.py` performs inventory, duplicate, lineage and bounded graph retrieval without writes; live execution remains blocked by current network path. |
| E2E retrieval-first chat flow | Complete (deterministic) | Real HTTP Express app → real stdio Knowledge MCP → fixture knowledge store → evidence/provenance → injected deterministic answer generator passes; live LiteLLM provider remains environment-dependent. |
| Live LiteLLM verification scripts | Complete (implementation) | `backend/scripts/verify-litellm.ts` checks model discovery/inference and `verify-live-e2e.ts` checks the running HTTP path without exposing secrets; live results depend on environment execution. |
| LiteLLM readiness probe | Complete (implementation) | `/health/ready` now probes the OpenAI-compatible `/models` endpoint with a bounded timeout instead of checking only whether an API key exists. |
| Evaluation artifact retrieval policy | Complete (baseline) | `golden_questions.json` and JSON evaluation-only artifacts are excluded from operational lexical retrieval; evaluation remains available through dedicated evaluator scripts. |
| Frontend | Missing | No Next.js application; existing SCC frontend has not been audited. |
| Authentication/RBAC | Missing | No identity or authorization integration found. |
| Evaluation/operations | Missing | No golden set, integration tests, observability or deployment readiness evidence. |
| SCC schema discovery | Partial / operationally blocked | Runtime schema, constraints, indexes, FKs, row counts and quality are confirmed; migration history is empty, aggregate appears stale, ingestion lag is not measurable, and PII/access/business approvals remain open. |

## Checks performed

- Repository structure and working tree reviewed.
- Existing backend package and source files reviewed.
- No SCC database migrations/schema, existing frontend application, LiteLLM deployment configuration, or production credentials were found in this repository.
- No claim is made that any roadmap phase is complete.

## Next blockers

1. Obtain or identify the authoritative SCC schema/migrations and dashboard repository.
2. Confirm LiteLLM endpoint, model aliases and tool-calling support using non-secret configuration.
3. Define P2 chat contract and P3 MCP tool/result contracts.
4. Confirm authentication/RBAC and document access requirements.

## P0 schema discovery status

`docs/SCC_SCHEMA_DISCOVERY.md` is the authoritative discovery report. It explicitly classifies SCC schema expectations as `VERIFIED`, `PARTIAL`, or `UNKNOWN`. No Metrics MCP metric is exposed until the relevant source, grain, formulas, and data-quality semantics are verified.
