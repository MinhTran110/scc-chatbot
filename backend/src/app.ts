import express from "express";
import { healthRouter } from "./api/health.js";
import { createChatRouter } from "./api/chat.js";
import { createKnowledgeRouter } from "./api/knowledge.js";
import type { AnomalyAgent } from "./agent/agent.js";
import { createAgent } from "./agent/agent.js";

export function createApp(agent: AnomalyAgent = createAgent()) {
  const app = express();
  app.use(express.json());
  app.use("/health", healthRouter);
  app.use("/api/chat", createChatRouter(agent));
  app.use("/api/knowledge", createKnowledgeRouter());
  return app;
}
