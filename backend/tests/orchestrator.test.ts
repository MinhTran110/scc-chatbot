import assert from "node:assert/strict";
import { test } from "node:test";
import { createRetrievalFirstOrchestrator } from "../src/agent/orchestrator.js";

const evidence = {
  chunk_id: "chunk-1",
  document_id: "doc-1",
  title: "Runbook",
  excerpt: "Restart the gateway after confirming the documented condition.",
  source_uri: "runbooks/gateway.md",
};

test("retrieval-first orchestrator passes evidence to the LLM and returns provenance", async () => {
  const requests: string[] = [];

  const mcp = {
    async callTool(name: string, args: Record<string, unknown>) {
      assert.equal(name, "search_knowledge");
      assert.equal(args.limit, 8);
      return {
        jsonrpc: "2.0" as const,
        id: 1,
        result: { structuredContent: {
          tool: "search_knowledge",
          status: "success",
          evidence: [evidence],
          provenance: [{ document_id: "doc-1", source_uri: "runbooks/gateway.md" }],
          limitations: ["lexical retrieval"],
        } },
      };
    },
  } as any;

  try {
    const result = await createRetrievalFirstOrchestrator(mcp, async (message, context) => {
      requests.push(`${message}\n${context}`);
      return "Grounded answer";
    }).answer("How do I handle the gateway condition?");
    assert.equal(result.answer, "Grounded answer");
    assert.deepEqual(result.evidence, [evidence]);
    assert.deepEqual(result.provenance, [{ document_id: "doc-1", source_uri: "runbooks/gateway.md" }]);
    assert.deepEqual(result.limitations, ["lexical retrieval"]);
    assert.match(requests[0], /Runbook/);
    assert.match(requests[0], /gateway\.md/);
  } finally { /* no external provider call */ }
});

test("retrieval-first orchestrator rejects invalid MCP envelopes", async () => {
  const mcp = {
    async callTool() {
      return { jsonrpc: "2.0" as const, id: 1, result: { structuredContent: { status: "error" } } };
    },
  } as any;
  await assert.rejects(
    () => createRetrievalFirstOrchestrator(mcp).answer("question"),
    /KNOWLEDGE_MCP_INVALID_RESULT/,
  );
});
