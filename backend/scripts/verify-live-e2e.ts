import "dotenv/config";

const backendUrl = (process.env.BACKEND_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "");
const message = process.env.E2E_MESSAGE ?? "What is the gateway congestion runbook?";

const health = await fetch(`${backendUrl}/health`);
const readiness = await fetch(`${backendUrl}/health/ready`);
const chat = await fetch(`${backendUrl}/api/chat`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ message }),
});

const body = await chat.json().catch(() => ({})) as {
  answer?: string;
  evidence?: unknown[];
  provenance?: unknown[];
  limitations?: unknown[];
  error?: string;
};

console.log(JSON.stringify({
  status: health.ok && chat.ok && Boolean(body.answer) ? "PASS" : "FAIL",
  health_http_status: health.status,
  readiness_http_status: readiness.status,
  chat_http_status: chat.status,
  answer_received: Boolean(body.answer),
  evidence_count: body.evidence?.length ?? 0,
  provenance_count: body.provenance?.length ?? 0,
  limitations_count: body.limitations?.length ?? 0,
  error: body.error,
}, null, 2));

if (!health.ok || !chat.ok || !body.answer) process.exit(1);
