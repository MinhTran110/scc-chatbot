# Retrieval-First E2E Verification

## Verified flow

```text
HTTP POST /api/chat
  -> Express app factory
  -> AnomalyAgent
  -> RetrievalFirstOrchestrator
  -> KnowledgeMcpClient
  -> real Python Knowledge MCP stdio process
  -> fixture-backed knowledge store
  -> evidence/provenance envelope
  -> deterministic answer generator
  -> HTTP response
```

The E2E test uses a temporary knowledge store and an injected deterministic answer generator. This validates the application and MCP boundaries without requiring LiteLLM credentials or modifying Neo4j Aura. A separate live-provider test remains necessary before claiming production LLM readiness.

## Live LiteLLM verification

No UI change is required. With the backend environment loaded, run:

```bash
cd backend
npm run verify:litellm
```

This checks `/models` and sends a bounded chat completion request. Output contains only status, HTTP codes, model alias presence and a short response preview; it never prints the API key.

With the backend running separately, run:

```bash
npm run verify:e2e
```

This checks `/health`, `/health/ready`, and a real `POST /api/chat`, including whether an answer, evidence and provenance are returned. It is intentionally separate from deterministic tests because it requires a live LiteLLM provider and a running backend/MCP environment.

## Commands

```bash
cd backend
npm run typecheck
npm run test:mcp
PYTHONPATH=../mcp-servers python3 -m unittest discover -s ../mcp-servers/knowledge/tests -v
```

## Stability fix

The Express app is now created in `backend/src/app.ts`; `backend/src/index.ts` owns the listen/bootstrap side effect. This keeps HTTP integration tests from binding an unintended server when importing the app.
