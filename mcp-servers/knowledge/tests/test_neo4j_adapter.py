import os
import sys
import unittest
from pathlib import Path
from unittest.mock import Mock

sys.path.insert(0, str(Path(__file__).parents[2]))

from knowledge.neo4j_adapter import Neo4jConfig, Neo4jAdapter
from knowledge.neo4j_schema import SCHEMA_STATEMENTS, validate_label, validate_relationship_type


class Neo4jAdapterUnitTests(unittest.TestCase):
    def test_config_requires_secret_values_without_printing_them(self):
        old = {key: os.environ.pop(key, None) for key in ("KNOWLEDGE_NEO4J_URI", "NEO4J_URI", "KNOWLEDGE_NEO4J_USERNAME", "NEO4J_USERNAME", "KNOWLEDGE_NEO4J_PASSWORD", "NEO4J_PASSWORD")}
        try:
            with self.assertRaises(ValueError):
                Neo4jConfig.from_env()
        finally:
            for key, value in old.items():
                if value is not None:
                    os.environ[key] = value

    def test_schema_allowlists(self):
        self.assertEqual(validate_label("KnowledgeEntity"), "KnowledgeEntity")
        self.assertEqual(validate_relationship_type("DEPENDS_ON"), "DEPENDS_ON")
        with self.assertRaises(ValueError):
            validate_label("UserSuppliedLabel")
        with self.assertRaises(ValueError):
            validate_relationship_type("RUNS_ARBITRARY_CYPHER")
        self.assertTrue(SCHEMA_STATEMENTS)

    def test_upsert_node_is_parameterized_and_validated(self):
        driver = Mock()
        driver.execute_query.return_value.records = [Mock(**{"__getitem__": lambda self, key: {"n": {"entity_id": "error:X"}}[key]})]
        adapter = Neo4jAdapter(Neo4jConfig("neo4j+s://example", "user", "secret"), driver=driver)
        result = adapter.upsert_node("KnowledgeEntity", "entity_id", "error:X", {"entity_type": "Error"})
        self.assertEqual(result["entity_id"], "error:X")
        query = driver.execute_query.call_args.args[0]
        self.assertIn("$identity_value", query)
        self.assertNotIn("error:X", query)


if __name__ == "__main__":
    unittest.main()
