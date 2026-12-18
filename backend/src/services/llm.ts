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

export async function generateAnswer(message: string, evidenceContext?: string): Promise<string> {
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
        content: evidenceContext ? `${message}\n\nApproved knowledge evidence:\n${evidenceContext}\n\nUse only this evidence for factual claims and state when it is insufficient.` : message,
      },
    ],
    temperature: 0.2,
  });

  return response.choices[0]?.message?.content ?? "";
}

export function isLlmConfigured(): boolean {
  return Boolean(appConfig.litellmApiKey);
}
