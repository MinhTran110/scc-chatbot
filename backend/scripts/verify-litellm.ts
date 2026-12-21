import "dotenv/config";

const baseUrl = (process.env.LITELLM_BASE_URL ?? "http://127.0.0.1:4000/v1").replace(/\/$/, "");
const apiKey = process.env.LITELLM_API_KEY;
const model = process.env.LITELLM_MODEL ?? "scc-assistant";

if (!apiKey) {
  console.error(JSON.stringify({ status: "BLOCKED", reason: "LITELLM_API_KEY is not configured" }));
  process.exit(2);
}

async function request(path: string, init: RequestInit = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  const text = await response.text();
  let body: unknown;
  try { body = JSON.parse(text); } catch { body = { raw: text.slice(0, 500) }; }
  return { response, body };
}

const models = await request("/models");
const modelList = (models.body as { data?: Array<{ id?: string }> })?.data ?? [];
const modelFound = modelList.some((item) => item.id === model);
const completion = await request("/chat/completions", {
  method: "POST",
  body: JSON.stringify({
    model,
    messages: [{ role: "user", content: "Reply with exactly: LITELLM_OK" }],
    temperature: 0,
    max_tokens: Number(process.env.LLM_VERIFY_MAX_TOKENS ?? 256),
  }),
});
const completionBody = completion.body as { choices?: Array<{ message?: { content?: string } }> };
const message = completionBody.choices?.[0]?.message as { content?: string; reasoning?: string } | undefined;
const content = message?.content ?? "";

console.log(JSON.stringify({
  status: models.response.ok && completion.response.ok && Boolean(content) ? "PASS" : "FAIL",
  base_url: baseUrl,
  model,
  models_http_status: models.response.status,
  model_alias_present: modelFound,
  completion_http_status: completion.response.status,
  response_received: Boolean(content),
  finish_reason: completionBody.choices?.[0]?.finish_reason,
  response_preview: content.slice(0, 100),
}, null, 2));

if (!models.response.ok || !completion.response.ok || !content) process.exit(1);
