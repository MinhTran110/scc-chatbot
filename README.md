# SCC Anomaly Chatbot

SCC Anomaly Chatbot là trợ lý AI **read-only** hỗ trợ tra cứu, giải thích và điều tra các vấn đề liên quan đến SCC Anomaly Detection. Backend gọi các tool được allowlist của Knowledge MCP, thu thập evidence/provenance rồi mới gửi context có kiểm soát tới LLM thông qua LiteLLM.

> **Trạng thái:** prototype usable / retrieval-first vertical slice. Metrics MCP, pgvector, authentication/RBAC và production deployment chưa hoàn tất.

## Mục đích sử dụng

Chatbot hỗ trợ nhóm phát triển và vận hành SCC:

- Giải thích error code, pipeline, schema và thuật ngữ từ corpus đã ingest.
- Tìm source document/chunk có liên quan.
- Trả lời kèm evidence, source URI, provenance và limitations.
- Hỗ trợ điều tra anomaly theo hướng evidence-first.
- Tra cứu error/entity và bounded graph context khi Neo4j Aura khả dụng.
- Hỏi tiếp nhiều lượt trong cùng conversation.

Ví dụ câu hỏi:

```text
Explain 503_CONGESTION and its operational meaning.
How does the SCC time-series pipeline work?
What evidence supports the current graph architecture?
What must be verified before writing semantic relationships to Aura?
```

Không dùng chatbot để thay thế incident commander, thực thi SQL/Cypher tùy ý, ghi dữ liệu SCC/Neo4j, hoặc khẳng định root cause khi corpus không có evidence trực tiếp. Metrics MCP hiện chưa hoàn thiện nên không dùng chatbot làm nguồn operational metrics chính thức.

## Port và service

| Service | Port | Ghi chú |
|---|---:|---|
| Security agent | `8000` | Service có sẵn trên máy, không thay đổi |
| SCC chatbot backend | `8010` | Express API |
| SCC chatbot frontend | `5173` | React/Vite UI |
| LiteLLM | `4000` | OpenAI-compatible gateway |

Port `8000` dành cho security agent và **không được chatbot sử dụng**.

## Cách sử dụng nhanh

1. Khởi động LiteLLM ở `~/ai-gateway`.
2. Khởi động chatbot bằng Docker Compose hoặc backend/frontend thủ công.
3. Kiểm tra `/health/ready` trả HTTP `200`.
4. Mở `http://127.0.0.1:5173/`.
5. Nhập câu hỏi; các câu hỏi tiếp theo nằm trong cùng conversation cho đến khi bấm `New chat`.

Kiểm tra API:

```bash
curl -sS http://127.0.0.1:8010/api/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"Explain 503_CONGESTION"}'
```

Streaming API:

```bash
curl -N http://127.0.0.1:8010/api/chat/stream \
  -H 'Content-Type: application/json' \
  -d '{"message":"Explain the SCC time-series pipeline"}'
```

Frontend hỗ trợ conversation history, streaming, Markdown answer, evidence/provenance panel, private note và light/dark theme. History hiện lưu ở browser `localStorage`, chưa phải server-side persistence.

## Kiến trúc

```text
React/Vite UI :5173
        |
        v
Express Backend :8010
  - Chat API
  - Retrieval-first orchestrator
  - KnowledgeMcpClient
        |
        v
Knowledge MCP (stdio)
  - search_knowledge -> local Knowledge Store / lexical retrieval
  - graph tools      -> Neo4j Aura Query API khi network khả dụng
        |
        +--> LiteLLM :4000 -> model provider
```

## Chạy local

### LiteLLM

LiteLLM được quản lý ở repository riêng `~/ai-gateway`:

```bash
cd ~/ai-gateway
docker compose -f docker-compose.quickstart.yml --env-file .env up -d
```

Kiểm tra gateway:

```bash
curl -i http://127.0.0.1:4000/v1/models \
  -H "Authorization: Bearer $LITELLM_MASTER_KEY"
```

Backend cần các biến LiteLLM trong `backend/.env`:

```env
LITELLM_BASE_URL=http://127.0.0.1:4000/v1
LITELLM_API_KEY=<gateway-key>
LITELLM_MODEL=scc-assistant
```

Không commit `.env` hoặc credentials.

### Backend

```bash
cd backend
npm install
set -a; source .env; set +a
npm run dev
```

