import { Router } from "express";
import { probeLlm } from "../services/llm.js";

export const healthRouter = Router();

healthRouter.get("/", (_request, response) => {
  response.json({ status: "ok", service: "backend" });
});

healthRouter.get("/ready", async (_request, response) => {
  const llm = await probeLlm();
  const ready = llm.configured && llm.reachable;
  response.status(ready ? 200 : 503).json({
    status: ready ? "ready" : "degraded",
    service: "backend",
    dependencies: { litellm: llm },
  });
});
