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

Trong profile local mặc định, backend kết nối tới Neo4j 5 bằng Bolt qua Docker service `neo4j:7687`. Aura Query API vẫn được giữ cho profile Aura riêng.

## Sơ đồ luồng hoàn chỉnh

Các sơ đồ dưới đây mô tả luồng thực tế của phiên bản hiện tại. GitHub sẽ render các khối `mermaid`; phần ASCII ở trên là bản dự phòng khi nền tảng không hỗ trợ Mermaid.

### 1. Luồng khởi động và deployment

```mermaid
flowchart TD
    A[Người dùng chạy Docker Compose] --> B[Docker daemon]
    B --> C[Backend container :8010]
    B --> D[Frontend container :5173]
    B --> E[LiteLLM stack :4000<br/>repository ~/ai-gateway]
    C --> C1[Healthcheck GET /health]
    D --> D1[Healthcheck GET /]
    C1 --> F{Backend healthy?}
    F -- Chưa --> C2[Container restart theo restart policy]
    C2 --> C1
    F -- Có --> D2[Frontend được phép khởi động]
    D2 --> G[Browser mở http://127.0.0.1:5173]
    E --> H{LiteLLM /v1/models reachable?}
    H -- Chưa --> I[/health/ready = 503 degraded/]
    H -- Có --> J[/health/ready = 200 ready/]
    K[Security agent :8000] -. Giữ nguyên, không bị chatbot chiếm port .-> B
```

### 2. Luồng chat streaming end-to-end

```mermaid
sequenceDiagram
    autonumber
    actor User as Người dùng
    participant UI as React/Vite :5173
    participant API as Express Backend :8010
    participant Agent as RetrievalFirstOrchestrator
    participant MCP as Knowledge MCP stdio
    participant LLM as LiteLLM :4000

    User->>UI: Nhập câu hỏi và bấm gửi
    UI->>API: POST /api/chat/stream {message, history}
    API->>API: Validate message/history
    API->>Agent: stream(message, history)
    Agent->>MCP: tools/call search_knowledge
    MCP-->>Agent: evidence + provenance + limitations
    Agent->>Agent: Nhận diện error/carrier ID rõ ràng
    opt Có entity phù hợp
        Agent->>MCP: get_entity_details
        Agent->>MCP: get_entity_relationships
        Agent->>MCP: get_subgraph
        MCP-->>Agent: bounded graph evidence
    end
    Agent-->>API: meta frame
    API-->>UI: length-prefixed {type: meta}
    Agent->>LLM: chat.completions(stream=true, grounded context)
    loop Mỗi content delta
        LLM-->>API: delta text
        API-->>UI: length-prefixed {type: delta}
        UI->>UI: Cập nhật answer tức thời
    end
    API-->>UI: length-prefixed {type: done}
    UI->>UI: Lưu assistant message vào conversation local
```

### 3. Luồng retrieval-first và grounding

```mermaid
flowchart LR
    Q[Câu hỏi hiện tại] --> V[Validate request]
    V --> S[search_knowledge]
    S --> L[Lexical retrieval<br/>local Knowledge Store]
    L --> E1[Evidence chunks]
    Q --> X[Nhận diện explicit entity IDs]
    X -->|error/carrier rõ ràng| G1[get_entity_details]
    G1 --> G2[get_entity_relationships]
    G2 --> G3[get_subgraph bounded]
    G3 --> E2[Graph evidence]
    X -->|Không có entity| E3[Không gọi graph branch]
    E1 --> F[Fusion evidence + provenance]
    E2 --> F
    E3 --> F
    F --> C[Grounded context]
    C --> M[LiteLLM model]
    M --> A[Answer]
    F --> R[Evidence/provenance/limitations]
    A --> O[Chat response]
    R --> O
```

### 4. Luồng Knowledge MCP và Neo4j

```mermaid
flowchart TD
    B[Backend KnowledgeMcpClient] -->|spawn + stdio JSON-RPC| K[Knowledge MCP server]
    K --> T{Tool được allowlist?}
    T -- Không --> E[Trả MCP error]
    T -- Có --> Q{Tool được gọi}
    Q -->|search_knowledge| LS[JsonKnowledgeStore]
    LS --> LR[Lexical search]
    LR --> EV[Evidence envelope]
    Q -->|Graph tools| C[Neo4j adapter]
    C --> QA[Query API HTTPS]
    C --> BO[Python Driver/Bolt]
    QA --> N{Aura network khả dụng?}
    BO --> N
    N -- Có --> GE[Graph result bounded]
    N -- Không --> GL[Graph limitation:<br/>graph_lookup_unavailable]
    EV --> R[Backend fusion]
    GE --> R
    GL --> R
```