Backend chạy tại `http://127.0.0.1:8010`.

Endpoints:

```text
GET  /health
GET  /health/ready
POST /api/chat
POST /api/chat/stream
```

`/api/chat/stream` dùng length-prefixed JSON frames:

```text
<utf8-byte-length>\n<json-frame>\n
```

### Frontend

```bash
cd frontend
npm install
FRONTEND_PORT=5173 BACKEND_URL=http://127.0.0.1:8010 \
  npm run dev -- --host 127.0.0.1
```

Mở `http://127.0.0.1:5173/`.

### Chạy bằng Docker Compose ổn định

`docker-compose.chatbot.yml` tách riêng chatbot khỏi security agent. Nó bind backend ở `127.0.0.1:8010` và frontend ở `127.0.0.1:5173`; port `8000` không bị đụng tới. LiteLLM vẫn là dependency bên ngoài ở port `4000`.

Hai service có `restart: unless-stopped`, nên chúng tự khởi động lại sau lỗi process và sau khi Docker daemon khởi động lại. Sau lần cài đặt đầu tiên, không cần chạy dev server thủ công mỗi lần:

```bash
export LITELLM_API_KEY='<gateway-key>'
docker compose -f docker-compose.chatbot.yml up -d
docker compose -f docker-compose.chatbot.yml ps
```

Kiểm tra hoặc khởi động lại khi cần:

```bash
docker compose -f docker-compose.chatbot.yml ps
docker compose -f docker-compose.chatbot.yml logs -f backend frontend
docker compose -f docker-compose.chatbot.yml restart
```

Không ghi key vào file được commit. Dừng stack bằng:

```bash
docker compose -f docker-compose.chatbot.yml down
```

Frontend proxy:

```text
/api    -> http://127.0.0.1:8010/api
/health -> http://127.0.0.1:8010/health
```

UI hỗ trợ chat history theo conversation, nhiều lượt hỏi trong cùng phiên, streaming, Markdown answer, evidence/provenance, private note, light/dark theme và error/loading states.

## Knowledge Store và GraphRAG

Development store:

```text
.data/knowledge.json
```

SCC operational pilot store:

```text
.data/scc-operational-pilot/knowledge.json
```

Phase 1 pilot hiện có 10 documents, 69 chunks, 7 entity candidates và 0 semantic relationships. Provenance giữ source commit, manifest hash, content hash, authority, status và namespace.

Ingestion development:

```bash
PYTHONPATH=mcp-servers python3 -m knowledge.cli ingest docs \
  --store .data/knowledge.json
```

Pilot ingestion chỉ chạy khi manifest được approve:

```bash
PYTHONPATH=mcp-servers python3 -m knowledge.pilot_ingest \
  docs/knowledge/SCC_PILOT_CORPUS_MANIFEST.json \
  .data/scc-operational-pilot/knowledge.json \
  docs/knowledge/SCC_PHASE1_INGESTION_REPORT.json
```

Hiện có lexical retrieval, authority-aware ranking, evidence/provenance, bounded entity/relationship/subgraph tools và lexical+graph fusion. pgvector, embeddings, reranking và semantic relationship population chưa hoàn tất.

## Neo4j Aura

Aura audit read-only:

```bash
set -a; source .env; set +a
PYTHONPATH=mcp-servers python3 -m knowledge.scripts.neo4j_aura_audit
```

Script kiểm tra connectivity, labels, relationship types, constraints/indexes, duplicate IDs, node counts, technical lineage và bounded graph retrieval. Không có write query.

Live Aura có thể bị `BLOCKED` nếu network/proxy không cho phép truy cập. Không giả lập kết quả và không tuyên bố Hybrid E2E PASS khi chưa có runtime verification.

## Kiểm thử

Backend:

```bash
cd backend
npm run typecheck
npm run test:mcp
```

Frontend:

```bash
cd frontend
npm run typecheck
npm run build
```

Knowledge Python tests, chạy từ repository root:

```bash
PYTHONPATH=mcp-servers python3 -m unittest discover \
  -s mcp-servers/knowledge/tests -v

PYTHONPATH=mcp-servers python3 -m unittest discover \
  -s tests -p 'test_knowledge.py' -v
```

Live LiteLLM:

```bash
cd backend
npm run verify:litellm
npm run verify:e2e
```

## Documentation

