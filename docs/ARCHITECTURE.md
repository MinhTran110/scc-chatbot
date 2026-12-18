# SCC Chatbot Architecture

The target architecture is a read-only assistant:

```text
Next.js UI -> Express backend/agent -> LiteLLM -> LLM
                              |
                              +-> Metrics MCP -> SCC PostgreSQL
                              +-> Knowledge MCP -> Neo4j + PostgreSQL/pgvector
```

The backend owns authentication, authorization, orchestration, tool allowlists, validation, limits, evidence handling and response validation. The LLM never receives database credentials or unrestricted SQL/Cypher access.

## Current implementation boundary

The repository currently contains only the Express skeleton, a lazy LLM adapter, and placeholder MCP entrypoints. Metrics contracts, GraphRAG ingestion/retrieval, frontend integration and identity integration require the P0 audit inputs listed in `IMPLEMENTATION_STATUS.md`.

## Reliability rule

LiteLLM is initialized lazily on the first chat request. `/health` remains available without LLM configuration; `/health/ready` reports degraded status until `LITELLM_API_KEY` is configured. Chat requests return a structured `503` when the LLM is not configured.
