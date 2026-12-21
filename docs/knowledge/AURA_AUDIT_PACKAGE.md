# Neo4j Aura Read-only Audit Package

Run from the repository root:

```bash
set -a; source .env; set +a
PYTHONPATH=mcp-servers python3 -m knowledge.scripts.neo4j_aura_audit
```

The script performs only read queries:

- connectivity;
- constraints/indexes;
- labels and relationship types;
- duplicate `KnowledgeEntity.entity_id` check;
- node counts by label;
- approved technical/data-lineage relationship inventory;
- bounded `KnowledgeEntity` neighbor retrieval.

It never executes `CREATE`, `MERGE`, `SET`, `DELETE`, `DETACH DELETE` or schema mutation. If network access is unavailable, it returns `BLOCKED` and does not claim live graph verification.
