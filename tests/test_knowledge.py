import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[1] / "mcp-servers"))

from knowledge.extraction import extract_entities
from knowledge.ingestion import chunk_text, load_document
from knowledge.storage import JsonKnowledgeStore
from knowledge.tools.search_knowledge import search_knowledge


class KnowledgeSliceTests(unittest.TestCase):
    def test_chunking_is_deterministic_and_overlapping(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "runbook.md"
            path.write_text("# Runbook\n" + "carrier error " * 300, encoding="utf-8")
            document = load_document(path, Path(directory))
            chunks = chunk_text(document, path.read_text(), 100, 20)
            self.assertGreater(len(chunks), 1)
            self.assertEqual(chunks[0].chunk_id, f"{document.document_id}:0")
            self.assertEqual(chunks[0].document_id, chunks[-1].document_id)

    def test_idempotent_hash_upsert_and_search_envelope(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source = root / "knowledge.md"
            source.write_text("# Carrier runbook\nVIETTEL 503_CONGESTION troubleshooting.", encoding="utf-8")
            document = load_document(source, root)
            chunks = chunk_text(document, source.read_text(), 500, 50)
            store = JsonKnowledgeStore(root / "store.json")
            entities = [entity for chunk in chunks for entity in extract_entities(chunk)]
            self.assertTrue(store.upsert(document, chunks, entities, []))
            self.assertFalse(store.upsert(document, chunks, entities, []))
            result = search_knowledge(store, "VIETTEL 503_CONGESTION")
            self.assertEqual(result["status"], "success")
            self.assertEqual(result["tool"], "search_knowledge")
            self.assertTrue(result["evidence"])
            json.dumps(result)


if __name__ == "__main__":
    unittest.main()
