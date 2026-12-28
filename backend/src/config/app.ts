export const appConfig = {
  port: Number(process.env.BACKEND_PORT ?? 8010),

  knowledgeMcpUrl:
    process.env.KNOWLEDGE_MCP_URL ?? "http://localhost:8101",

  metricsMcpUrl:
    process.env.METRICS_MCP_URL ?? "http://localhost:8102",

  sccApiBaseUrl: (process.env.SCC_API_BASE_URL ?? "").trim(),

  litellmBaseUrl:
    process.env.LITELLM_BASE_URL ?? "http://127.0.0.1:4000/v1",

  litellmApiKey: process.env.LITELLM_API_KEY,

  litellmModel: process.env.LITELLM_MODEL ?? "scc-assistant",
  llmTimeoutMs: Number(process.env.LLM_TIMEOUT_MS ?? 30_000),
  llmMaxRetries: Number(process.env.LLM_MAX_RETRIES ?? 1),
  llmFallbackRetrievalOnly: (process.env.LLM_FALLBACK_RETRIEVAL_ONLY ?? "false").toLowerCase() === "true",
};