```text
docs/PROJECT_PLAN.md
docs/IMPLEMENTATION_STATUS.md
docs/ARCHITECTURE.md
docs/DECISIONS.md
docs/SCC_SCHEMA_DISCOVERY.md
docs/knowledge/GRAPHRAG_ARCHITECTURE.md
docs/knowledge/INGESTION_SPEC.md
docs/knowledge/RETRIEVAL_SPEC.md
docs/knowledge/MCP_INTEGRATION.md
docs/knowledge/NEO4J_SCHEMA_SPEC.md
docs/knowledge/NEO4J_RUNTIME_ADAPTER.md
docs/knowledge/SCC_SOURCE_DISCOVERY.md
docs/knowledge/SCC_PILOT_CORPUS_MANIFEST.json
docs/knowledge/SCC_PHASE2_VALIDATION_REPORT.md
docs/knowledge/AURA_AUDIT_PACKAGE.md
```

## Current limitations

- No authentication/RBAC or document-level access control.
- No Metrics MCP implementation yet.
- No production conversation persistence.
- Knowledge Base is a pilot/vertical slice, not a complete SCC operational corpus.
- Neo4j Aura live access depends on network egress/proxy availability.
- Semantic graph edges are not populated without reviewed source assertions.
- LiteLLM gateway must be running separately at port `4000`.

---

## Technical report

### Executive summary

SCC Anomaly Chatbot is a retrieval-first assistant, not a generic autonomous agent. The backend retrieves approved knowledge before calling the model and returns the answer together with the evidence and provenance used to construct it.

The current implementation is intended for controlled internal development and architecture validation. It demonstrates the complete local path from browser request to retrieval, MCP tool execution, grounded LLM response and streamed UI rendering. It does not yet provide the identity, authorization, metrics access, persistence or network guarantees required for a production operational assistant.

### Scope matrix

| Capability | Current status | Notes |
|---|---|---|
| Browser chat UI | Available | React/Vite, conversation history, themes, notes |
| Multi-turn conversation | Available locally | History is stored in browser `localStorage` |
| Streaming response | Available | Length-prefixed UTF-8 JSON frames |
| Markdown response rendering | Available | GFM tables and code blocks supported |
| Knowledge MCP | Available | stdio JSON-RPC child process |
| Local lexical retrieval | Available | JSON knowledge store, bounded results |
| Evidence/provenance | Available | Returned by retrieval and chat response |
| Bounded graph retrieval | Implemented, environment-dependent | Requires Aura connectivity |
| Neo4j Aura live access | Blocked in current environment | Proxy/TLS and Bolt egress issue |
| Semantic graph population | Blocked by governance | No approved relationship assertions |
| Metrics MCP | Not implemented | SCC metric contracts still require approval |
| pgvector retrieval | Deferred | Lexical baseline comes first |
| Authentication/RBAC | Not implemented | Do not expose publicly |
| Production persistence | Not implemented | No server-side conversation database |

### Intended users

- SCC developers investigating technical behavior and source specifications.
- Data/platform engineers validating anomaly-detection pipeline assumptions.
- Knowledge-engineering teams evaluating ingestion, retrieval and provenance.
- Architecture reviewers assessing the GraphRAG and MCP boundaries.
- Operators using the assistant as a read-only research aid after the corpus and access controls are approved.

### Core design principles

1. **Read-only by default:** chat does not mutate SCC data or graph data.
2. **Evidence before generation:** retrieval is performed before the LLM call.
3. **Controlled tools:** only fixed, validated MCP tools are exposed.
4. **Provenance is part of the response:** evidence must retain source identity and status.
5. **No inferred graph truth:** co-occurrence is not converted into a relationship.
6. **Explicit limitations:** unavailable dependencies and insufficient evidence are surfaced.
7. **Separate environments:** pilot operational knowledge uses its own namespace.
8. **No secrets in source control:** `.env`, `.data` and credentials stay local.

## Detailed runtime architecture

### Browser/UI layer

The browser loads the Vite application from port `5173`. The UI sends requests to relative `/api` paths so that the Vite proxy forwards them to backend port `8010`. This avoids exposing the LiteLLM key to the browser.

The UI maintains a local conversation structure:

```text
Conversation {
  id,
  title,
  messages: [
    { role: "user", content },
    { role: "assistant", content, response }
  ],
  note
}
```

The browser sends only bounded conversation history to the backend. The backend limits the history included in the LLM prompt to recent messages.

