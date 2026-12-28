import { Router } from "express";
import { appConfig } from "../config/app.js";
import { probeLlm } from "../services/llm.js";
import { probeSccApi } from "../services/scc-metrics.js";

export const healthRouter = Router();

healthRouter.get("/", (_request, response) => {
  response.json({ status: "ok", service: "backend" });
});

healthRouter.get("/ready", async (_request, response) => {
  const [llm, sccApi] = await Promise.all([
    probeLlm(),
    probeSccApi(appConfig.sccApiBaseUrl),
  ]);
  const neo4jUri = process.env.KNOWLEDGE_NEO4J_URI || process.env.NEO4J_URI || "";
  const neo4jConfigured = Boolean(neo4jUri && (process.env.KNOWLEDGE_NEO4J_PASSWORD || process.env.NEO4J_PASSWORD));
  const neo4jTransport = neo4jUri.startsWith("bolt") || neo4jUri.startsWith("neo4j://") ? "bolt" : "query_api";
  const ready = (llm.configured && llm.reachable) || appConfig.llmFallbackRetrievalOnly;
  response.status(ready ? 200 : 503).json({
    status: llm.configured && llm.reachable ? "ready" : appConfig.llmFallbackRetrievalOnly ? "retrieval_fallback" : "degraded",
    service: "backend",
    dependencies: {
      litellm: { ...llm, fallback_retrieval_only: appConfig.llmFallbackRetrievalOnly },
      scc_api: sccApi,
      neo4j: { configured: neo4jConfigured, transport: neo4jConfigured ? neo4jTransport : "none" },
    },
  });
});
