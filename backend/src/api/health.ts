import { Router } from "express";
import { isLlmConfigured } from "../services/llm.js";

export const healthRouter = Router();

healthRouter.get("/", (_request, response) => {
  response.json({ status: "ok", service: "backend" });
});

healthRouter.get("/ready", (_request, response) => {
  const llmConfigured = isLlmConfigured();
  response.status(llmConfigured ? 200 : 503).json({
    status: llmConfigured ? "ready" : "degraded",
    service: "backend",
    dependencies: { litellm: llmConfigured ? "configured" : "not_configured" },
  });
});
