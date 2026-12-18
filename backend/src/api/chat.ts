import { Router } from "express";
import type { AnomalyAgent } from "../agent/agent.js";

export function createChatRouter(agent: AnomalyAgent): Router {
  const router = Router();
  router.post("/", async (request, response) => {
    const message = request.body?.message;
    if (typeof message !== "string" || !message.trim()) {
      response.status(400).json({ error: "message is required" });
      return;
    }
    try {
      response.json(await agent.answer(message));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Chat service unavailable";
      const notConfigured = message.startsWith("LLM_NOT_CONFIGURED:");
      const knowledgeUnavailable = message.startsWith("KNOWLEDGE_MCP_") || message.includes("MCP request timed out");
      response.status(notConfigured || knowledgeUnavailable ? 503 : 502).json({
        error: notConfigured ? "llm_not_configured" : knowledgeUnavailable ? "knowledge_unavailable" : "llm_unavailable",
        message: notConfigured ? "LLM service is not configured" : knowledgeUnavailable ? "Knowledge service is temporarily unavailable" : "LLM service is temporarily unavailable",
      });
    }
  });
  return router;
}
