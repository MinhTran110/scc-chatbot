export interface AnomalyAgent {
  answer(message: string): Promise<string>;
}

export function createAgent(): AnomalyAgent {
  return {
    async answer(message) {
      // TODO: orchestrate LLM reasoning and calls to the MCP clients.
      return `Đã nhận yêu cầu: ${message}`;
    },
  };
}
