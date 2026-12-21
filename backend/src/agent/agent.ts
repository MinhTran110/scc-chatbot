import { createRetrievalFirstOrchestrator, type GroundedAnswer } from "./orchestrator.js";
import { KnowledgeMcpClient } from "../mcp/client.js";
import type { generateAnswer } from "../services/llm.js";

export interface AnomalyAgent {
  answer(message: string): Promise<GroundedAnswer>;
}

export function createAgent(client = new KnowledgeMcpClient(), answerGenerator?: typeof generateAnswer): AnomalyAgent {
  const orchestrator = createRetrievalFirstOrchestrator(client, answerGenerator);
  return { answer: (message) => orchestrator.answer(message) };
}
