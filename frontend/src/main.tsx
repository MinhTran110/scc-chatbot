import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

type ChatResponse = { answer: string; evidence?: Array<Record<string, unknown>>; provenance?: Array<Record<string, unknown>>; limitations?: string[]; error?: string; message?: string };
type ChatTurn = { id: number; question: string; response?: ChatResponse; error?: string };

function App() {
  const [input, setInput] = useState("");
  const [response, setResponse] = useState<ChatResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<ChatTurn[]>([]);
  const [streamingText, setStreamingText] = useState("");

  useEffect(() => {
    try { setHistory(JSON.parse(localStorage.getItem("scc-chat-history") ?? "[]")); } catch { setHistory([]); }
  }, []);

  function saveHistory(next: ChatTurn[]) {
    setHistory(next);
    localStorage.setItem("scc-chat-history", JSON.stringify(next.slice(-20)));
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!input.trim() || loading) return;
    setLoading(true); setError(null);
    setStreamingText("Retrieving approved evidence…");
    const question = input.trim();
    try {
      const result = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: question }) });
      const body = await result.json() as ChatResponse;
      if (!result.ok) throw new Error(body.message ?? body.error ?? "Chat request failed");
      setResponse(body);
      saveHistory([...history, { id: Date.now(), question, response: body }]);
    } catch (err) { const message = err instanceof Error ? err.message : "Chat request failed"; setError(message); saveHistory([...history, { id: Date.now(), question, error: message }]); }
    finally { setLoading(false); setStreamingText(""); }
  }

  return <main className="shell">
    <header><div><span className="eyebrow">SCC OPERATIONS</span><h1>Anomaly Assistant</h1><p>Evidence-grounded investigation with source provenance.</p></div><span className="status">READ ONLY</span></header>
    <section className="panel chat-panel">
      <form onSubmit={submit}><textarea value={input} onChange={(event) => setInput(event.target.value)} placeholder="Ask about an error, runbook, dependency or system behavior..." rows={4} /><button disabled={loading || !input.trim()}>{loading ? "Investigating…" : "Ask assistant"}</button></form>
      {loading && <div className="progress">{streamingText}</div>}
      {error && <div className="error"><strong>Request failed</strong><br />{error}<br /><small>Check backend health, Knowledge MCP availability and LiteLLM readiness.</small></div>}
      {!!history.length && <section className="history"><div className="section-heading"><h2>Conversation history</h2><button type="button" className="clear" onClick={() => { setHistory([]); localStorage.removeItem("scc-chat-history"); }}>Clear</button></div>{history.slice().reverse().map((turn) => <button type="button" className="history-item" key={turn.id} onClick={() => setInput(turn.question)}><strong>{turn.question}</strong><span>{turn.error ? "Error" : `${turn.response?.evidence?.length ?? 0} evidence`}</span></button>)}</section>}
      {response && <article className="answer"><h2>Answer</h2><p className="answer-text">{response.answer}</p>
        <div className="meta"><span>Evidence: {response.evidence?.length ?? 0}</span><span>Provenance: {response.provenance?.length ?? 0}</span></div>
         {!!response.evidence?.length && <><h3>Evidence</h3><div className="evidence-list">{response.evidence.map((item, index) => <div className="evidence" key={`${String(item.chunk_id ?? index)}-${index}`}><strong>{String(item.title ?? item.entity_id ?? "Source")}</strong><p>{String(item.excerpt ?? JSON.stringify(item))}</p><small>{String(item.source_uri ?? item.chunk_id ?? item.source ?? "unknown source")}</small><em>{String((item.provenance as Record<string, unknown> | undefined)?.status ?? item.status ?? "source-backed")}</em></div>)}</div></>}
        {!!response.limitations?.length && <div className="limitations"><strong>Limitations</strong><ul>{response.limitations.map((item) => <li key={item}>{item}</li>)}</ul></div>}
      </article>}
    </section>
  </main>;
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
