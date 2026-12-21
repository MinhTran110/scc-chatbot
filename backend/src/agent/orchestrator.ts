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
  return {
    async answer(message: string): Promise<GroundedAnswer> {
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
          const relationshipResult = extractToolResult(await client.callTool("get_entity_relationships", { entity_id: entityId, limit: 20 }));
          if (Array.isArray(relationshipResult.data?.relationships) && relationshipResult.data.relationships.length) {
            graphEvidenceItems.push({ source: "neo4j_aura", retrieval: "graph_relationships", entity_id: entityId, relationships: relationshipResult.data.relationships });
            if (Array.isArray(relationshipResult.provenance)) graphProvenance.push(...relationshipResult.provenance);
          }
          const subgraphResult = extractToolResult(await client.callTool("get_subgraph", { entity_id: entityId, max_hops: 2, limit: 20 }));
          if (Array.isArray(subgraphResult.data?.paths) && subgraphResult.data.paths.length) {
            graphEvidenceItems.push({ source: "neo4j_aura", retrieval: "graph_subgraph", entity_id: entityId, paths: subgraphResult.data.paths });
            if (Array.isArray(subgraphResult.provenance)) graphProvenance.push(...subgraphResult.provenance);
          }
        } catch (error) {
          limitations.push(`graph_lookup_unavailable:${entityId}`);
        }
      }
      const allEvidence = [...evidence, ...graphEvidenceItems];
      const allProvenance = [...provenance, ...graphProvenance];
      const context = allEvidence.length
        ? allEvidence.map((item: any, index: number) => `[Evidence ${index + 1}] ${item.title ?? item.entity_id ?? ""}\n${item.excerpt ?? JSON.stringify(item.entity ?? item)}\nSource: ${item.source_uri ?? item.chunk_id ?? item.source ?? "unknown"}`).join("\n\n")
        : "No approved knowledge evidence was found.";
      const answer = await answerGenerator(message, context);
      return { answer, evidence: allEvidence, provenance: allProvenance, limitations };
    },
  };
}
