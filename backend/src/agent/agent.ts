import { createRetrievalFirstOrchestrator, type GroundedAnswer } from "./orchestrator.js";
import { KnowledgeMcpClient } from "../mcp/client.js";

export interface AnomalyAgent {
  answer(message: string): Promise<GroundedAnswer>;
}

export function createAgent(client = new KnowledgeMcpClient()): AnomalyAgent {
  const orchestrator = createRetrievalFirstOrchestrator(client);
  return { answer: (message) => orchestrator.answer(message) };
}
