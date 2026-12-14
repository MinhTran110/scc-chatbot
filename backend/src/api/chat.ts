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
    response.json({ answer: await agent.answer(message) });
  });
  return router;
}
