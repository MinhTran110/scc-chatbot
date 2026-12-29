import type { KnowledgeMcpClient, McpResponse } from "../mcp/client.js";
import { appConfig } from "../config/app.js";
import { generateAnswer, streamAnswer } from "../services/llm.js";
import { fetchLiveSccMetrics, type PageContext } from "../services/scc-metrics.js";

export type Evidence = Record<string, unknown>;
export type GroundedAnswer = { answer: string; evidence: Evidence[]; provenance: Evidence[]; limitations: string[] };

export interface RetrievalFirstOrchestrator {
  answer(message: string, history?: Array<{ role: string; content: string }>, pageContext?: PageContext): Promise<GroundedAnswer>;
  prepare(message: string, pageContext?: PageContext): Promise<{ context: string; evidence: Evidence[]; provenance: Evidence[]; limitations: string[] }>;
  stream(message: string, history?: Array<{ role: string; content: string }>, pageContext?: PageContext): Promise<{ stream: AsyncGenerator<string>; evidence: Evidence[]; provenance: Evidence[]; limitations: string[] }>;
}

function extractToolResult(response: McpResponse): Record<string, any> {
  if (response.error) throw new Error(`KNOWLEDGE_MCP_ERROR: ${response.error.message}`);
  const structured = response.result?.structuredContent;
  if (!structured || structured.status !== "success") throw new Error("KNOWLEDGE_MCP_INVALID_RESULT");
  return structured;
}

