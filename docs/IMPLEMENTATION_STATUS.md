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