### Backend/API layer

The Express backend is the policy boundary. It owns:

- Request validation.
- Conversation context handling.
- Knowledge MCP process lifecycle.
- MCP tool allowlist enforcement.
- Retrieval-first orchestration.
- Evidence and provenance assembly.
- LLM client configuration.
- Streaming protocol framing.
- Health and readiness reporting.

The LLM never receives database credentials, unrestricted Cypher, unrestricted SQL or direct browser access to LiteLLM.

### Knowledge/MCP layer

Knowledge MCP is a Python process started by the backend through stdio. The transport is a minimal JSON-RPC implementation with an allowlisted tool catalog. The current tools are:

```text
search_knowledge(query, limit)
get_entity_details(entity_id)
get_entity_relationships(entity_id, limit)
get_subgraph(entity_id, max_hops, limit)
```

The MCP server can use the local JSON store for lexical retrieval. Graph tools use the configured Neo4j Query API adapter when a graph connection is available.

### Model layer

The backend uses the OpenAI-compatible LiteLLM API. LiteLLM hides provider-specific details and exposes a model alias such as `scc-assistant`. The backend supports both normal completion and streamed completion.

### Graph layer

Neo4j is a target graph store for entities and evidence-backed relationships. It is not required for local lexical chat to start, but graph evidence is unavailable while Aura connectivity is blocked.

## Request lifecycle

### Synchronous request

```text
POST /api/chat
  -> validate message
  -> search_knowledge
  -> identify explicit entity IDs
  -> perform bounded graph lookups
  -> merge evidence and provenance
  -> build grounded prompt
  -> call LiteLLM
  -> return answer/evidence/provenance/limitations
```

### Streaming request

```text
POST /api/chat/stream
  -> perform retrieval and emit meta frame
  -> call LiteLLM with stream=true
  -> emit one delta frame per content fragment
  -> emit done frame
```

### Error behavior

| Condition | Typical response |
|---|---|
| Empty message | HTTP `400` |
| Missing LLM configuration | HTTP `503`, `llm_not_configured` |
| Knowledge MCP timeout/error | HTTP `503`, `knowledge_unavailable` |
| LLM/provider failure | HTTP `502`, `llm_unavailable` |
| LiteLLM unavailable at readiness probe | HTTP `503`, `degraded` |

## API reference

### `GET /health`

Process liveness only:

```json
{
  "status": "ok",
  "service": "backend"
}
```

### `GET /health/ready`

Readiness probes LiteLLM `/v1/models` with a bounded timeout. A successful response looks like:

```json
{
  "status": "ready",
  "service": "backend",
  "dependencies": {
    "litellm": {
      "configured": true,
      "reachable": true,
      "model": "scc-assistant",
      "status": 200
    }
  }
}
```

`/health` being `200` does not imply that chat is ready. Use `/health/ready` for dependency readiness.

### `POST /api/chat`

Request:

```json
{
  "message": "Explain 503_CONGESTION",
  "history": [
    {"role": "user", "content": "What is 503_CONGESTION?"},
    {"role": "assistant", "content": "..."}
  ]
}
```

Response:

```json
{
  "answer": "...",
  "evidence": [
    {
      "chunk_id": "...",
      "document_id": "...",
      "source_uri": "...",
      "title": "...",
      "excerpt": "...",
      "score": 0.91
    }
  ],
  "provenance": [],
  "limitations": []
}
```

### `POST /api/chat/stream`

Content type:

```text
application/x.scc-length-prefixed+json
```

Wire format:

```text
<UTF-8 byte length>\n<JSON payload>\n
```

The length is a byte count, not a JavaScript character count. This is important for Vietnamese and other Unicode content.

Frames:

```json
{"type":"meta","evidence":[],"provenance":[],"limitations":[]}
{"type":"delta","content":"partial answer"}
{"type":"done"}
```

## Knowledge data model

### Source document

Each source document keeps:

- Stable document ID.
- Source URI.
- Title and source type.
- SHA-256 content hash.
- Version placeholder.
- Access scope.
- Source commit.
- Manifest hash.
- Authority.
- Status.
- Corpus namespace.

### Chunk

Each chunk keeps:

- Stable chunk ID.
- Parent document ID.
- Parent/chunk relationship.
- Ordinal position.
- Text content.
- Content hash.
- Source and governance metadata.

### Entity

Entities are normalized candidates such as:

