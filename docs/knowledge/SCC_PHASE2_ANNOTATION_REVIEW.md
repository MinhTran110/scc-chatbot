# SCC Phase 2 — Semantic Graph Annotation Review

**Status:** ANNOTATION_REVIEW_REQUIRED  
**Namespace:** `scc-operational-pilot`  
**Neo4j writes:** none

The annotation review is deliberately conservative. Extracted entities remain `extracted_unverified`; no semantic relationship was invented from co-occurrence or SQL proximity.

## Candidate summary

- 6 strong technical error-code candidates from `timeseries.sql`.
- 1 carrier candidate from SQL field/default context requiring catalog confirmation.
- 1 likely false-positive/prose candidate: `error:CARRIER_ERROR`.
- 0 relationship assertions.

## Gate

Phase 2 cannot populate Neo4j Aura until the entity review decisions and relationship annotations are approved. A later population job must be namespace-aware, idempotent, collision-checked and limited to approved records.
