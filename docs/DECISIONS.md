# Architecture Decisions

## ADR-001: Lazy LLM initialization

**Decision:** Initialize the OpenAI-compatible LiteLLM client only when a chat request needs it.

**Reason:** The backend can start, expose health endpoints and support local development without requiring provider secrets at module import time. Missing configuration is reported at request/readiness level rather than crashing process startup.

**Constraints:** Chat remains unavailable until `LITELLM_API_KEY` is configured. Provider timeout and bounded retry values are controlled by environment variables.

## ADR-002: Read-only controlled tools

Metrics and knowledge access will use fixed, parameterized MCP tools. Generic SQL/Cypher execution is not part of the product contract.

## ADR-003: Evidence-first responses

Answers must distinguish observed facts, correlations, hypotheses and confirmed root causes, and include provenance/limitations when operational tools are available.
