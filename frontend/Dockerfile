FROM node:22-bookworm-slim

WORKDIR /workspace/frontend
COPY frontend/package*.json ./
RUN npm install
COPY frontend/ ./

ENV FRONTEND_PORT=5173
ENV BACKEND_URL=http://backend:8010
EXPOSE 5173
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]
