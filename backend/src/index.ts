import "dotenv/config";
import { createApp } from "./app.js";
import { appConfig } from "./config/app.js";
import { startKnowledgeAutoSync, stopKnowledgeAutoSync } from "./services/knowledge-sync.js";

const app = createApp();
startKnowledgeAutoSync();

const shutdown = () => {
  stopKnowledgeAutoSync();
  process.exit(0);
};
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

app.listen(appConfig.port, () => {
  console.log(`Backend listening on port ${appConfig.port}`);
});
