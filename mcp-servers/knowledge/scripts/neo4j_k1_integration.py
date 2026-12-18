"""Run isolated K1 CRUD checks against Aura Query API.

All created IDs use a unique k1_test_ prefix. Cleanup is restricted by the
adapter to that prefix, so existing graph records are not targeted.
"""

from __future__ import annotations

import json
import sys
import uuid

from ..neo4j_query_api import Neo4jQueryApiAdapter, QueryApiConfig, Neo4jQueryApiError


def main() -> int:
    prefix = f"k1_test_{uuid.uuid4().hex[:12]}_"
    adapter = None
    report: dict = {"status": "NOT_RUN", "test_prefix": prefix}
    try:
        adapter = Neo4jQueryApiAdapter(QueryApiConfig.from_env())
        report["connectivity"] = adapter.verify_connectivity()
        report["inventory"] = adapter.inspect_graph_inventory()
        left = f"{prefix}left"
        right = f"{prefix}right"
        adapter.upsert_node("KnowledgeEntity", "entity_id", left, {"entity_type": "Service", "canonical_name": left})
        adapter.upsert_node("KnowledgeEntity", "entity_id", right, {"entity_type": "Service", "canonical_name": right})
        adapter.upsert_node("KnowledgeEntity", "entity_id", left, {"verification_status": "unverified"})
        node = adapter._request("MATCH (n:KnowledgeEntity {entity_id: $id}) RETURN n", {"id": left})
        if not node:
            raise AssertionError("upserted node was not readable")
        relation = adapter.upsert_relationship("DEPENDS_ON", left, right, {
            "relationship_id": f"{prefix}relationship",
            "verification_status": "unverified",
            "source_chunk_id": f"{prefix}chunk",
            "evidence_text": "isolated K1 integration test",
        })
        relation_rows = adapter._request(
            "MATCH (a:KnowledgeEntity {entity_id: $left})-[r:DEPENDS_ON]->(b:KnowledgeEntity {entity_id: $right}) "
            "RETURN r.relationship_id AS relationship_id",
            {"left": left, "right": right},
        )
        if not relation_rows:
            raise AssertionError("relationship was not readable")
        if not str(relation_rows[0].get("relationship_id", "")).startswith(prefix):
            raise AssertionError("relationship identity was not preserved")
        rollback = adapter.rollback_probe(f"{prefix}rollback")
        if not rollback["rolled_back"]:
            raise AssertionError("failed statement was not rolled back")
        try:
            adapter.upsert_relationship("DEPENDS_ON", f"{prefix}missing", right, {})
        except ValueError:
            pass
        else:
            raise AssertionError("missing endpoint should fail")
        report["crud"] = "PASS"
        report["relationship"] = "PASS"
        report["rollback"] = "PASS"
        report["status"] = "PASS"
        return_code = 0
    except (Neo4jQueryApiError, AssertionError, ValueError) as exc:
        report.update({"status": "FAIL", "error_type": type(exc).__name__, "error": str(exc)})
        return_code = 1
    finally:
        if adapter:
            try:
                report["cleaned_records"] = adapter.cleanup_test_prefix(prefix)
            except Exception as exc:  # pragma: no cover - runtime-specific
                report["cleanup"] = {"status": "FAILED", "error_type": type(exc).__name__}
            adapter.close()
        print(json.dumps(report, default=str, ensure_ascii=False))
    return return_code


if __name__ == "__main__":
    sys.exit(main())
