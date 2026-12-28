import OpenAI from "openai";
import { appConfig } from "../config/app.js";

let client: OpenAI | undefined;

function getClient(): OpenAI {
  if (!appConfig.litellmApiKey) {
    throw new Error("LLM_NOT_CONFIGURED: LITELLM_API_KEY is not configured");
  }

  client ??= new OpenAI({
    baseURL: appConfig.litellmBaseUrl,
    apiKey: appConfig.litellmApiKey,
    timeout: appConfig.llmTimeoutMs,
    maxRetries: appConfig.llmMaxRetries,
    defaultHeaders: {
      "HTTP-Referer": process.env.OR_SITE_URL ?? "http://localhost:5173",
      "X-Title": process.env.OR_APP_NAME ?? "SCC Observability AI Assistant",
    },
  });
  return client;
}

type ChatContext = Array<{ role: string; content: string }>;

function userPrompt(message: string, evidenceContext?: string, history: ChatContext = []): string {
  const conversation = history.slice(-8).map((item) => `${item.role}: ${item.content}`).join("\n");
  return `${conversation ? `Previous conversation:\n${conversation}\n\n` : ""}${message}${evidenceContext ? `\n\nApproved knowledge evidence:\n${evidenceContext}\n\nUse only this evidence for factual claims and state when it is insufficient.` : ""}`;
}

const SYSTEM_PROMPT =
  "You are the SCC Observability AI Assistant (Read-Only NOC & Analytics Copilot). " +
  "Rules:\n" +
  "1. Answer concisely and clearly in the user's language (Vietnamese or English).\n" +
  "2. Ground every factual claim ONLY in the provided Evidence blocks (Live SCC SQL Telemetry, Neo4j Knowledge Graph, and Approved Docs). Cite compactly like [1], [2].\n" +
  "3. When comparing carriers, SIP error codes, or metrics, present a clean Markdown table.\n" +
  "4. NEVER fabricate metrics, carriers, or entities absent from the evidence. If asked about an unknown carrier/metric or asked to modify data / send Telegram alerts, refuse clearly and state that this assistant is strictly Read-Only and never triggers production alerts or Telegram.\n" +
  "5. Prefer Live SCC SQL Telemetry and v2 architecture docs over older planning notes if there is any historical discrepancy.";

function synthesizeGroundedFallback(message: string, evidenceContext?: string): string {
  const blocks = (evidenceContext ?? "")
    .split(/\n\n+/)
    .map((b) => b.trim())
    .filter(Boolean);
  const liveBlocks = blocks.filter((b) => b.includes("Source: /api/v1/") || b.includes("Live SCC") || b.includes("Top Grouped NOC") || b.includes("Top Technical SIP") || b.includes("Live Carrier"));
  const graphBlocks = blocks.filter((b) => b.includes("Source: neo4j_"));
  const docBlocks = blocks.filter((b) => !liveBlocks.includes(b) && !graphBlocks.includes(b));

  const sections: string[] = [
    `> **Grounded GraphRAG & Live Telemetry Mode** *(LiteLLM / API key chưa được kết nối — đang trả trực tiếp bằng chứng đã truy xuất từ SCC Live API, Neo4j Knowledge Graph và Knowledge Store; chỉ cần nạp \`GEMINI_API_KEY\` / \`OPENAI_API_KEY\` hoặc bật LiteLLM để kích hoạt suy luận tự nhiên)*`,
    "",
    `### Câu hỏi đang điều tra`,
    `> ${message}`,
  ];

  if (liveBlocks.length) {
    sections.push("", "### 1. Dữ liệu vận hành trực tiếp (SCC Live SQL API — Read-Only)");
    for (const blk of liveBlocks.slice(0, 4)) {
      const lines = blk.split("\n");
      const title = lines[0]?.replace(/^\[Evidence \d+\]\s*/, "") ?? "Live Metrics";
      const body = lines.slice(1, -1).join(" ");
      sections.push(`- **${title}:** ${body}`);
    }
  }

  if (graphBlocks.length) {
    sections.push("", "### 2. Ngữ cảnh Đồ thị Tri thức (Neo4j Knowledge Graph)");
    for (const blk of graphBlocks.slice(0, 6)) {
      const lines = blk.split("\n");
      const title = lines[0]?.replace(/^\[Evidence \d+\]\s*/, "") ?? "Graph Entity";
      const body = lines.slice(1, -1).join(" ");
      sections.push(`- **${title}:** ${body}`);
    }
  }

  if (docBlocks.length) {
    sections.push("", "### 3. Tài liệu & Runbook liên quan (Knowledge Store)");
    for (const blk of docBlocks.slice(0, 4)) {
      const lines = blk.split("\n");
      const title = lines[0]?.replace(/^\[Evidence \d+\]\s*/, "") ?? "Document";
      const body = lines.slice(1, -1).join(" ").slice(0, 320);
      const src = lines[lines.length - 1] ?? "";
      sections.push(`- **${title}:** ${body}${body.length >= 320 ? "…" : ""} *(${src})*`);
    }
  }

  if (!liveBlocks.length && !graphBlocks.length && !docBlocks.length) {
    sections.push("", "_Không tìm thấy bằng chứng khớp trực tiếp cho câu hỏi này trong Knowledge Store hoặc Neo4j._");
  }

  return sections.join("\n");
}

