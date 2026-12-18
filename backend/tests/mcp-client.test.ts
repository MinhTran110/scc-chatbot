import assert from "node:assert/strict";
import { test } from "node:test";
import { KnowledgeMcpClient } from "../src/mcp/client.js";

test("KnowledgeMcpClient completes stdio MCP handshake and lists allowlisted tools", async () => {
  const client = new KnowledgeMcpClient("python3", ["-m", "knowledge.server"]);
  try {
    const initialized = await client.initialize();
    assert.equal(initialized.result.serverInfo.name, "scc-knowledge");
    const listed = await client.listTools();
    const names = listed.result.tools.map((tool: { name: string }) => tool.name);
    assert.deepEqual(names, ["search_knowledge", "get_entity_details", "get_entity_relationships", "get_subgraph"]);
  } finally {
    client.close();
  }
});

test("KnowledgeMcpClient rejects non-allowlisted tools", async () => {
  const client = new KnowledgeMcpClient();
  await assert.rejects(() => client.callTool("run_cypher", {}), /not allowlisted/);
  client.close();
});
