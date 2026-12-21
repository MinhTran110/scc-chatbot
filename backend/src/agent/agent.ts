import { createRetrievalFirstOrchestrator, type GroundedAnswer } from "./orchestrator.js";
import { KnowledgeMcpClient } from "../mcp/client.js";
import type { generateAnswer } from "../services/llm.js";

export interface AnomalyAgent {
  answer(message: string, history?: Array<{ role: string; content: string }>): Promise<GroundedAnswer>;
  stream(message: string, history?: Array<{ role: string; content: string }>): Promise<{ stream: AsyncGenerator<string>; evidence: GroundedAnswer["evidence"]; provenance: GroundedAnswer["provenance"]; limitations: string[] }>;
}

export function createAgent(client = new KnowledgeMcpClient(), answerGenerator?: typeof generateAnswer): AnomalyAgent {
  const orchestrator = createRetrievalFirstOrchestrator(client, answerGenerator);
  return { answer: (message, history) => orchestrator.answer(message, history), stream: (message, history) => orchestrator.stream(message, history) };
}
