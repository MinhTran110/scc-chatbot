"""Safe K1 Aura inspection and optional schema bootstrap command."""

from __future__ import annotations

import argparse
import json
import sys

from ..neo4j_query_api import Neo4jQueryApiAdapter, QueryApiConfig


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--apply-schema",
        action="store_true",
        help="apply approved idempotent constraints/indexes after inspection",
    )
    args = parser.parse_args()

    try:
        adapter = Neo4jQueryApiAdapter(QueryApiConfig.from_env())
    except (ValueError, RuntimeError) as exc:
        print(json.dumps({"status": "BLOCKED", "reason": str(exc)}))
        return 2

    try:
        result = {
            "status": "CONNECTED",
            "connectivity": adapter.verify_connectivity(),
            "schema": adapter.inspect_schema(),
            "duplicate_entity_ids": adapter.find_duplicate_ids(),
        }
        if args.apply_schema:
            if result["duplicate_entity_ids"]:
                result["schema_apply"] = {
                    "status": "BLOCKED",
                    "reason": "duplicate entity IDs detected",
                }
            else:
                result["schema_apply"] = {
                    "status": "APPLIED",
                    "statements": len(adapter.apply_schema()),
                }
        print(json.dumps(result, default=str, ensure_ascii=False))
        return 0
    except Exception as exc:  # pragma: no cover - runtime-specific
        print(json.dumps({
            "status": "ERROR",
            "error_type": type(exc).__name__,
            "message": str(exc),
        }))
        return 1
    finally:
        adapter.close()


if __name__ == "__main__":
    sys.exit(main())
