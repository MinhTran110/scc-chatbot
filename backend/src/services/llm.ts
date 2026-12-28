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

const SYSTEM_PROMPT =
  "You are the SCC Observability AI Assistant (Read-Only NOC & Analytics Copilot). " +
  "Rules:\n" +
  "1. ALWAYS answer the LATEST user question directly and concisely in the user's language (Vietnamese or English). Previous conversation turns are background only — NEVER repeat or re-answer a previous turn when the user asks a new question.\n" +
  "2. Ground every factual claim ONLY in the provided Evidence blocks for the current question (Live SCC SQL Telemetry, Neo4j Knowledge Graph, and Approved Docs). Cite compactly like [1], [2].\n" +
  "3. When comparing carriers, SIP error codes, or metrics, present a clean concise Markdown table.\n" +
  "4. NEVER fabricate metrics, carriers, or entities absent from the evidence. If asked about an unknown carrier/metric or asked to modify data / send Telegram alerts, refuse clearly and state that this assistant is strictly Read-Only and never triggers production alerts or Telegram.\n" +
  "5. Prefer v2 architecture docs (README.md, Neo4j Knowledge Graph) and Live SCC SQL Telemetry over older planning notes.";

function buildChatMessages(
  message: string,
  evidenceContext?: string,
  history: ChatContext = [],
): Array<{ role: "system" | "user" | "assistant"; content: string }> {
  const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
    { role: "system", content: SYSTEM_PROMPT },
  ];
  for (const item of history.slice(-4)) {
    const role = item.role === "assistant" ? "assistant" : "user";
    const trimmed = String(item.content ?? "").trim();
    if (!trimmed) continue;
    messages.push({
      role,
      content: role === "assistant" && trimmed.length > 360 ? `${trimmed.slice(0, 360)}…` : trimmed,
    });
  }
  const currentBlock = [
    "=== CURRENT USER QUESTION (ANSWER THIS DIRECTLY) ===",
    message,
    ...(evidenceContext
      ? [
          "",
          "=== APPROVED EVIDENCE FOR CURRENT QUESTION ===",
          evidenceContext,
          "",
          "Use only this evidence for factual claims and state clearly if anything is insufficient.",
        ]
      : []),
  ].join("\n");
  messages.push({ role: "user", content: currentBlock });
  return messages;
}

