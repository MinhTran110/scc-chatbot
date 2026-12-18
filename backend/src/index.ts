import "dotenv/config";
import express from "express";
import { healthRouter } from "./api/health.js";
import { createChatRouter } from "./api/chat.js";
import { createAgent } from "./agent/agent.js";
import { appConfig } from "./config/app.js";

const app = express();
const agent = createAgent();

app.use(express.json());
app.use("/health", healthRouter);
app.use("/api/chat", createChatRouter(agent));

const shutdown = () => process.exit(0);
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

app.listen(appConfig.port, () => {
  console.log(`Backend listening on port ${appConfig.port}`);
});
