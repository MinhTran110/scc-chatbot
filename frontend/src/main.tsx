import { StrictMode, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import "./styles.css";

type Evidence = Record<string, unknown>;
type ChatResponse = { answer: string; evidence?: Evidence[]; provenance?: Evidence[]; limitations?: string[]; error?: string; message?: string };
type ChatMessage = { role: "user" | "assistant"; content: string; response?: ChatResponse };
type Conversation = { id: number; title: string; messages: ChatMessage[]; note?: string; error?: string };

function EvidenceCard({ item, index }: { item: Evidence; index: number }) {
  const [expanded, setExpanded] = useState(false);
  const text = String(item.excerpt ?? JSON.stringify(item));
  const preview = text.length > 420 ? `${text.slice(0, 420)}…` : text;
  return <article className="source-card"><div className="source-index">{String(index + 1).padStart(2, "0")}</div><div><strong>{String(item.title ?? item.entity_id ?? "Knowledge source")}</strong><p>{expanded || text.length <= 420 ? text : preview}</p>{text.length > 420 && <button className="source-expand" onClick={() => setExpanded(!expanded)}>{expanded ? "Show less" : "Show more"}</button>}<small>{String(item.source_uri ?? item.chunk_id ?? item.source ?? "Unknown source")}</small><span className="verified">● {String((item.provenance as Record<string, unknown> | undefined)?.status ?? item.status ?? "source-backed")}</span></div></article>;
}

const prompts = [
  "Explain 503_CONGESTION and its operational meaning",
  "How does the SCC time-series pipeline work?",
  "What evidence supports the current graph architecture?",
];

function App() {
  const [input, setInput] = useState("");
  const [history, setHistory] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [theme, setTheme] = useState<"light" | "dark">(() => (localStorage.getItem("scc-theme") as "light" | "dark") || "light");
  const [showSources, setShowSources] = useState(true);

  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem("scc-conversations") ?? "[]") as Conversation[];
      setHistory(stored);
      setActiveId(stored[0]?.id ?? null);
    } catch { setHistory([]); }
  }, []);

  const active = history.find((conversation) => conversation.id === activeId) ?? null;
  const hasConversation = Boolean(active);
  const lastResponse = [...(active?.messages ?? [])].reverse().find((message) => message.response)?.response;
  const evidence = lastResponse?.evidence ?? [];
  const provenance = lastResponse?.provenance ?? [];
  const limitations = lastResponse?.limitations ?? [];
  const sourceCount = useMemo(() => new Set(provenance.map((item) => String(item.source_uri ?? item.source ?? ""))).size, [provenance]);

  function saveHistory(next: Conversation[]) {
    const trimmed = next.slice(-30);
    setHistory(trimmed);
    localStorage.setItem("scc-conversations", JSON.stringify(trimmed));
  }

  function newChat() { setActiveId(null); setInput(""); setError(null); }
  function toggleTheme() { const next = theme === "light" ? "dark" : "light"; setTheme(next); localStorage.setItem("scc-theme", next); }
  function updateNote(value: string) { if (!active) return; saveHistory(history.map((item) => item.id === active.id ? { ...item, note: value } : item)); }

  async function submit(event?: React.FormEvent) {
    event?.preventDefault();
    const question = input.trim();
    if (!question || loading) return;
    setLoading(true); setError(null);
    const conversation = active ?? { id: Date.now(), title: question, messages: [] };
    const existingMessages = conversation.messages;
    const nextMessages = [...existingMessages, { role: "user" as const, content: question }];
    setHistory((items) => items.some((item) => item.id === conversation.id) ? items.map((item) => item.id === conversation.id ? { ...item, messages: nextMessages } : item) : [conversation, ...items]);
    setActiveId(conversation.id);
    try {
      const apiHistory = existingMessages.map((item) => ({ role: item.role, content: item.content }));
      const result = await fetch("/api/chat/stream", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: question, history: apiHistory }) });
      if (!result.ok || !result.body) { const raw = await result.text(); throw new Error(raw || `Chat request failed (HTTP ${result.status})`); }
      const reader = result.body.getReader(); const decoder = new TextDecoder(); let buffer = new Uint8Array(0); let answer = ""; let metadata: ChatResponse = { answer: "" };
      const append = (chunk: Uint8Array) => { const next = new Uint8Array(buffer.length + chunk.length); next.set(buffer); next.set(chunk, buffer.length); buffer = next; };
      const applyFrames = () => {
        while (true) {
          let separator = -1;
          for (let index = 0; index < buffer.length; index += 1) { if (buffer[index] === 10) { separator = index; break; } }
          if (separator < 0) return;
          const lengthText = decoder.decode(buffer.slice(0, separator));
          const length = Number(lengthText);
          if (!Number.isSafeInteger(length) || length < 0) throw new Error("Invalid stream frame length");
          const payloadStart = separator + 1;
          if (buffer.length < payloadStart + length) return;
          const payload = decoder.decode(buffer.slice(payloadStart, payloadStart + length));
          buffer = buffer.slice(payloadStart + length);
          if (buffer[0] === 10) buffer = buffer.slice(1);
          const frame = JSON.parse(payload) as { type: string; content?: string; evidence?: Evidence[]; provenance?: Evidence[]; limitations?: string[] };
          if (frame.type === "meta") metadata = { ...metadata, evidence: frame.evidence, provenance: frame.provenance, limitations: frame.limitations };
          if (frame.type === "delta") {
            answer += frame.content ?? "";
            const partial = { role: "assistant" as const, content: answer, response: { ...metadata, answer } };
            setHistory((items) => items.map((item) => item.id === conversation.id ? { ...item, messages: [...nextMessages, partial] } : item));
          }
        }
      };
      while (true) { const { value, done } = await reader.read(); if (done) break; append(value); applyFrames(); }
      applyFrames();
      const assistant = { role: "assistant" as const, content: answer, response: { ...metadata, answer } };
      const updated = history.some((item) => item.id === conversation.id)
        ? history.map((item) => item.id === conversation.id ? { ...item, messages: [...nextMessages, assistant] } : item)
        : [{ ...conversation, messages: [...nextMessages, assistant] }, ...history];
      saveHistory(updated); setActiveId(conversation.id); setInput("");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Chat request failed";
      setError(message); saveHistory(history.map((item) => item.id === conversation.id ? { ...item, error: message } : item));
    } finally { setLoading(false); }
  }

  return <div className={`app-shell theme-${theme}`}>
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark">S</div><div><strong>SCC Assistant</strong><small>Operational intelligence</small></div></div>
      <button className="new-chat" onClick={newChat}><span>＋</span> New chat <kbd>⌘ K</kbd></button>
      <div className="side-label">Recent conversations</div>
      <div className="history-list">{history.map((conversation) => <button className={`history-row ${active?.id === conversation.id ? "selected" : ""}`} key={conversation.id} onClick={() => { setActiveId(conversation.id); setError(conversation.error ?? null); }}><span className="history-dot">{conversation.error ? "!" : "✦"}</span><span>{conversation.title}</span></button>)}{!history.length && <p className="empty-history">Your investigations will appear here.</p>}</div>
      <div className="sidebar-footer"><span className="live-dot" /> Read-only workspace <span className="footer-version">v0.1</span></div>
    </aside>
    <main className="main-area">
      <header className="topbar"><div><span className="top-kicker">SCC ANOMALY DETECTION</span><h1>Knowledge assistant</h1></div><div className="top-actions"><span className="readonly-badge">⌁ READ ONLY</span><button className="icon-button" onClick={toggleTheme} title="Toggle theme">{theme === "light" ? "☾" : "☀"}</button></div></header>
      <section className={`conversation ${!hasConversation ? "empty-conversation" : ""}`}>
        {!hasConversation && !loading ? <div className="welcome"><div className="welcome-orb">✦</div><h2>How can I help you today?</h2><p>Ask about anomalies, errors, dependencies, runbooks or SCC pipeline behavior.</p><div className="prompt-grid">{prompts.map((prompt) => <button key={prompt} onClick={() => { setInput(prompt); }}>{prompt}<span>↗</span></button>)}</div><div className="corpus-summary"><span>Knowledge base</span><strong>14 documents</strong><small>52 chunks · lexical + graph-ready provenance</small></div></div> : <div className="thread">
          {active?.messages.map((message, index) => message.role === "user" ? <div className="turn" key={index}><div className="user-avatar">You</div><div className="turn-body"><div className="question">{message.content}</div></div></div> : <div className="turn" key={index}><div className="assistant-avatar">✦</div><div className="turn-body"><div className="assistant-card"><div className="assistant-label">SCC Assistant</div><div className="answer-text markdown"><ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown></div>{message.response && <div className="metrics-row"><span>Evidence <b>{message.response.evidence?.length ?? 0}</b></span><span>Sources <b>{new Set((message.response.provenance ?? []).map((item) => String(item.source_uri ?? item.source ?? ""))).size}</b></span><span>Provenance <b>{message.response.provenance?.length ?? 0}</b></span></div>}</div></div></div>)}
        </div>}
        {loading && <div className="loading-row"><span className="spinner" /> Retrieving evidence and investigating…</div>}
        {error && <div className="error-card"><strong>Unable to complete investigation</strong><span>{error}</span><small>Check backend health, Knowledge MCP and LiteLLM readiness.</small></div>}
      </section>
      <section className="composer-wrap"><form className="composer" onSubmit={submit}><textarea value={input} onChange={(event) => setInput(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); submit(); } }} placeholder="Ask a question about SCC…" rows={1} /><div className="composer-footer"><span className="composer-hint">Enter to send · Shift + Enter for new line</span><button className="send-button" disabled={!input.trim() || loading} aria-label="Send">➤</button></div></form></section>
    </main>
      {hasConversation && <aside className="evidence-panel"><div className="evidence-heading"><span className="panel-kicker">TRACE</span><h2>Evidence & provenance</h2><p>Sources used for this response</p></div><div className="trace-stats"><div><strong>{evidence.length}</strong><span>evidence</span></div><div><strong>{sourceCount}</strong><span>sources</span></div></div><button className="source-toggle" onClick={() => setShowSources(!showSources)}>{showSources ? "Hide sources" : "Show sources"}</button>{showSources && <div className="evidence-scroll">{evidence.map((item, index) => <EvidenceCard item={item} index={index} key={`${String(item.chunk_id ?? index)}-${index}`} />)}</div>}{active && <div className="notes-box"><label>Private note</label><textarea value={active.note ?? ""} onChange={(event) => updateNote(event.target.value)} placeholder="Add an investigation note…" rows={3} /></div>}{!!limitations.length && <div className="limitations"><strong>Notes</strong>{limitations.map((item) => <p key={item}>{item}</p>)}</div>}</aside>}
  </div>;
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