> Trong environment hiện tại, nhánh Aura đang `BLOCKED` ở network/proxy. Vì vậy local lexical retrieval vẫn hoạt động, còn graph result chỉ được đưa vào khi transport thực sự kết nối thành công.

### 5. Luồng format streaming length-prefixed

```mermaid
flowchart LR
    A[LLM content delta] --> B[Backend JSON.stringify]
    B --> C[Đếm byte UTF-8]
    C --> D[<byte-length>\\n<JSON>\\n]
    D --> E[HTTP chunked response]
    E --> F[Frontend Uint8Array buffer]
    F --> G[Đọc prefix theo byte]
    G --> H[Chờ đủ payload bytes]
    H --> I[Decode UTF-8 + JSON.parse]
    I --> J[Cập nhật answer]
```

Format frame:

```text
3353\n{"type":"meta","evidence":[],"provenance":[],"limitations":[]}\n
...\n{"type":"delta","content":"..."}\n
...\n{"type":"done"}\n```

### 6. Luồng ingestion và governance

```mermaid
flowchart TD
    A[Source files] --> B[Manifest kiểm tra]
    B --> C{Đã approve?}
    C -- Chưa --> X[Block ingestion/publish]
    C -- Có --> D[Normalize + SHA-256 hash]
    D --> E[Deterministic chunking]
    E --> F[Rule-based entity extraction]
    F --> G[Evidence-backed assertions]
    G --> H[Local pilot store]
    H --> I{Đánh giá relationship}
    I -- Chưa có direct evidence --> J[Giữ assertion/unverified]
    I -- Có direct evidence + owner approval --> K[Collision preflight]
    K --> L{Aura/network OK?}
    L -- Không --> M[Không ghi Neo4j, trạng thái BLOCKED]
    L -- Có --> N[Controlled graph population]
    O[golden_questions.json] --> P[Evaluator riêng]
    P -. Không đi vào operational retrieval .-> H
```

### 7. Luồng health, readiness và xử lý lỗi

```mermaid
flowchart TD
    A[GET /health] --> B{Backend process sống?}
    B -- Không --> C[Connection refused / container restart]
    B -- Có --> D[HTTP 200 status: ok]
    E[GET /health/ready] --> F[Kiểm tra LITELLM_API_KEY]
    F -- Thiếu --> G[HTTP 503 llm not configured]
    F -- Có --> H[GET LiteLLM /v1/models, timeout bounded]
    H -- Timeout/error --> I[HTTP 503 degraded]
    H -- HTTP error --> I
    H -- HTTP 200 --> J[HTTP 200 ready]
    K[POST /api/chat] --> L{Knowledge MCP OK?}
    L -- Không --> M[HTTP 503 knowledge_unavailable]
    L -- Có --> N{LLM call OK?}
    N -- Không --> O[HTTP 502 llm_unavailable]
    N -- Có --> P[HTTP 200 grounded response]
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

Compose local mặc định dùng:

```text
NEO4J_TRANSPORT=bolt
KNOWLEDGE_NEO4J_URI=neo4j://127.0.0.1:7687
NEO4J_LOCAL_PASSWORD=<local-password>
```

Đặt password local trong shell trước khi build/start:

```bash
export NEO4J_LOCAL_PASSWORD='your-local-password'
export LITELLM_API_KEY='<gateway-key>'
docker compose -f docker-compose.chatbot.yml up -d --build
```

`NEO4J_LOCAL_PASSWORD` là bắt buộc; Compose không dùng password mặc định yếu. Có thể lưu hai biến trong một file local nằm ngoài Git rồi dùng `--env-file`:

```bash
docker compose --env-file ~/.config/scc-chatbot/local.env \
  -f docker-compose.chatbot.yml up -d --build
```

File local cần có:

```env
NEO4J_LOCAL_PASSWORD=<local-password>
LITELLM_API_KEY=<gateway-key>
```

Neo4j Browser chạy tại `http://127.0.0.1:7474`; Bolt được bind tại `127.0.0.1:7687`. Local backend dùng host networking để truy cập LiteLLM đang bind tại `127.0.0.1:4000` và Neo4j tại `127.0.0.1:7687`; frontend container proxy tới backend qua `host.docker.internal:8010`. Port `8000` vẫn không bị sử dụng.

