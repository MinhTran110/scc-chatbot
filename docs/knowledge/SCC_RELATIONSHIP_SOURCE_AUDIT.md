# SCC Relationship Source Audit

**Scope:** read-only review of `scc-outbound-timeseries/scc-anomaly-detection-git`  
**Namespace:** `scc-operational-pilot`  
**Neo4j writes:** none

## Findings

The source repository contains explicit relationships, but they belong to different semantic layers. They must not be flattened into one operational Knowledge Graph without preserving relationship class and authority.

### Explicit relationship classes

| Relationship class | Evidence | Eligible graph meaning |
|---|---|---|
| Container dependency | `docker-compose.yml` `depends_on` entries | Deployment dependency only; not an application topology fact unless labelled `deployment_dependency` |
| Relational FK | `timeseries.sql` foreign keys among calls/employees/customers/campaigns/call_results | Schema relationship; preserve as `schema_relationship`, not root cause |
| Pipeline flow | `README.md` Redis Stream → `calls_stream` → `call_timeseries` → analytics/dashboard | Explicit system workflow; candidate `PERSISTS_TO`/`FEEDS` only with source chunk provenance |
| Aggregation derivation | `timeseries.sql` raw CDR aggregation into `call_timeseries` and error detail | Explicit data lineage; candidate `DERIVES_FROM`/`AGGREGATES` after predicate approval |
| Error classification | `call_results` seed and canonical metrics code | Error taxonomy/mapping, not a causal edge |
| Event-time semantics | DDE3/P1.8/streaming code | Semantic contract between `start_time`, bucket and watermark; not a component dependency |
| Bytewax shadow relation | P1.7/P1.5 documents | Shadow validation output relation; explicitly non-authoritative |
| HST/ADWIN research relation | AD/WS4 documents | Offline/experimental; must not be promoted to operational graph facts |

## Relationship assertions found suitable for review

The following are direct source statements or code/DDL behavior, not inferred co-occurrence:

1. Redis stream ingestion feeds raw CDR persistence in `calls_stream` — README workflow, operational pipeline layer.
2. `calls_stream` is aggregated into `call_timeseries` — `timeseries.sql` aggregation query.
3. `call_timeseries_error_detail` stores bucket/carrier/error technical-failure detail — SQL DDL/comments.
4. SQL/PostgreSQL remains the official historical baseline while Bytewax is shadow-only — `P1_7_CLOSURE_DECISION.md`.
5. `start_time` is the event-time input for bucketing/watermarks — DDE3/P1.8 and streaming implementation.
6. Relational foreign keys connect calls to employees/customers/campaigns/results — `timeseries.sql`.

These should be represented as typed assertions with `relationship_class`, `verification_status`, `source_chunk_id`, `source_commit`, `manifest_sha256` and `access_scope`. They are not yet approved for Aura population by this audit.

## Explicitly not supported

The audit found no direct source assertion sufficient to create:

- `Carrier -[:CAUSES]-> Error`.
- `Component -[:CAUSES]-> Incident`.
- `Error -[:RESOLVED_BY]-> Runbook`.
- `Service -[:DEPENDS_ON]-> Service` for the pilot documents.
- Any confirmed root-cause relationship.

Shared SQL groups, common documents or co-occurrence are insufficient evidence for those edges.

## Recommendation

The next semantic graph step should use a reviewed relationship registry with separate classes:

```text
deployment_dependency
schema_relationship
data_lineage
metric_derivation
event_time_contract
shadow_validation
experimental_research
```

Only after reviewers approve predicate direction and class semantics should a controlled Aura population be considered.