export async function generateAnswer(message: string, evidenceContext?: string, history: ChatContext = []): Promise<string> {
  if (!appConfig.litellmApiKey && appConfig.llmFallbackRetrievalOnly) {
    return synthesizeGroundedFallback(message, evidenceContext);
  }
  try {
    const response = await getClient().chat.completions.create({
      model: appConfig.litellmModel,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userPrompt(message, evidenceContext, history) },
      ],
      temperature: 0.2,
      max_tokens: 1024,
    });
    return response.choices[0]?.message?.content ?? "";
  } catch (err) {
    if (appConfig.llmFallbackRetrievalOnly) {
      return synthesizeGroundedFallback(message, evidenceContext);
    }
    throw err;
  }
}

export async function* streamAnswer(message: string, evidenceContext?: string, history: ChatContext = []): AsyncGenerator<string> {
  if (!appConfig.litellmApiKey && appConfig.llmFallbackRetrievalOnly) {
    yield synthesizeGroundedFallback(message, evidenceContext);
    return;
  }
  try {
    const response = await getClient().chat.completions.create({
      model: appConfig.litellmModel,
      stream: true,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userPrompt(message, evidenceContext, history) },
      ],
      temperature: 0.2,
      max_tokens: 1024,
    });
    for await (const part of response) {
      const delta = part.choices[0]?.delta?.content;
      if (delta) yield delta;
    }
  } catch (err) {
    if (appConfig.llmFallbackRetrievalOnly) {
      yield synthesizeGroundedFallback(message, evidenceContext);
      return;
    }
    throw err;
  }
}

export function isLlmConfigured(): boolean {
  return Boolean(appConfig.litellmApiKey);
}

export async function probeLlm(): Promise<{ configured: boolean; reachable: boolean; model: string; status?: number }> {
  if (!appConfig.litellmApiKey) return { configured: false, reachable: false, model: appConfig.litellmModel };
  try {
    const response = await fetch(`${appConfig.litellmBaseUrl.replace(/\/$/, "")}/models`, {
      headers: { Authorization: `Bearer ${appConfig.litellmApiKey}` },
      signal: AbortSignal.timeout(Math.min(appConfig.llmTimeoutMs, 3000)),
    });
    return { configured: true, reachable: response.ok, model: appConfig.litellmModel, status: response.status };
  } catch { return { configured: true, reachable: false, model: appConfig.litellmModel }; }
}