Các profile graph:

| Profile | `NEO4J_TRANSPORT` | URI | Mục đích |
|---|---|---|---|
| Local | `bolt` | `neo4j://127.0.0.1:7687` | Development/integration test |
| Aura | `query_api` | `https://<aura-host>/db/<database>/query/v2` | Live Aura khi network khả dụng |
| Lexical fallback | `none` | Không có graph | Chạy local retrieval không cần Neo4j |

Để tắt graph branch:

```bash
NEO4J_TRANSPORT=none docker compose -f docker-compose.chatbot.yml up -d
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

LiteLLM live:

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

## Các giới hạn hiện tại

- Chưa có authentication/RBAC hoặc access control theo document.
- Chưa có Metrics MCP hoàn chỉnh.
- Chưa có conversation persistence cho production.
- Knowledge Base mới ở mức pilot/vertical slice, chưa phải SCC operational corpus đầy đủ.
- Aura live access phụ thuộc network egress/proxy.
- Semantic graph edge chưa được populate nếu chưa có source assertion được review.
- LiteLLM gateway phải chạy riêng tại port `4000`.

---

## Báo cáo kỹ thuật

### Tóm tắt điều hành

SCC Anomaly Chatbot là trợ lý theo mô hình retrieval-first, không phải agent tự trị tổng quát. Backend truy xuất tri thức đã được phê duyệt trước khi gọi model và trả về câu trả lời cùng evidence, provenance đã dùng để xây dựng câu trả lời.

Bản triển khai hiện tại phục vụ phát triển nội bộ có kiểm soát và xác minh kiến trúc. Hệ thống đã thể hiện đầy đủ luồng local từ request trên browser, retrieval, thực thi MCP tool, LLM response có grounding đến render streaming trên UI. Hệ thống chưa có identity, authorization, metrics access, persistence và các bảo đảm network cần thiết cho trợ lý vận hành production.

### Ma trận phạm vi

| Khả năng | Trạng thái | Ghi chú |
|---|---|---|
| Browser chat UI | Đã có | React/Vite, lịch sử conversation, theme, notes |
| Multi-turn conversation | Có ở local | History được lưu trong `localStorage` của browser |
| Streaming response | Đã có | Frame JSON UTF-8 có prefix độ dài |
| Markdown response rendering | Đã có | Hỗ trợ bảng GFM và code block |
| Knowledge MCP | Đã có | Child process JSON-RPC qua stdio |
| Local lexical retrieval | Đã có | JSON knowledge store, kết quả bị giới hạn |
| Evidence/provenance | Đã có | Được trả về từ retrieval và chat response |
| Bounded graph retrieval | Đã triển khai, phụ thuộc environment | Cần kết nối Aura |
| Neo4j Aura live access | Bị block trong environment hiện tại | Gặp vấn đề proxy/TLS và outbound Bolt |
| Semantic graph population | Bị block bởi governance | Chưa có relationship assertion được phê duyệt |
| Metrics MCP | Chưa triển khai | Hợp đồng metric SCC vẫn cần phê duyệt |
| pgvector retrieval | Tạm hoãn | Cần hoàn thiện lexical baseline trước |
| Authentication/RBAC | Chưa triển khai | Không expose public |
| Production persistence | Chưa triển khai | Chưa có database conversation phía server |

### Đối tượng sử dụng

- Developer SCC điều tra hành vi kỹ thuật và specification nguồn.
- Kỹ sư data/platform xác minh các giả định của pipeline phát hiện anomaly.
- Nhóm knowledge engineering đánh giá ingestion, retrieval và provenance.
- Người review kiến trúc đánh giá ranh giới GraphRAG và MCP.
- Operator dùng trợ lý như công cụ nghiên cứu read-only sau khi corpus và access control được phê duyệt.

### Nguyên tắc thiết kế cốt lõi

1. **Mặc định read-only:** chat không thay đổi dữ liệu SCC hoặc graph.
2. **Evidence trước generation:** retrieval được thực hiện trước khi gọi LLM.
3. **Tool có kiểm soát:** chỉ expose các MCP tool cố định và đã validate.
4. **Provenance là một phần response:** evidence phải giữ source identity và status.
5. **Không suy diễn graph truth:** co-occurrence không được chuyển thành relationship.
6. **Nêu rõ limitation:** dependency không khả dụng và evidence chưa đủ phải được hiển thị.
7. **Tách environment:** operational knowledge pilot dùng namespace riêng.
8. **Không lưu secret trong source control:** `.env`, `.data` và credential chỉ tồn tại local.

## Kiến trúc runtime chi tiết

### Lớp Browser/UI

Browser load ứng dụng Vite từ port `5173`. UI gửi request tới path tương đối `/api`, Vite proxy chuyển tiếp tới backend port `8010`. Cách này tránh expose LiteLLM key cho browser.

UI duy trì cấu trúc conversation local:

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

Browser chỉ gửi conversation history có giới hạn tới backend. Backend giới hạn history đưa vào prompt LLM ở các message gần nhất.

### Lớp Backend/API

Express backend là policy boundary. Backend chịu trách nhiệm:

- Validate request.
- Xử lý conversation context.
- Vòng đời process Knowledge MCP.
- Enforcement MCP tool allowlist.
- Retrieval-first orchestration.
- Tập hợp evidence và provenance.
- Cấu hình LLM client.
- Đóng frame cho streaming protocol.
- Báo cáo health và readiness.

LLM không bao giờ nhận database credential, Cypher/SQL không giới hạn hoặc quyền truy cập trực tiếp tới LiteLLM từ browser.

### Lớp Knowledge/MCP

Knowledge MCP là Python process được backend khởi động qua stdio. Transport là JSON-RPC tối giản với tool catalog được allowlist. Các tool hiện tại:

```text
search_knowledge(query, limit)
get_entity_details(entity_id)
get_entity_relationships(entity_id, limit)
get_subgraph(entity_id, max_hops, limit)
```

MCP server có thể dùng JSON store local cho lexical retrieval. Graph tool dùng Neo4j Query API adapter đã cấu hình khi có kết nối graph.

### Lớp Model

Backend dùng LiteLLM API tương thích OpenAI. LiteLLM che giấu khác biệt giữa các provider và expose model alias như `scc-assistant`. Backend hỗ trợ cả completion thông thường và completion streaming.

### Lớp Graph

Neo4j là graph store mục tiêu cho entity và relationship có evidence. Neo4j không bắt buộc để chạy local lexical chat, nhưng graph evidence không khả dụng khi kết nối Aura bị block.

## Vòng đời request

### Request đồng bộ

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

### Request streaming

```text
POST /api/chat/stream
  -> perform retrieval and emit meta frame
  -> call LiteLLM with stream=true
  -> emit one delta frame per content fragment
  -> emit done frame
