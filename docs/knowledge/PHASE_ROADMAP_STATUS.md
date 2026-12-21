# Ordered Delivery Status

1. **Stable backend/frontend processes:** `docker-compose.chatbot.yml` provides restartable, health-checked backend/frontend services on `8010`/`5173`; security agent `8000` is untouched. A production reverse proxy and image pinning remain follow-ups.
2. **LiteLLM readiness:** `/health/ready` probes the configured gateway `/models` endpoint with a 3-second bound.
3. **Aura audit/live graph:** read-only audit package exists, but current environment cannot reach Aura through proxy, direct HTTPS or Bolt; live graph branch remains `BLOCKED` and no result is fabricated.
4. **Evaluation-only artifacts:** excluded from operational `search_knowledge`; golden questions remain for evaluator use.
5. **Golden set/retrieval evaluation:** initial golden set and lexical heuristic evaluator exist; formal relevance labels and true semantic metrics remain to be expanded.
6. **Semantic relationships:** five error-code candidates are source-verified, one carrier is pending, one false positive rejected, and zero relationship assertions are eligible. Aura population remains blocked.
7. **pgvector/hybrid ranking:** deferred until lexical/graph baseline and relationship review are approved.
8. **Metrics MCP, authentication/RBAC, frontend production deployment:** deferred as later phases.
