import { createRetrievalFirstOrchestrator, type GroundedAnswer } from "./orchestrator.js";
import { KnowledgeMcpClient } from "../mcp/client.js";
import type { generateAnswer } from "../services/llm.js";
import type { PageContext } from "../services/scc-metrics.js";

export interface AnomalyAgent {
  answer(message: string, history?: Array<{ role: string; content: string }>, pageContext?: PageContext): Promise<GroundedAnswer>;
  stream(message: string, history?: Array<{ role: string; content: string }>, pageContext?: PageContext): Promise<{ stream: AsyncGenerator<string>; evidence: GroundedAnswer["evidence"]; provenance: GroundedAnswer["provenance"]; limitations: string[] }>;
}

export function createAgent(client = new KnowledgeMcpClient(), answerGenerator?: typeof generateAnswer): AnomalyAgent {
  const orchestrator = createRetrievalFirstOrchestrator(client, answerGenerator);
  return {
    answer: (message, history, pageContext) => orchestrator.answer(message, history, pageContext),
    stream: (message, history, pageContext) => orchestrator.stream(message, history, pageContext),
  };
}