function candidateEntityIds(message: string, pageContext?: PageContext): string[] {
  const ids = new Set<string>();
  const combined = [
    message,
    pageContext?.errorCode && pageContext.errorCode !== "All" ? pageContext.errorCode : "",
    pageContext?.carrier && pageContext.carrier !== "All" ? pageContext.carrier : "",
    pageContext?.summary ?? "",
  ].join(" ");
  for (const match of combined.matchAll(/\b(?:[45]\d\d(?:_[A-Z]+)+|[A-Z][A-Z0-9]+_ERROR)\b/g)) {
    ids.add(`error:${match[0]}`);
  }
  if (/\b(?:TRAFFIC_SPIKE|đột biến tải|surge)\b/i.test(combined)) {
    ids.add("anomaly:TRAFFIC_SPIKE");
    ids.add("runbook:p2_pacing_throttle");
  }
  if (/\b(?:DROP_TRAFFIC|SILENT_DROP|tụt lưu lượng|traffic drop)\b/i.test(combined)) {
    ids.add("anomaly:DROP_TRAFFIC");
    ids.add("runbook:p1_pbx_outage");
  }
  if (/\b(?:QUALITY_DEGRADATION|DURATION_DROP|suy giảm chất lượng)\b/i.test(combined)) {
    ids.add("anomaly:QUALITY_DEGRADATION");
    ids.add("runbook:p2_quality_degradation");
  }
  for (const match of combined.matchAll(/\b(?:VIETTEL|VNPT|MOBIFONE|FPT)\b/gi)) {
    ids.add(`carrier:${match[0].toUpperCase()}`);
  }
  for (const match of combined.matchAll(/(?:campaign|chiến\s+dịch)\s*#?(\d{1,6})\b/gi)) {
    ids.add(`campaign:campaign_${match[1]}`);
  }
  for (const match of combined.matchAll(/\b(?:error|anomaly|carrier|campaign|service|table|runbook):[A-Za-z0-9_.-]+/gi)) {
    const normalized = match[0]
      .toLowerCase()
      .replace(/^error:(.*)$/, (_, value) => `error:${value.toUpperCase()}`)
      .replace(/^anomaly:(.*)$/, (_, value) => `anomaly:${value.toUpperCase()}`)
      .replace(/^carrier:(.*)$/, (_, value) => `carrier:${value.toUpperCase()}`);
    ids.add(normalized);
  }
  if (ids.size === 0 && pageContext) {
    if (/(?:redis|worker|producer|pipeline|luồng|kiến trúc|architecture|hoạt động|hệ thống)/i.test(message)) {
      ids.add("service:scc_producer");
      ids.add("service:stream_consumer_worker");
      ids.add("service:fastapi_v2");
    }
    if (/(?:shadow|hst|adwin|ad2|drift|early|1m|5m|15m)/i.test(message)) ids.add("service:early_detection_shadow");
    if (/(?:campaign|chiến dịch|target|mục tiêu)/i.test(message)) ids.add("service:campaigns_manager");
    if (/(?:quality|dlq|rebuild|reconcil|chất lượng)/i.test(message)) ids.add("service:data_quality_guard");
    if (/(?:failover|sop|runbook|xử lý|sự cố|incident)/i.test(message)) ids.add("runbook:p1_sip_trunk_failover");
  }
  return [...ids].slice(0, 4);
}

function graphEvidence(result: Record<string, any>, entityId: string): Evidence[] {
  const data = result.data ?? {};
  const entity = data.entity;
  if (!entity) return [];
  const source = String(result.provenance?.[0]?.source ?? "neo4j_aura");
  const desc = entity.description ? `${entity.description}${entity.sop_summary ? ` | SOP: ${entity.sop_summary}` : ""}` : JSON.stringify(entity);
  return [{
    source,
    source_uri: source,
    retrieval: "graph",
    entity_id: entityId,
    title: `${entity.canonical_name ?? entityId} (${entity.entity_type ?? "Entity"})`,
    excerpt: desc,
    entity,
    document_ids: result.evidence?.[0]?.document_ids ?? [],
    status: String(entity.verification_status ?? "verified"),
  }];
}

function formatRelationshipExcerpt(entityId: string, rows: Array<Record<string, any>>): string {
  return rows
    .slice(0, 8)
    .map((r) => `${entityId} -[${r.relationship_type}]-> ${r.other_id}${r.relationship?.sop ? ` (${r.relationship.sop})` : r.relationship?.mode ? ` (${r.relationship.mode})` : ""}`)
    .join(" | ");
}

export function createRetrievalFirstOrchestrator(client: KnowledgeMcpClient, answerGenerator = generateAnswer): RetrievalFirstOrchestrator {
  async function prepare(message: string, pageContext?: PageContext) {
    const docLimit = pageContext ? 5 : 8;
    const response = await client.callTool("search_knowledge", { query: message, limit: docLimit });
    const result = extractToolResult(response);
    const evidence = Array.isArray(result.evidence) ? result.evidence : [];
    const provenance = Array.isArray(result.provenance) ? result.provenance : [];
    const limitations = Array.isArray(result.limitations) ? [...result.limitations] : [];
    const graphEvidenceItems: Evidence[] = [];
    const graphProvenance: Evidence[] = [];

    for (const entityId of candidateEntityIds(message, pageContext)) {
      try {
        const graphResult = extractToolResult(await client.callTool("get_entity_details", { entity_id: entityId }));
        graphEvidenceItems.push(...graphEvidence(graphResult, entityId));
        if (Array.isArray(graphResult.provenance)) graphProvenance.push(...graphResult.provenance);
        for (const [tool, args, key] of [["get_entity_relationships", { entity_id: entityId, limit: 20 }, "relationships"], ["get_subgraph", { entity_id: entityId, max_hops: 2, limit: 20 }, "paths"]] as const) {
          const graphPart = extractToolResult(await client.callTool(tool, args));
          if (Array.isArray(graphPart.data?.[key]) && graphPart.data[key].length) {
            const source = String(graphPart.provenance?.[0]?.source ?? "neo4j_aura");
            graphEvidenceItems.push({
              source,
              source_uri: source,
              retrieval: tool,
              entity_id: entityId,
              title: tool === "get_entity_relationships" ? `Graph Relationships: ${entityId}` : `Graph Subgraph (${graphPart.data.max_hops ?? 2} hops): ${entityId}`,
              excerpt: tool === "get_entity_relationships" ? formatRelationshipExcerpt(entityId, graphPart.data[key]) : `${graphPart.data[key].length} bounded graph paths connected to ${entityId}`,
              [key]: graphPart.data[key],
              status: "graph-verified",
            });
          }
          if (Array.isArray(graphPart.provenance)) graphProvenance.push(...graphPart.provenance);
        }
      } catch {
        limitations.push(`graph_lookup_unavailable:${entityId}`);
      }
    }

    const liveBundle = await fetchLiveSccMetrics(appConfig.sccApiBaseUrl, pageContext, message);
    limitations.push(...liveBundle.limitations);
    if (!appConfig.litellmApiKey && appConfig.llmFallbackRetrievalOnly) {
      limitations.push("llm_synthesis_unavailable:showing_grounded_retrieval_only");
    }

    const isArchQuestion = /(?:luồng|kiến trúc|architecture|pipeline|hoạt động của hệ thống|how does)/i.test(message) && !/(?:503|500|504|429|408|lỗi|error|sự cố|incident|carrier|nhà mạng)/i.test(message);
    const orderedLive = isArchQuestion ? liveBundle.evidence.slice(0, 1) : liveBundle.evidence;
    const allEvidence = isArchQuestion
      ? [...graphEvidenceItems, ...evidence, ...orderedLive]
      : [...orderedLive, ...evidence, ...graphEvidenceItems];
    const allProvenance = [...liveBundle.provenance, ...provenance, ...graphProvenance];
    const uiContextLine = pageContext?.page
      ? `Active UI Screen: ${pageContext.page}${pageContext.range ? ` | Range=${pageContext.range}` : ""}${pageContext.carrier && pageContext.carrier !== "All" ? ` | Carrier=${pageContext.carrier}` : ""}${pageContext.errorCode && pageContext.errorCode !== "All" ? ` | Error=${pageContext.errorCode}` : ""}${pageContext.summary ? ` | Focus=${pageContext.summary}` : ""}\n\n`
      : "";
    const context = uiContextLine + (allEvidence.length
      ? allEvidence.map((item: any, index) => `[Evidence ${index + 1}] ${item.title ?? item.entity_id ?? ""}\n${item.excerpt ?? JSON.stringify(item.entity ?? item)}\nSource: ${item.source_uri ?? item.chunk_id ?? item.source ?? "unknown"}`).join("\n\n")
      : "No approved knowledge evidence was found.");
    return { context, evidence: allEvidence, provenance: allProvenance, limitations };
  }
  return {
    async answer(message: string, history = [], pageContext?: PageContext): Promise<GroundedAnswer> {
      const prepared = await prepare(message, pageContext);
      return { answer: await answerGenerator(message, prepared.context, history), evidence: prepared.evidence, provenance: prepared.provenance, limitations: prepared.limitations };
    },
    prepare,
    async stream(message, history = [], pageContext?: PageContext) {
      const prepared = await prepare(message, pageContext);
      return { ...prepared, stream: streamAnswer(message, prepared.context, history) };
    },
  };
}
