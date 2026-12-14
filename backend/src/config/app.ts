export const appConfig = {
  port: Number(process.env.BACKEND_PORT ?? 8000),
  knowledgeMcpUrl: process.env.KNOWLEDGE_MCP_URL ?? "http://localhost:8101",
  metricsMcpUrl: process.env.METRICS_MCP_URL ?? "http://localhost:8102",
};
