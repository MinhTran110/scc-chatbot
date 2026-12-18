# Knowledge MCP Integration — Retrieval-First Foundation

The current integration path is deliberately small:

```text
Express /api/chat
  -> AnomalyAgent
  -> RetrievalFirstOrchestrator
  -> KnowledgeMcpClient (stdio JSON-RPC)
  -> Knowledge MCP server
  -> search_knowledge / graph tools
  -> evidence + provenance
  -> LiteLLM grounded answer
```

The backend client starts the Python MCP process lazily, uses a bounded request timeout, rejects non-allowlisted tools, and reports child-process errors. The orchestrator currently calls `search_knowledge` first and passes only the returned evidence context to the LLM. It returns evidence, provenance and limitations alongside the answer.

The retrieval-first orchestrator accepts an injected answer generator, allowing its MCP/evidence behavior to be tested without LiteLLM credentials or a provider call.

This is not yet a general-purpose agent loop. Metrics MCP, conversation persistence, streaming, authorization, graph-tool selection and hybrid PostgreSQL/pgvector retrieval remain deferred.

## Local verification

```bash
cd backend
npm run typecheck
npm run test:mcp
```

The MCP smoke test starts the real local `knowledge.server` process, performs `initialize`, calls `tools/list`, verifies the allowlisted catalog, and closes the child process.

The orchestrator tests verify evidence context forwarding, provenance propagation, and invalid MCP envelope rejection without claiming a live LLM integration.
