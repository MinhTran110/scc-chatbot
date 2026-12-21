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
  });
  return client;
}

type ChatContext = Array<{ role: string; content: string }>;

function userPrompt(message: string, evidenceContext?: string, history: ChatContext = []): string {
  const conversation = history.slice(-8).map((item) => `${item.role}: ${item.content}`).join("\n");
  return `${conversation ? `Previous conversation:\n${conversation}\n\n` : ""}${message}${evidenceContext ? `\n\nApproved knowledge evidence:\n${evidenceContext}\n\nUse only this evidence for factual claims and state when it is insufficient.` : ""}`;
}

export async function generateAnswer(message: string, evidenceContext?: string, history: ChatContext = []): Promise<string> {
  const response = await getClient().chat.completions.create({
    model: appConfig.litellmModel,
    messages: [
      {
        role: "system",
        content:
          "You are an AI assistant for the SCC anomaly detection system. Answer clearly and accurately. Do not invent system metrics or operational facts.",
      },
      {
        role: "user",
        content: userPrompt(message, evidenceContext, history),
      },
    ],
    temperature: 0.2,
  });

  return response.choices[0]?.message?.content ?? "";
}

export async function* streamAnswer(message: string, evidenceContext?: string, history: ChatContext = []): AsyncGenerator<string> {
  const response = await getClient().chat.completions.create({
    model: appConfig.litellmModel,
    stream: true,
    messages: [
      { role: "system", content: "You are an AI assistant for the SCC anomaly detection system. Answer clearly and accurately. Do not invent system metrics or operational facts." },
      { role: "user", content: userPrompt(message, evidenceContext, history) },
    ],
    temperature: 0.2,
  });
  for await (const part of response) {
    const delta = part.choices[0]?.delta?.content;
    if (delta) yield delta;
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
