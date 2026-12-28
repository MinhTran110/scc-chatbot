import { Router } from "express";
import type { AnomalyAgent } from "../agent/agent.js";

export function createChatRouter(agent: AnomalyAgent): Router {
  const router = Router();
  router.post("/", async (request, response) => {
    const message = request.body?.message;
    const history = Array.isArray(request.body?.history) ? request.body.history : [];
    const pageContext = request.body?.pageContext && typeof request.body.pageContext === "object" ? request.body.pageContext : undefined;
    if (typeof message !== "string" || !message.trim()) {
      response.status(400).json({ error: "message is required" });
      return;
    }
    try {
      response.json(await agent.answer(message, history, pageContext));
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
  router.post("/stream", async (request, response) => {
    const message = request.body?.message;
    const history = Array.isArray(request.body?.history) ? request.body.history : [];
    const pageContext = request.body?.pageContext && typeof request.body.pageContext === "object" ? request.body.pageContext : undefined;
    if (typeof message !== "string" || !message.trim()) { response.status(400).json({ error: "message is required" }); return; }
    const encoder = new TextEncoder();
    const frame = (payload: unknown) => { const body = encoder.encode(JSON.stringify(payload)); return `${body.byteLength}\n${JSON.stringify(payload)}\n`; };
    try {
      const result = await agent.stream(message, history, pageContext);
      response.status(200).set({ "Content-Type": "application/x.scc-length-prefixed+json", "Cache-Control": "no-cache", "X-Accel-Buffering": "no" });
      response.write(frame({ type: "meta", evidence: result.evidence, provenance: result.provenance, limitations: result.limitations }));
      for await (const delta of result.stream) response.write(frame({ type: "delta", content: delta }));
      response.write(frame({ type: "done" })); response.end();
    } catch (error) { if (!response.headersSent) response.status(502).json({ error: "stream_unavailable", message: error instanceof Error ? error.message : "Stream unavailable" }); else response.end(); }
  });
  return router;
}
