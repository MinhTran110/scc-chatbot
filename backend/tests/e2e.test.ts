import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApp } from "../src/app.js";
import { createAgent } from "../src/agent/agent.js";
import { KnowledgeMcpClient } from "../src/mcp/client.js";

test("E2E HTTP chat retrieves knowledge evidence through the real MCP server", async () => {
  const directory = await mkdtemp(join(tmpdir(), "scc-e2e-"));
  const storePath = join(directory, "knowledge.json");
  await writeFile(storePath, JSON.stringify({
    documents: { "doc-e2e": { document_id: "doc-e2e", source_uri: "runbooks/gateway.md", title: "Gateway Runbook", source_type: "md", content_hash: "hash", metadata: {} } },
    chunks: { "doc-e2e:0": { chunk_id: "doc-e2e:0", document_id: "doc-e2e", parent_id: "doc-e2e", ordinal: 0, text: "Gateway 503 congestion requires checking the carrier route.", content_hash: "chunk-hash", metadata: {} } },
    entities: {},
    relationships: {},
  }));

  const previousStore = process.env.KNOWLEDGE_LOCAL_STORE;
  process.env.KNOWLEDGE_LOCAL_STORE = storePath;
  const mcp = new KnowledgeMcpClient("python3", ["-m", "knowledge.server"]);
  const agent = createAgent(mcp, async (_message, context) => `deterministic grounded answer\n${context}`);
  const server = createServer(createApp(agent));

  try {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const response = await fetch(`http://127.0.0.1:${address.port}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "What should I check for gateway congestion?" }),
    });
    const body = await response.json() as { answer: string; evidence: Array<{ chunk_id: string }>; provenance: Array<{ source_uri: string }> };
    assert.equal(response.status, 200);
    assert.match(body.answer, /deterministic grounded answer/);
    assert.equal(body.evidence[0]?.chunk_id, "doc-e2e:0");
    assert.equal(body.provenance[0]?.source_uri, "runbooks/gateway.md");
  } finally {
    mcp.close();
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    if (previousStore === undefined) delete process.env.KNOWLEDGE_LOCAL_STORE;
    else process.env.KNOWLEDGE_LOCAL_STORE = previousStore;
  }
});
