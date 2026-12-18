export const appConfig = {
  port: Number(process.env.BACKEND_PORT ?? 8000),

  knowledgeMcpUrl:
    process.env.KNOWLEDGE_MCP_URL ?? "http://localhost:8101",

  metricsMcpUrl:
    process.env.METRICS_MCP_URL ?? "http://localhost:8102",

  litellmBaseUrl:
    process.env.LITELLM_BASE_URL ?? "http://127.0.0.1:4000/v1",

  litellmApiKey: process.env.LITELLM_API_KEY,

  litellmModel: process.env.LITELLM_MODEL ?? "scc-assistant",
  llmTimeoutMs: Number(process.env.LLM_TIMEOUT_MS ?? 30_000),
  llmMaxRetries: Number(process.env.LLM_MAX_RETRIES ?? 1),
};