```

### Xử lý lỗi

| Điều kiện | Response điển hình |
|---|---|
| Message rỗng | HTTP `400` |
| Thiếu cấu hình LLM | HTTP `503`, `llm_not_configured` |
| Knowledge MCP timeout/lỗi | HTTP `503`, `knowledge_unavailable` |
| LLM/provider lỗi | HTTP `502`, `llm_unavailable` |
| LiteLLM không khả dụng khi readiness probe | HTTP `503`, `degraded` |

## Tham chiếu API

### `GET /health`

Chỉ kiểm tra process còn sống:

```json
{
  "status": "ok",
  "service": "backend"
}
```

### `GET /health/ready`

Readiness probe LiteLLM `/v1/models` với timeout có giới hạn. Response thành công có dạng:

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

`/health` trả `200` không có nghĩa chat đã sẵn sàng. Dùng `/health/ready` để kiểm tra dependency readiness.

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

Kiểu nội dung:

```text
application/x.scc-length-prefixed+json
```

Định dạng truyền:

```text
<UTF-8 byte length>\n<JSON payload>\n
```

Độ dài là số byte, không phải số ký tự JavaScript. Điều này quan trọng với tiếng Việt và nội dung Unicode khác.

Các frame:

```json
{"type":"meta","evidence":[],"provenance":[],"limitations":[]}
{"type":"delta","content":"partial answer"}
{"type":"done"}
```

## Mô hình dữ liệu Knowledge

### Source document

Mỗi source document lưu:

- Document ID ổn định.
- Source URI.
- Tiêu đề và loại source.
- Content hash SHA-256.
- Version placeholder.
- Access scope.
- Source commit.
- Manifest hash.
- Authority.
- Status.
- Corpus namespace.

### Chunk

Mỗi chunk lưu:

- Chunk ID ổn định.
- ID document cha.
- Quan hệ parent/chunk.
- Vị trí ordinal.
- Nội dung text.
- Content hash.
- Metadata source và governance.

### Entity

Entity là các candidate đã normalize, ví dụ:

```text
error:503_CONGESTION
error:504_GATEWAY_TIMEOUT
carrier:VIETTEL
```

Entity được extract không đồng nghĩa entity đó là operational truth đã được owner phê duyệt.

### Relationship assertion

Relationship cần có:

- Subject ID.
- Predicate.
- Object ID.
- Source chunk ID.
- Evidence text.
- Verification status.

Assertion chưa verify được giữ tách biệt với semantic graph edge đã verify.

## Governance của ingestion

Ingestion pipeline có tính deterministic và dựa trên content hash:

```text
source
  -> normalize
  -> hash
  -> chunk
  -> extract candidate entities
  -> record evidence-backed assertions
  -> write local store