```text
error:503_CONGESTION
error:504_GATEWAY_TIMEOUT
carrier:VIETTEL
```

Entity extraction does not automatically mean that the entity is owner-approved operational truth.

### Relationship assertion

Relationships require:

- Subject ID.
- Predicate.
- Object ID.
- Source chunk ID.
- Evidence text.
- Verification status.

Unverified assertions are kept separate from verified semantic graph edges.

## Ingestion governance

The ingestion pipeline is deterministic and content-hash based:

```text
source
  -> normalize
  -> hash
  -> chunk
  -> extract candidate entities
  -> record evidence-backed assertions
  -> write local store
```

The `scc-operational-pilot` namespace is intentionally separate from `chatbot-development`. Ingestion into the pilot namespace requires an approved manifest. Neo4j population is a separate gated action and is not implied by local ingestion.

Evaluation artifacts such as `golden_questions.json` are excluded from operational retrieval. They remain available to the evaluator so retrieval quality can be measured without contaminating operational answers.

## GraphRAG safety model

The graph branch is bounded and evidence-oriented:

- Entity lookup is only attempted for explicit recognized IDs.
- Relationship lookup has a result limit.
- Subgraph lookup has a maximum hop count.
- Graph results are merged with lexical evidence rather than replacing source evidence.
- Graph failures become limitations instead of silently fabricating graph facts.
- Arbitrary Cypher is not exposed.

The following are deliberately not accepted as proof of a semantic relationship:

- Two entities appearing in the same chunk.
- Two columns occurring in the same SQL statement.
- Shared metric grouping.
- LLM speculation.
- Name similarity alone.

## Neo4j transport and connectivity

The repository supports two transport implementations:

### Query API

Preferred K1 transport when Bolt is unstable:

```text
HTTPS POST https://<aura-host>/db/<database>/query/v2
```

Queries use parameterized values and controlled schema operations.

### Python Driver/Bolt

Optional adapter for environments where `neo4j+s://` or `neo4j+ssc://` connectivity is stable. It is not required by the Query API path.

### Current connectivity status

The current execution environment has configured Aura variables and DNS resolution, but proxy/TLS access to Aura and direct Bolt `7687` access are blocked. Therefore:

```text
Aura live audit: BLOCKED
Aura graph inventory: not claimed
Hybrid GraphRAG E2E: not claimed as PASS
Neo4j writes: 0
```

The correct next step is a runner, workstation, bastion or private network path that can reach Aura. Switching drivers within the same blocked network does not fix the underlying issue.

## Deployment reference

The persistent local stack is defined in `docker-compose.chatbot.yml`:

```text
backend:
  build: backend/Dockerfile
  port: 127.0.0.1:8010
  healthcheck: /health
  restart: unless-stopped

frontend:
  build: frontend/Dockerfile
  port: 127.0.0.1:5173
  healthcheck: /
  restart: unless-stopped
```

LiteLLM remains a separate stack at port `4000`. The chatbot Compose file does not stop or replace the security agent at port `8000`.

This Compose setup is suitable for local/internal use. It is not yet a complete production deployment because it lacks:

- Pinned image digests.
- Production reverse proxy and TLS termination.
- Secret manager integration.
- Multi-user authorization.
- Centralized logs and metrics.
- Server-side conversation persistence.
- Backup and disaster recovery policy.

## Operational troubleshooting

### UI shows connection refused

```bash
docker compose -f docker-compose.chatbot.yml ps
curl -i http://127.0.0.1:5173/
docker compose -f docker-compose.chatbot.yml logs --tail=100 frontend
```

### Backend is not reachable

```bash
curl -i http://127.0.0.1:8010/health
docker compose -f docker-compose.chatbot.yml logs --tail=100 backend
```

Verify that port `8000` is still owned by the security agent and that the chatbot is configured for `8010`.

### Readiness is degraded

```bash
curl -i http://127.0.0.1:8010/health/ready
curl -i http://127.0.0.1:4000/health/liveliness
docker compose -f docker-compose.chatbot.yml logs --tail=100 backend
```

Typical causes are LiteLLM not running, wrong `LITELLM_BASE_URL`, missing `LITELLM_API_KEY` or a gateway startup/database delay.

### Chat returns an LLM error

Check `/health/ready`, LiteLLM logs and the configured model alias. Do not print or paste API keys into logs or issue reports.

### Aura is unavailable

