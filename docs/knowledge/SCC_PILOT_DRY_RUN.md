# SCC Tier 1 Pilot Corpus Dry Run

**Purpose:** inspect the proposed Tier 1 corpus before ingestion.  
**Write policy:** read-only; no Knowledge Store, PostgreSQL or Neo4j writes.  
**Manifest:** `SCC_PILOT_CORPUS_MANIFEST.json`

Run from the chatbot repository root:

```bash
PYTHONPATH=mcp-servers python3 -m knowledge.pilot_dry_run \
  docs/knowledge/SCC_PILOT_CORPUS_MANIFEST.json \
  docs/knowledge/SCC_PILOT_DRY_RUN_REPORT.json
```

The report contains:

- a unique `ingestion_run_id`;
- the target corpus namespace and explicitly excluded namespaces;
- owner approval status;
- source hash match results;
- document/chunk counts;
- entity candidates and source chunk provenance;
- relationship assertions;
- explicit `writes_performed: false` status.

The dry run must be reviewed before any pilot ingestion or Neo4j population is authorized.

The pilot namespace is `scc-operational-pilot`. It must not share a store, graph namespace, document IDs or ingestion run with `chatbot-development` without an explicit migration decision.
