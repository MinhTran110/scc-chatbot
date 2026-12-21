FROM node:22-bookworm-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /workspace/backend
COPY backend/package*.json ./
RUN npm install
COPY backend/ ./
COPY mcp-servers/ /workspace/mcp-servers/

ENV NODE_ENV=production
ENV BACKEND_PORT=8010
ENV PROJECT_ROOT=/workspace
ENV PYTHONPATH=/workspace/mcp-servers
EXPOSE 8010
CMD ["npm", "run", "start"]
