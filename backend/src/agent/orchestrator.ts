import type { KnowledgeMcpClient, McpResponse } from "../mcp/client.js";
import { generateAnswer, streamAnswer } from "../services/llm.js";

export type Evidence = Record<string, unknown>;
export type GroundedAnswer = { answer: string; evidence: Evidence[]; provenance: Evidence[]; limitations: string[] };

export interface RetrievalFirstOrchestrator {
  answer(message: string, history?: Array<{ role: string; content: string }>): Promise<GroundedAnswer>;
  prepare(message: string): Promise<{ context: string; evidence: Evidence[]; provenance: Evidence[]; limitations: string[] }>;
  stream(message: string, history?: Array<{ role: string; content: string }>): Promise<{ stream: AsyncGenerator<string>; evidence: Evidence[]; provenance: Evidence[]; limitations: string[] }>;
}

function extractToolResult(response: McpResponse): Record<string, any> {
  if (response.error) throw new Error(`KNOWLEDGE_MCP_ERROR: ${response.error.message}`);
  const structured = response.result?.structuredContent;
  if (!structured || structured.status !== "success") throw new Error("KNOWLEDGE_MCP_INVALID_RESULT");
  return structured;
}

function candidateEntityIds(message: string): string[] {
  const ids = new Set<string>();
  for (const match of message.matchAll(/\b(?:[45]\d\d(?:_[A-Z]+)+|[A-Z][A-Z0-9]+_ERROR)\b/g)) {
    ids.add(`error:${match[0]}`);
  }
  for (const match of message.matchAll(/\b(?:VIETTEL|VNPT|MOBIFONE|FPT)\b/gi)) {
    ids.add(`carrier:${match[0].toUpperCase()}`);
  }
  for (const match of message.matchAll(/\b(?:error|carrier):[A-Za-z0-9_.-]+/gi)) {
    ids.add(match[0].toLowerCase().replace(/^error:(.*)$/, (_, value) => `error:${value.toUpperCase()}`));
  }
  return [...ids].slice(0, 3);
}

function graphEvidence(result: Record<string, any>, entityId: string): Evidence[] {
  const data = result.data ?? {};
  const entity = data.entity;
  if (!entity) return [];
  return [{
    source: "neo4j_aura",
    retrieval: "graph",
    entity_id: entityId,
    entity,
    document_ids: result.evidence?.[0]?.document_ids ?? [],
  }];
}

export function createRetrievalFirstOrchestrator(client: KnowledgeMcpClient, answerGenerator = generateAnswer): RetrievalFirstOrchestrator {
  async function prepare(message: string) {
    const response = await client.callTool("search_knowledge", { query: message, limit: 8 });
    const result = extractToolResult(response);
    const evidence = Array.isArray(result.evidence) ? result.evidence : [];
    const provenance = Array.isArray(result.provenance) ? result.provenance : [];
    const limitations = Array.isArray(result.limitations) ? result.limitations : [];
    const graphEvidenceItems: Evidence[] = [];
    const graphProvenance: Evidence[] = [];
    for (const entityId of candidateEntityIds(message)) {
      try {
        const graphResult = extractToolResult(await client.callTool("get_entity_details", { entity_id: entityId }));
        graphEvidenceItems.push(...graphEvidence(graphResult, entityId));
        if (Array.isArray(graphResult.provenance)) graphProvenance.push(...graphResult.provenance);
        for (const [tool, args, key] of [["get_entity_relationships", { entity_id: entityId, limit: 20 }, "relationships"], ["get_subgraph", { entity_id: entityId, max_hops: 2, limit: 20 }, "paths"]] as const) {
          const graphPart = extractToolResult(await client.callTool(tool, args));
          if (Array.isArray(graphPart.data?.[key]) && graphPart.data[key].length) graphEvidenceItems.push({ source: "neo4j_aura", retrieval: tool, entity_id: entityId, [key]: graphPart.data[key] });
          if (Array.isArray(graphPart.provenance)) graphProvenance.push(...graphPart.provenance);
        }
      } catch { limitations.push(`graph_lookup_unavailable:${entityId}`); }
    }
    const allEvidence = [...evidence, ...graphEvidenceItems];
    const allProvenance = [...provenance, ...graphProvenance];
    const context = allEvidence.length ? allEvidence.map((item: any, index) => `[Evidence ${index + 1}] ${item.title ?? item.entity_id ?? ""}\n${item.excerpt ?? JSON.stringify(item.entity ?? item)}\nSource: ${item.source_uri ?? item.chunk_id ?? item.source ?? "unknown"}`).join("\n\n") : "No approved knowledge evidence was found.";
    return { context, evidence: allEvidence, provenance: allProvenance, limitations };
  }
  return {
    async answer(message: string, history = []): Promise<GroundedAnswer> {
      const prepared = await prepare(message);
      return { answer: await answerGenerator(message, prepared.context, history), evidence: prepared.evidence, provenance: prepared.provenance, limitations: prepared.limitations };
    },
    prepare,
    async stream(message, history = []) { const prepared = await prepare(message); return { ...prepared, stream: streamAnswer(message, prepared.context, history) }; },
  };
}
