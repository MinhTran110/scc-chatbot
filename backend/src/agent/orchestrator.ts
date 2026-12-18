import type { KnowledgeMcpClient, McpResponse } from "../mcp/client.js";
import { generateAnswer } from "../services/llm.js";

export type Evidence = Record<string, unknown>;
export type GroundedAnswer = { answer: string; evidence: Evidence[]; provenance: Evidence[]; limitations: string[] };

export interface RetrievalFirstOrchestrator {
  answer(message: string): Promise<GroundedAnswer>;
}

function extractToolResult(response: McpResponse): Record<string, any> {
  if (response.error) throw new Error(`KNOWLEDGE_MCP_ERROR: ${response.error.message}`);
  const structured = response.result?.structuredContent;
  if (!structured || structured.status !== "success") throw new Error("KNOWLEDGE_MCP_INVALID_RESULT");
  return structured;
}

export function createRetrievalFirstOrchestrator(client: KnowledgeMcpClient, answerGenerator = generateAnswer): RetrievalFirstOrchestrator {
  return {
    async answer(message: string): Promise<GroundedAnswer> {
      const response = await client.callTool("search_knowledge", { query: message, limit: 8 });
      const result = extractToolResult(response);
      const evidence = Array.isArray(result.evidence) ? result.evidence : [];
      const provenance = Array.isArray(result.provenance) ? result.provenance : [];
      const limitations = Array.isArray(result.limitations) ? result.limitations : [];
      const context = evidence.length
        ? evidence.map((item: any, index: number) => `[Evidence ${index + 1}] ${item.title ?? ""}\n${item.excerpt ?? ""}\nSource: ${item.source_uri ?? item.chunk_id ?? "unknown"}`).join("\n\n")
        : "No approved knowledge evidence was found.";
      const answer = await answerGenerator(message, context);
      return { answer, evidence, provenance, limitations };
    },
  };
}
