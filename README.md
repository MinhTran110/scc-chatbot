# SCC Anomaly Chatbot

Kiến trúc khởi đầu cho chatbot phân tích bất thường của SCC, gồm frontend, backend API/agent và các MCP server chuyên biệt.

## Cấu trúc

```text
frontend/                 # Giao diện người dùng
backend/                  # API và orchestration agent
  src/api/                # HTTP routes và request handlers
  src/agent/              # Luồng suy luận của chatbot
  src/mcp/                # MCP client adapters
  src/services/           # Business services
  src/config/             # Cấu hình ứng dụng
mcp-servers/              # Các MCP server độc lập
  knowledge/              # Tra cứu tri thức, tài liệu, runbook
  metrics/                # Truy vấn metrics và phát hiện bất thường
tests/                    # Test tích hợp và end-to-end
```

## Chạy nhanh

1. Sao chép `.env.example` thành `.env` và cập nhật các giá trị cần thiết.
2. Chạy toàn bộ stack:

   ```bash
   docker compose up --build
   ```

Backend mặc định lắng nghe tại `http://localhost:8000`. Frontend và các MCP server hiện là skeleton để tiếp tục phát triển.

## Phát triển backend

```bash
cd backend
npm install
npm run dev
```

## Phát triển MCP server

```bash
python mcp-servers/knowledge/server.py
python mcp-servers/metrics/server.py
```

Các thư mục `tools/` và `repositories/` được tách riêng để giữ tool protocol và logic truy cập dữ liệu độc lập.
