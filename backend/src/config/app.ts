const openrouterApiKey = (process.env.OPENROUTER_API_KEY ?? "").trim();
const explicitLitellmKey = (process.env.LITELLM_API_KEY ?? "").trim();
const useDirectOpenRouter = !explicitLitellmKey && Boolean(openrouterApiKey);

export const appConfig = {
  port: Number(process.env.BACKEND_PORT ?? 8010),

  knowledgeMcpUrl:
    process.env.KNOWLEDGE_MCP_URL ?? "http://localhost:8101",

  metricsMcpUrl:
    process.env.METRICS_MCP_URL ?? "http://localhost:8102",

  sccApiBaseUrl: (process.env.SCC_API_BASE_URL ?? "").trim(),

  litellmBaseUrl: useDirectOpenRouter
    ? (process.env.OPENROUTER_API_BASE ?? "https://openrouter.ai/api/v1")
    : (process.env.LITELLM_BASE_URL ?? "http://127.0.0.1:4000/v1"),

  litellmApiKey: explicitLitellmKey || openrouterApiKey || undefined,

  litellmModel: useDirectOpenRouter
    ? (process.env.OPENROUTER_MODEL ?? "openrouter/free")
    : (process.env.LITELLM_MODEL ?? "scc-assistant"),
  llmProviderMode: useDirectOpenRouter ? "openrouter_direct" : "litellm_gateway",
  llmTimeoutMs: Number(process.env.LLM_TIMEOUT_MS ?? 30_000),
  llmMaxRetries: Number(process.env.LLM_MAX_RETRIES ?? 1),
  llmFallbackRetrievalOnly: (process.env.LLM_FALLBACK_RETRIEVAL_ONLY ?? "false").toLowerCase() === "true",
};
