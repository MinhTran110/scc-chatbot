# SCC Phase 1 — Document/Chunk Pilot

**Approval:** user-approved via chat on 2026-12-18  
**Namespace:** `scc-operational-pilot`  
**Neo4j writes:** none

The Phase 1 command ingests only the 10 manifest documents into the namespace-specific JSON Knowledge Store. It verifies each source SHA-256 before writing and emits an ingestion run ID/report. Each document/chunk carries source commit, manifest hash, authority, status, namespace and access scope metadata. It does not modify `.data/knowledge.json`, the `chatbot-development` corpus, PostgreSQL or Neo4j Aura.

Run:

```bash
PYTHONPATH=mcp-servers python3 -m knowledge.pilot_ingest \
  docs/knowledge/SCC_PILOT_CORPUS_MANIFEST.json \
  .data/scc-operational-pilot/knowledge.json \
  docs/knowledge/SCC_PHASE1_INGESTION_REPORT.json
```

Phase 2 remains gated: entity/relationship annotations must be reviewed and verified before controlled Neo4j population.
