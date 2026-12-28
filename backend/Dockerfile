FROM node:22-bookworm-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 python3-venv \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /workspace/backend
COPY backend/package*.json ./
RUN npm install
COPY backend/ ./
COPY mcp-servers/ /workspace/mcp-servers/
RUN python3 -m venv /opt/knowledge-venv \
    && /opt/knowledge-venv/bin/pip install --no-cache-dir 'neo4j>=5.28,<6'

ENV NODE_ENV=production
ENV BACKEND_PORT=8010
ENV PROJECT_ROOT=/workspace
ENV PYTHONPATH=/workspace/mcp-servers
ENV PATH=/opt/knowledge-venv/bin:$PATH
EXPOSE 8010
CMD ["npm", "run", "start"]
