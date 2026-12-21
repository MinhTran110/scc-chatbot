import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[2]))

from knowledge.models import DocumentChunk, SourceDocument
from knowledge.retrieval import lexical_search


class GovernanceMetadataTests(unittest.TestCase):
    def test_provenance_contains_version_and_namespace_fields(self):
        document = SourceDocument("doc", "source.md", "Source", "md", "doc-hash", metadata={"authority": "high_for_declared_sql_behavior"}, source_commit="commit", manifest_sha256="manifest", authority="high_for_declared_sql_behavior", status="verified", corpus_namespace="scc-operational-pilot")
        chunk = DocumentChunk("doc:0", "doc", "doc", 0, "503_CONGESTION technical error", "chunk-hash", source_commit="commit", manifest_sha256="manifest", authority=document.authority, status=document.status, corpus_namespace=document.corpus_namespace)
        evidence = lexical_search("503_CONGESTION", [chunk], {"doc": document})[0]
        self.assertEqual(evidence.provenance["source_commit"], "commit")
        self.assertEqual(evidence.provenance["manifest_sha256"], "manifest")
        self.assertEqual(evidence.provenance["corpus_namespace"], "scc-operational-pilot")

    def test_authoritative_document_gets_score_boost(self):
        high = SourceDocument("high", "high.md", "High", "md", "h", metadata={"authority": "candidate_authoritative_technical_source"}, authority="candidate_authoritative_technical_source")
        low = SourceDocument("low", "low.md", "Low", "md", "l", metadata={"authority": "medium_shadow_only_until_promotion"}, authority="medium_shadow_only_until_promotion")
        chunks = [DocumentChunk("high:0", "high", "high", 0, "503_CONGESTION error", "h0"), DocumentChunk("low:0", "low", "low", 0, "503_CONGESTION error", "l0")]
        results = lexical_search("503_CONGESTION", chunks, {"high": high, "low": low}, 2)
        self.assertEqual(results[0].document_id, "high")


if __name__ == "__main__":
    unittest.main()
