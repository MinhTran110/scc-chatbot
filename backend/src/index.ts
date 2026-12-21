import "dotenv/config";
import { createApp } from "./app.js";
import { appConfig } from "./config/app.js";

const app = createApp();

const shutdown = () => process.exit(0);
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

app.listen(appConfig.port, () => {
  console.log(`Backend listening on port ${appConfig.port}`);
});
