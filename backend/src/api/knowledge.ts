import { Router } from "express";
import { getKnowledgeSyncStatus, triggerKnowledgeReindex } from "../services/knowledge-sync.js";

export function createKnowledgeRouter(): Router {
  const router = Router();

  router.get("/status", (_request, response) => {
    response.json(getKnowledgeSyncStatus());
  });

  router.post("/reindex", async (request, response) => {
    const trigger = typeof request.body?.reason === "string" && request.body.reason.trim()
      ? request.body.reason.trim().slice(0, 64)
      : "manual_ui";
    const status = await triggerKnowledgeReindex(trigger);
    response.status(status.last_error ? 500 : 200).json(status);
  });

  return router;
}