function synthesizeGroundedFallback(message: string, evidenceContext?: string, reason: "not_configured" | "upstream_error" = "not_configured"): string {
  const blocks = (evidenceContext ?? "")
    .split(/\n\n+/)
    .map((b) => b.trim())
    .filter(Boolean);
  const liveBlocks = blocks.filter((b) => b.includes("Source: /api/v1/") || b.includes("Live SCC") || b.includes("Top Grouped NOC") || b.includes("Top Technical SIP") || b.includes("Live Carrier"));
  const graphBlocks = blocks.filter((b) => b.includes("Source: neo4j_"));
  const docBlocks = blocks.filter((b) => !liveBlocks.includes(b) && !graphBlocks.includes(b));

  const notice =
    reason === "upstream_error"
      ? `> **Grounded Fallback Mode** *(Model \`${appConfig.litellmModel}\` vừa timeout/quá tải trên OpenRouter free tier — tạm trả trực tiếp bằng chứng đã truy xuất từ Neo4j, Knowledge Store & Live SQL; bạn có thể thử gửi lại hoặc đặt \`OPENROUTER_MODEL=google/gemini-2.5-flash\` để phản hồi ổn định ~3s.)*`
      : `> **Grounded GraphRAG & Live Telemetry Mode** *(Chưa cấu hình API key LLM — đang trả trực tiếp bằng chứng đã truy xuất từ SCC Live API, Neo4j Knowledge Graph và Knowledge Store.)*`;

  const sections: string[] = [
    notice,
    "",
    `### Câu hỏi đang điều tra`,
    `> ${message}`,
  ];

  if (graphBlocks.length) {
    sections.push("", "### 1. Ngữ cảnh Đồ thị Tri thức (Neo4j Knowledge Graph)");
    for (const blk of graphBlocks.slice(0, 6)) {
      const lines = blk.split("\n");
      const title = lines[0]?.replace(/^\[Evidence \d+\]\s*/, "") ?? "Graph Entity";
      const body = lines.slice(1, -1).join(" ");
      sections.push(`- **${title}:** ${body}`);
    }
  }

  if (docBlocks.length) {
    sections.push("", "### 2. Tài liệu & Kiến trúc liên quan (Knowledge Store)");
    for (const blk of docBlocks.slice(0, 4)) {
      const lines = blk.split("\n");
      const title = lines[0]?.replace(/^\[Evidence \d+\]\s*/, "") ?? "Document";
      const body = lines.slice(1, -1).join(" ").slice(0, 320);
      const src = lines[lines.length - 1] ?? "";
      sections.push(`- **${title}:** ${body}${body.length >= 320 ? "…" : ""} *(${src})*`);
    }
  }

  if (liveBlocks.length) {
    sections.push("", "### 3. Dữ liệu vận hành trực tiếp (SCC Live SQL API — Read-Only)");
    for (const blk of liveBlocks.slice(0, 4)) {
      const lines = blk.split("\n");
      const title = lines[0]?.replace(/^\[Evidence \d+\]\s*/, "") ?? "Live Metrics";
      const body = lines.slice(1, -1).join(" ");
      sections.push(`- **${title}:** ${body}`);
    }
  }

  if (!liveBlocks.length && !graphBlocks.length && !docBlocks.length) {
    sections.push("", "_Không tìm thấy bằng chứng khớp trực tiếp cho câu hỏi này trong Knowledge Store hoặc Neo4j._");
  }

  return sections.join("\n");
}

export async function generateAnswer(message: string, evidenceContext?: string, history: ChatContext = []): Promise<string> {
  if (!appConfig.litellmApiKey && appConfig.llmFallbackRetrievalOnly) {
    return synthesizeGroundedFallback(message, evidenceContext, "not_configured");
  }
  try {
    const response = await getClient().chat.completions.create({
      model: appConfig.litellmModel,
      messages: buildChatMessages(message, evidenceContext, history),
      temperature: 0.2,
      max_tokens: 4096,
    });
    const text = (response.choices[0]?.message?.content ?? "").trim();
    if (!text && appConfig.llmFallbackRetrievalOnly) {
      return synthesizeGroundedFallback(message, evidenceContext, "upstream_error");
    }
    return text;
  } catch (err) {
    if (appConfig.llmFallbackRetrievalOnly) {
      return synthesizeGroundedFallback(message, evidenceContext, "upstream_error");
    }
    throw err;
  }
}

export async function* streamAnswer(message: string, evidenceContext?: string, history: ChatContext = []): AsyncGenerator<string> {
  if (!appConfig.litellmApiKey && appConfig.llmFallbackRetrievalOnly) {
    yield synthesizeGroundedFallback(message, evidenceContext, "not_configured");
    return;
  }
  try {
    const response = await getClient().chat.completions.create({
      model: appConfig.litellmModel,
      stream: true,
      messages: buildChatMessages(message, evidenceContext, history),
      temperature: 0.2,
      max_tokens: 4096,
    });
    let yielded = false;
    for await (const part of response) {
      const delta = part.choices[0]?.delta?.content;
      if (delta) {
        yielded = true;
        yield delta;
      }
    }
    if (!yielded && appConfig.llmFallbackRetrievalOnly) {
      yield synthesizeGroundedFallback(message, evidenceContext, "upstream_error");
    }
  } catch (err) {
    if (appConfig.llmFallbackRetrievalOnly) {
      yield synthesizeGroundedFallback(message, evidenceContext, "upstream_error");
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
