FROM node:22-bookworm-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 python3-pip \
    && pip3 install --no-cache-dir --break-system-packages "neo4j>=5.28,<6" \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /workspace/backend
COPY backend/package*.json ./
RUN npm install
COPY backend/ ./
COPY mcp-servers/ /workspace/mcp-servers/
COPY docs/ /workspace/docs/

ENV NODE_ENV=production
ENV BACKEND_PORT=8010
ENV PROJECT_ROOT=/workspace
ENV PYTHONPATH=/workspace/mcp-servers
ENV KNOWLEDGE_LOCAL_STORE=/workspace/.data/knowledge.json
EXPOSE 8010
CMD ["sh", "-c", "python3 -m knowledge.populate_scc_graph || true; exec npm run start"]
