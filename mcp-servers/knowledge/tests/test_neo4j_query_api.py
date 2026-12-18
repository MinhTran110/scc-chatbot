import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).parents[2]))

from knowledge.neo4j_query_api import Neo4jQueryApiAdapter, QueryApiConfig


class QueryApiTests(unittest.TestCase):
    def test_config_derives_query_api_url_without_exposing_secret(self):
        values = {"NEO4J_URI": "neo4j+s://example.databases.neo4j.io", "NEO4J_USERNAME": "neo4j", "NEO4J_PASSWORD": "secret", "NEO4J_DATABASE": "neo4j"}
        with patch.dict(os.environ, values, clear=False):
            config = QueryApiConfig.from_env()
        self.assertEqual(config.url, "https://example.databases.neo4j.io/db/neo4j/query/v2")
        self.assertNotIn(config.password, config.url)

    def test_query_api_uses_parameterized_payload(self):
        adapter = Neo4jQueryApiAdapter(QueryApiConfig("https://example/query", "neo4j", "secret"))
        with patch.object(adapter, "_request", return_value=[[{"entity_id": "error:X"}]]) as request:
            result = adapter.upsert_node("KnowledgeEntity", "entity_id", "error:X", {"entity_type": "Error"})
        self.assertEqual(result["entity_id"], "error:X")
        statement, parameters = request.call_args.args
        self.assertIn("$identity_value", statement)
        self.assertNotIn("error:X", statement)
        self.assertEqual(parameters["identity_value"], "error:X")


if __name__ == "__main__":
    unittest.main()
