# Retrieval Evaluation Baseline

`docs/knowledge/golden_questions.json` is the initial golden set. The evaluator measures a small lexical baseline:

```bash
PYTHONPATH=mcp-servers python3 -m knowledge.evaluate_retrieval .data/knowledge.json docs/knowledge/golden_questions.json
```

Metrics:

- `relevance`: required terms found in returned excerpts/titles.
- `evidence_coverage`: whether at least one evidence item was returned.
- `provenance_completeness`: whether each evidence item has a provenance record.
- `groundedness`: heuristic term coverage conditional on returned evidence.
- `reciprocal_rank`: reciprocal rank of the first returned evidence item containing a required term.

The evaluator reports exact per-question rows so ranking changes can be compared without treating this heuristic as a semantic faithfulness score.

This is an initial retrieval baseline, not a semantic faithfulness evaluator. Graph and hybrid variants should be measured against the same questions after graph traversal and vector retrieval are enabled.