```

Namespace `scc-operational-pilot` được tách riêng có chủ đích khỏi `chatbot-development`. Ingestion vào pilot namespace cần manifest đã phê duyệt. Populate Neo4j là một bước gate riêng, không tự động phát sinh từ local ingestion.

Artifact evaluation như `golden_questions.json` bị loại khỏi operational retrieval. Chúng vẫn dành cho evaluator để đo chất lượng retrieval mà không làm nhiễm câu trả lời operational.

## Mô hình an toàn GraphRAG

Graph branch bị giới hạn và hướng theo evidence:

- Chỉ lookup entity khi có ID rõ ràng đã được nhận diện.
- Relationship lookup có giới hạn kết quả.
- Subgraph lookup có giới hạn số hop tối đa.
- Graph result được merge với lexical evidence thay vì thay thế source evidence.
- Graph failure được ghi thành limitation thay vì âm thầm bịa graph fact.
- Không expose Cypher tùy ý.

Các trường hợp sau cố ý không được chấp nhận là bằng chứng của semantic relationship:

- Hai entity cùng xuất hiện trong một chunk.
- Hai column cùng xuất hiện trong một SQL statement.
- Cùng thuộc một nhóm metric.
- Suy đoán của LLM.
- Chỉ dựa trên similarity của tên.

## Transport và kết nối Neo4j

Repository hỗ trợ hai transport implementation:

### Query API

Transport K1 được ưu tiên khi Bolt không ổn định:

```text
HTTPS POST https://<aura-host>/db/<database>/query/v2
```

Query dùng parameterized values và các schema operation có kiểm soát.

### Python Driver/Bolt

Adapter tùy chọn cho environment có kết nối `neo4j+s://` hoặc `neo4j+ssc://` ổn định. Query API path không bắt buộc adapter này.

### Trạng thái kết nối hiện tại

Environment hiện tại đã có Aura variables và DNS resolution, nhưng proxy/TLS tới Aura và truy cập trực tiếp Bolt `7687` đều bị block. Vì vậy:

```text
Aura live audit: BLOCKED
Aura graph inventory: chưa claim
Hybrid GraphRAG E2E: chưa claim PASS
Neo4j writes: 0
```

Bước tiếp theo đúng là dùng runner, workstation, bastion hoặc private network path có thể truy cập Aura. Đổi driver trong cùng network bị block không giải quyết được nguyên nhân gốc.

## Tham chiếu deployment

Stack local chạy nền được định nghĩa trong `docker-compose.chatbot.yml`:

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

LiteLLM vẫn là stack riêng tại port `4000`. Chatbot Compose không dừng hoặc thay thế security agent tại port `8000`.

Compose setup này phù hợp cho local/internal use. Đây chưa phải deployment production hoàn chỉnh vì còn thiếu:

- Pin image digest.
- Production reverse proxy và TLS termination.
- Tích hợp secret manager.
- Authorization cho nhiều user.
- Log và metric tập trung.
- Conversation persistence phía server.
- Chính sách backup và disaster recovery.

## Xử lý sự cố vận hành

### UI báo connection refused

```bash
docker compose -f docker-compose.chatbot.yml ps
curl -i http://127.0.0.1:5173/
docker compose -f docker-compose.chatbot.yml logs --tail=100 frontend
```

### Không truy cập được backend

```bash
curl -i http://127.0.0.1:8010/health
docker compose -f docker-compose.chatbot.yml logs --tail=100 backend
```

Xác minh port `8000` vẫn thuộc security agent và chatbot được cấu hình ở `8010`.

### Readiness ở trạng thái degraded

```bash
curl -i http://127.0.0.1:8010/health/ready
curl -i http://127.0.0.1:4000/health/liveliness
docker compose -f docker-compose.chatbot.yml logs --tail=100 backend
```

