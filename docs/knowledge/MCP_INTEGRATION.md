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

The backend client starts the Python MCP process lazily, uses a bounded request timeout, rejects non-allowlisted tools, and reports child-process errors. The orchestrator calls `search_knowledge` first, then performs bounded `get_entity_details` lookups only for explicit canonical error/carrier IDs in the question. Lexical and graph evidence are merged before the LLM call and returned with provenance and limitations.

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
