from __future__ import annotations

import json
import sys
from pathlib import Path

from .storage import JsonKnowledgeStore
from .tools.search_knowledge import search_knowledge


def evaluate(store_path: Path, golden_path: Path) -> dict:
    store = JsonKnowledgeStore(store_path)
    questions = json.loads(golden_path.read_text(encoding="utf-8"))
    rows = []
    for question in questions:
        result = search_knowledge(store, question["question"], 8)
        evidence = result["evidence"]
        text = " ".join((item.get("excerpt", "") + " " + item.get("title", "")) for item in evidence).lower()
        terms = question["required_terms"]
        matched = [term for term in terms if term.lower() in text]
        rows.append({"id": question["id"], "evidence_count": len(evidence), "provenance_count": len(result["provenance"]), "relevance": len(matched) / len(terms), "evidence_coverage": 1.0 if evidence else 0.0, "provenance_completeness": 1.0 if evidence and len(result["provenance"]) == len(evidence) else 0.0, "groundedness": len(matched) / len(terms) if evidence else 0.0})
    average = lambda key: sum(row[key] for row in rows) / len(rows) if rows else 0.0
    return {"questions": rows, "aggregate": {key: average(key) for key in ("relevance", "evidence_coverage", "provenance_completeness", "groundedness")}, "variant": "lexical_baseline"}


if __name__ == "__main__":
    print(json.dumps(evaluate(Path(sys.argv[1]), Path(sys.argv[2])), ensure_ascii=False, indent=2))