Nguyên nhân thường gặp: LiteLLM chưa chạy, `LITELLM_BASE_URL` sai, thiếu `LITELLM_API_KEY` hoặc gateway/database đang khởi động chậm.

### Chat trả về lỗi LLM

Kiểm tra `/health/ready`, log LiteLLM và model alias đã cấu hình. Không in hoặc dán API key vào log hay issue report.

### Aura không khả dụng

Kiểm tra DNS, quyền proxy CONNECT, Aura allowlist và outbound access tới `443`/`7687`. Local lexical answer vẫn có thể hoạt động, nhưng response phải giữ graph limitation thay vì claim graph evidence.

## Checklist bảo mật trước khi expose ra ngoài

- Thêm authentication và user identity.
- Thêm RBAC và kiểm tra quyền theo document.
- Giới hạn Knowledge MCP tool theo role.
- Thêm rate limiting và giới hạn request size.
- Thêm structured audit log không chứa secret.
- Thêm PII redaction khi cần.
- Thêm ranh giới tin cậy cho prompt injection/content.
- Chuyển secret vào secret manager.
- Dùng TLS và production reverse proxy.
- Giới hạn Neo4j credential ở read-only cho tới khi có write workflow được phê duyệt riêng.
- Định nghĩa chính sách retention/deletion cho conversation và evidence.

## Lệnh kiểm tra và xác minh

Kiểm tra backend:

```bash
cd backend
npm run typecheck
npm run test:mcp
```

Kiểm tra frontend:

```bash
cd frontend
npm run typecheck
npm run build
```

Kiểm tra Knowledge:

```bash
cd ..
PYTHONPATH=mcp-servers python3 -m unittest discover \
  -s mcp-servers/knowledge/tests -v
```

Đánh giá retrieval baseline:

```bash
PYTHONPATH=mcp-servers python3 -m knowledge.evaluate_retrieval \
  .data/knowledge.json docs/knowledge/golden_questions.json
```

Xác minh LiteLLM live:

```bash
cd backend
npm run verify:litellm
npm run verify:e2e
```

Audit Aura read-only:

```bash
cd ..
set -a
source .env
set +a
PYTHONPATH=mcp-servers python3 -m knowledge.scripts.neo4j_aura_audit
```

## Roadmap

### Phase 1 — Ổn định runtime

- Duy trì Compose stack có healthcheck.
- Pin image/digest.
- Thêm structured log và correlation ID.
- Thêm dependency diagnostics cho production.

### Phase 2 — Kết nối Aura

- Chạy audit read-only từ network environment có thể truy cập Aura.
- Xác nhận schema, index, collision và graph inventory.
- Chạy bounded graph read E2E.
- Giữ write gate đóng cho tới khi owner phê duyệt.

### Phase 3 — Chất lượng retrieval

- Mở rộng golden question có nhãn đánh giá của con người.
- Đo Precision@K, Recall@K, MRR và nDCG.
- So sánh các variant lexical-only, graph-only và lexical+graph.
- Thêm parent expansion, reranking và citation validation.

### Phase 4 — Vector/hybrid retrieval

- Thêm PostgreSQL/pgvector.
- Quản lý version của embedding model.
- Triển khai RRF hoặc weighted hybrid fusion.
- Benchmark chất lượng, latency và cost.

### Phase 5 — Vận hành và bảo mật

- Chỉ triển khai Metrics MCP sau khi xác minh SCC schema/metric contract.
- Thêm authentication/RBAC và document authorization.
- Thêm conversation persistence phía server.
- Thêm rate limiting, PII redaction, audit log và secret management.
- Thêm production reverse proxy, TLS, monitoring và backup.

## Bản đồ tài liệu đầy đủ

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

## Trạng thái cuối cùng

```text
Prototype usable:             CÓ
Local lexical retrieval:      CÓ
Knowledge MCP:                CÓ
LiteLLM integration:          CÓ, khi gateway đang chạy
Streaming chat:               CÓ
Conversation UI:              CÓ, chỉ dùng localStorage
Bounded graph code:           CÓ
Aura live graph:              BLOCKED bởi network/proxy hiện tại
Semantic relationships:       chưa được phê duyệt để populate
pgvector/hybrid ranking:      TẠM HOÃN
Metrics MCP:                  TẠM HOÃN
Authentication/RBAC:          TẠM HOÃN
Production deployment:        CHƯA HOÀN TẤT
```
