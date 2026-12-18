import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";

export type McpResponse = { jsonrpc: "2.0"; id: number; result?: any; error?: { code: number; message: string } };

export class KnowledgeMcpClient {
  private process?: ChildProcessWithoutNullStreams;
  private nextId = 1;
  private pending = new Map<number, (response: McpResponse) => void>();
  private failures = new Map<number, (error: Error) => void>();

  constructor(private readonly command = process.env.KNOWLEDGE_MCP_COMMAND ?? "python3", private readonly args = ["-m", "knowledge.server"]) {}

  start(): void {
    if (this.process) return;
    const projectRoot = process.env.PROJECT_ROOT ?? process.cwd().replace(/\/backend$/, "");
    this.process = spawn(this.command, this.args, {
      cwd: projectRoot,
      env: { ...process.env, PYTHONPATH: process.env.PYTHONPATH ?? `${projectRoot}/mcp-servers` },
    });
    const lines = createInterface({ input: this.process.stdout });
    lines.on("line", (line) => {
      try {
        const response = JSON.parse(line) as McpResponse;
        const resolve = this.pending.get(response.id);
        if (resolve) { this.pending.delete(response.id); resolve(response); }
      } catch { /* malformed server output is ignored; request timeout handles it */ }
    });
    this.process.on("error", (error) => this.rejectPending(error));
    this.process.on("exit", (code, signal) => {
      if (this.process) this.rejectPending(new Error(`Knowledge MCP exited: ${signal ?? code ?? "unknown"}`));
      this.process = undefined;
    });
  }

  private rejectPending(error: Error): void {
    for (const reject of this.failures.values()) reject(error);
    this.failures.clear();
    this.pending.clear();
  }

  async request(method: string, params: Record<string, unknown> = {}): Promise<McpResponse> {
    this.start();
    const id = this.nextId++;
    const response = new Promise<McpResponse>((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error("MCP request timed out")); }, 10_000);
      this.pending.set(id, (value) => { clearTimeout(timer); resolve(value); });
      this.failures.set(id, (error) => { clearTimeout(timer); reject(error); });
    });
    this.process!.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    return response;
  }

  async initialize(): Promise<McpResponse> { return this.request("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "scc-backend", version: "0.1.0" } }); }
  async listTools(): Promise<McpResponse> { return this.request("tools/list"); }
  async callTool(name: string, args: Record<string, unknown>): Promise<McpResponse> {
    if (!["search_knowledge", "get_entity_details", "get_entity_relationships", "get_subgraph"].includes(name)) throw new Error("MCP tool is not allowlisted");
    return this.request("tools/call", { name, arguments: args });
  }
  close(): void { this.process?.kill(); this.process = undefined; this.rejectPending(new Error("Knowledge MCP client closed")); }
}