Check DNS, proxy CONNECT permission, Aura allowlist and outbound access to `443`/`7687`. A local lexical answer can still work, but the response must retain a graph limitation rather than claim graph evidence.

## Security checklist before external exposure

- Add authentication and user identity.
- Add RBAC and document-level access checks.
- Restrict Knowledge MCP tools per user role.
- Add rate limiting and request size limits.
- Add structured audit logs without secrets.
- Add PII redaction where required.
- Add prompt-injection/content trust boundaries.
- Move secrets to a secret manager.
- Use TLS and a production reverse proxy.
- Restrict Neo4j credentials to read-only until a separately approved write workflow exists.
- Define retention/deletion policy for conversations and evidence.

## Verification commands

Backend:

```bash
cd backend
npm run typecheck
npm run test:mcp
```

Frontend:

```bash
cd frontend
npm run typecheck
npm run build
```

Knowledge tests:

```bash
cd ..
PYTHONPATH=mcp-servers python3 -m unittest discover \
  -s mcp-servers/knowledge/tests -v
```

Retrieval baseline:

```bash
PYTHONPATH=mcp-servers python3 -m knowledge.evaluate_retrieval \
  .data/knowledge.json docs/knowledge/golden_questions.json
```

Live LiteLLM:

```bash
cd backend
npm run verify:litellm
npm run verify:e2e
```

Read-only Aura audit:

```bash
cd ..
set -a
source .env
set +a
PYTHONPATH=mcp-servers python3 -m knowledge.scripts.neo4j_aura_audit
```

## Roadmap

### Phase 1 — Runtime stability

- Keep the health-checked Compose stack.
- Pin images/digests.
- Add structured logs and correlation IDs.
- Add production dependency diagnostics.

### Phase 2 — Aura connectivity

- Run the read-only audit from a network environment that can reach Aura.
- Confirm schema, indexes, collisions and graph inventory.
- Run bounded graph read E2E.
- Preserve the no-write gate until owner approval.

### Phase 3 — Retrieval quality

- Expand human-labeled golden questions.
- Measure Precision@K, Recall@K, MRR and nDCG.
- Compare lexical-only, graph-only and lexical+graph variants.
- Add parent expansion, reranking and citation validation.

### Phase 4 — Vector/hybrid retrieval

- Add PostgreSQL/pgvector.
- Version embedding models.
- Implement RRF or weighted hybrid fusion.
- Benchmark quality, latency and cost.

### Phase 5 — Operations and security

- Implement Metrics MCP only after SCC schema/metric contracts are verified.
- Add authentication/RBAC and document authorization.
- Add server-side conversation persistence.
- Add rate limiting, PII redaction, audit logs and secret management.
- Add production reverse proxy, TLS, monitoring and backup.

## Full documentation map

```text
docs/ARCHITECTURE.md
docs/IMPLEMENTATION_STATUS.md
docs/DECISIONS.md
docs/PROJECT_PLAN.md
docs/SCC_SCHEMA_DISCOVERY.md

docs/knowledge/GRAPHRAG_ARCHITECTURE.md
docs/knowledge/INGESTION_SPEC.md
docs/knowledge/RETRIEVAL_SPEC.md
docs/knowledge/RETRIEVAL_EVALUATION.md
docs/knowledge/MCP_INTEGRATION.md
docs/knowledge/NEO4J_SCHEMA_SPEC.md
docs/knowledge/NEO4J_RUNTIME_ADAPTER.md
docs/knowledge/AURA_AUDIT_PACKAGE.md
docs/knowledge/SCC_SOURCE_DISCOVERY.md
docs/knowledge/SCC_PHASE1_INGESTION_REPORT.json
docs/knowledge/SCC_PHASE2_VALIDATION_REPORT.md
docs/knowledge/PHASE_ROADMAP_STATUS.md
```

## Final status

```text
Prototype usable:             YES
Local lexical retrieval:      YES
Knowledge MCP:                YES
LiteLLM integration:          YES, when gateway is running
Streaming chat:               YES
Conversation UI:              YES, localStorage only
Bounded graph code:           YES
Aura live graph:              BLOCKED by current network/proxy
Semantic relationships:       not approved for population
pgvector/hybrid ranking:      DEFERRED
Metrics MCP:                  DEFERRED
Authentication/RBAC:          DEFERRED
Production deployment:        NOT COMPLETE
```
