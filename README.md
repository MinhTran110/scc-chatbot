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
