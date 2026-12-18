import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[2]))

from knowledge.server import handle_message
from knowledge.storage import JsonKnowledgeStore


class McpServerTests(unittest.TestCase):
    def test_initialize_and_tools_list(self):
        store = JsonKnowledgeStore(Path(tempfile.mkdtemp()) / "store.json")
        initialized = handle_message({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}}, store)
        self.assertEqual(initialized["result"]["serverInfo"]["name"], "scc-knowledge")
        listed = handle_message({"jsonrpc": "2.0", "id": 2, "method": "tools/list"}, store)
        self.assertEqual(listed["result"]["tools"][0]["name"], "search_knowledge")

    def test_tool_call_has_structured_result_and_rejects_unknown_tool(self):
        store = JsonKnowledgeStore(Path(tempfile.mkdtemp()) / "store.json")
        response = handle_message({"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "search_knowledge", "arguments": {"query": "error"}}}, store)
        self.assertIn("structuredContent", response["result"])
        bad = handle_message({"jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": {"name": "run_cypher", "arguments": {}}}, store)
        self.assertEqual(bad["error"]["code"], -32602)
        json.dumps(response)


if __name__ == "__main__":
    unittest.main()
