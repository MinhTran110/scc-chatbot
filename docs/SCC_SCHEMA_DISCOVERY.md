# SCC Schema Discovery Report

**Discovery date:** 2026-12-15  
**Phase:** P0 — SCC Schema Discovery  
**Status:** Runtime schema verified; operational semantics and governance remain partially verified.

## 1. Scope and safety statement

This report records what could be verified from the current workspace. P0 is a discovery exercise, not a schema redesign. No database schema, migration, seed script, or application source was modified. No migration was generated. No Metrics MCP tool exposes operational metrics based on unverified assumptions.

The supplied project plan is treated as a set of hypotheses and discovery targets, not proof of the SCC schema.

## 2. Sources inspected

The repository was inspected for:

- PostgreSQL migrations and SQL definitions.
- Seed scripts.
- Backend and MCP source code.
- Configuration references to PostgreSQL or database connections.
- References to expected SCC tables, columns, and metric semantics.

### Available evidence

The repository contains an Express skeleton, placeholder Metrics/Knowledge MCP entrypoints, project documentation, and configuration for MCP URLs and LiteLLM. It does not contain SCC schema/migration files, SQL queries, a database client, or a PostgreSQL connection configuration for SCC.

The project plan mentions `calls_stream`, `call_timeseries`, `start_time`, 15-minute aggregation, numerator/denominator preservation, and imputation semantics. These are **planning-level expectations only** until verified against the actual database and source applications.

### Database access

Runtime PostgreSQL inspection has now been completed using approved access. Credentials and sensitive row values are not recorded in this report. The local `backend/.env` remains excluded from the report.

The runtime findings are:

- Runtime schema: **confirmed**.
- Applied migration history: **unknown**; the migration history table is empty.
- Constraints, indexes, and foreign keys: **confirmed**.
- Current row count and data quality: **confirmed**.
- Freshness: **partial**; the aggregate appears stale.
- Ingestion lag: **not measurable** from the current schema.
- Runtime timezone: PostgreSQL session is UTC; timestamp columns are naive (`TIMESTAMP WITHOUT TIME ZONE`).
- Retention/partitioning: no partitioning or retention policy verified.
- PII field inventory: **partial**; classification and policy are missing.
- Raw CDR access policy: **not verified**; the `postgres` role has broad privileges.
- Business owner approval: **not verified**.

## 3. Schema inventory and classification

Classification rules:

- **VERIFIED:** confirmed by direct database inspection or authoritative migration/schema evidence.
- **PARTIAL:** referenced by a planning document or application expectation, but not confirmed in the actual database.
- **UNKNOWN:** no reliable evidence is available.

| Object / field | Classification | Evidence | Required follow-up |
|---|---|---|---|
| `calls_stream` table | VERIFIED | Runtime schema and constraints confirmed; raw CDR source identified. | Complete PII classification, access policy, retention, and lag observability. |
| `call_timeseries` table | VERIFIED | Runtime schema confirmed as 15-minute aggregate source. | Validate freshness and determine why the aggregate appears stale. |
| `call_timeseries_error_detail` table | VERIFIED | Runtime schema, key and indexes confirmed. | Reconcile freshness with the parent aggregate and raw source. |
| `start_time` field | VERIFIED / LIMITED | Runtime field confirmed; column is naive timestamp and session timezone is UTC. | Obtain business-owner confirmation of UTC interpretation. |
| 15-minute aggregation semantics | PARTIAL | Runtime schema and source SQL confirm bucket implementation. | Verify current refresh behavior, late events, and completeness in production data. |
| Numerator/denominator fields | PARTIAL | Runtime metrics and source queries identify count fields and formulas. | Obtain business approval and publish formal metric definitions. |
| Carrier dimensions | VERIFIED / LIMITED | Runtime fields and carrier/error detail grain confirmed. | Verify canonical naming and business ownership. |
| Error dimensions | VERIFIED / LIMITED | Runtime error fields and detail grain confirmed. | Confirm error taxonomy and treatment of `DROP_TRAFFIC`. |
| Missing bucket semantics | PARTIAL | Runtime data quality inspection and source logic identify zero/imputed behavior. | Confirm operational interpretation and expose only with quality metadata. |
| Imputation fields/logic | PARTIAL | `is_imputed` exists and runtime behavior is observed. | Verify producer lifecycle and freshness of imputed rows. |
| Primary/foreign keys | VERIFIED | Runtime constraints and foreign keys confirmed. | Preserve evidence snapshot and monitor drift. |
| Indexes | VERIFIED | Runtime indexes confirmed. | Validate query plans for bounded MCP access. |
| Relationships | VERIFIED / LIMITED | Runtime foreign-key relationships confirmed where defined. | Document logical relationships without FK constraints separately. |
| Freshness/completeness metadata | PARTIAL | Freshness can be assessed, but aggregate appears stale and no complete freshness contract is present. | Add/derive approved freshness metadata without modifying schema during P0. |
| Ingestion lag | UNKNOWN | Current schema has no measurable ingestion/arrival timestamp contract. | Add an approved observability design later; do not infer lag from event time. |
| Retention/partitioning | UNKNOWN | No partitioning or retention policy verified. | Inspect storage policy and ownership; do not assume indefinite retention. |
| PII fields/policy | PARTIAL | Candidate fields identified, but classification and policy are incomplete. | Perform field-level classification and approved projection review. |
| Raw CDR access policy | UNKNOWN / RISK | `postgres` has broad privileges; approved least-privilege policy not verified. | Define read-only role and narrow raw CDR projection before MCP access. |
| Bytewax shadow output | UNKNOWN / NON-AUTHORITATIVE | Remains outside the authoritative operational contract. | Keep excluded unless a separate source-of-truth approval is passed. |

## 4. Confirmed versus unresolved business semantics

### Confirmed as requirements, not database facts

The plan requires Metrics MCP to preserve or expose:

- Event-time semantics.
- Correct metric grain.
- Numerator and denominator.
- Data freshness and completeness.
- Timezone and limitations.
- Distinction between missing buckets, observed zero, and imputed values.
- Narrowly scoped raw CDR access with PII minimization.

These are approved requirements, but their implementation fields and exact formulas are not confirmed.

### Unresolved

- Actual authoritative tables and schemas.
- Actual data grain for system, carrier, error, and call-level metrics.
- Whether `calls_stream` and `call_timeseries` exist under those exact names.
- Event timestamp type, timezone, and late-arrival handling.
- Metric numerator/denominator definitions.
- Whether rates are stored, calculated, or both.
- Missing/zero/imputation representation.
- Refresh/freshness and completeness signals.
- Canonical carrier and error identifiers.
- PII columns in raw CDR and permitted projection.
- Retention, partitioning, indexes, and query limits.
- Foreign-key and logical relationships.

## 5. Discrepancies and evidence gaps

1. The runtime schema is present and matches the principal repository expectations, but the migration history table is empty, so the applied migration sequence cannot be reconstructed from that table.
2. The aggregate appears stale. Freshness is therefore not a passing contract even though the schema and rows are confirmed.
3. The current schema does not provide enough arrival/ingestion timestamps to measure ingestion lag.
4. Timestamp columns are naive while the PostgreSQL session is UTC; this is an implementation convention, not a type-level timezone guarantee.
5. No partitioning or retention policy was verified.
6. PII classification and raw CDR access policy are incomplete; the broad `postgres` privileges are not an acceptable final MCP access model.
7. Business-owner approval for metric semantics and raw-data access remains outstanding.

## 6. Minimum verified data contracts for first Metrics MCP tools

The first Metrics MCP release must not be enabled until the following contracts are verified against the database and reconciled with an approved SCC dashboard or SQL baseline.

### Contract A — Time range and scope

- Allowed start/end timestamp fields and timezone.
- Maximum query range and result limit.
- Supported system/component/carrier/error dimensions.
- Authorization scope and raw CDR restrictions.

### Contract B — System overview

- Verified source table/view.
- Exact grain and aggregation interval.
- Verified measures and units.
- Numerator/denominator where a rate is returned.
- Freshness, completeness, and limitation fields.

### Contract C — Time series

- Verified time bucket definition, including timezone and boundary.
- Verified event-time source.
- Explicit representation of missing, observed-zero, and imputed buckets.
- Measures plus numerator/denominator.
- Completeness and freshness metadata.

### Contract D — Carrier/error breakdown

- Verified dimension keys and labels.
- Verified join/aggregation grain.
- Approved measures and formulas.
- Minimum sample-size and coverage gates.
- PII-safe output projection.

### Contract E — Failed-call drilldown

- Verified raw/detail source and approved columns only.
- Pagination and strict time/result limits.
- PII minimization/redaction rules.
- Stable identifier and provenance fields.

Until each contract has verified source evidence, the corresponding tool remains `UNKNOWN`/not exposed.

## 7. Prioritized follow-up plan

### P0.1 — Preserve runtime schema evidence (completed)

Runtime schema, constraints, indexes, foreign keys, row counts and quality checks have been inspected. Preserve the inspection output as a versioned evidence artifact without storing credentials or sensitive row values.

### P0.2 — Reconcile migration history and application evidence

Identify the SCC repository or service that owns the operational database. Inspect migrations, SQL queries, ORM models, dashboard queries, seed data, and metric definitions. Compare each expectation with direct database metadata.

### P0.3 — Resolve semantics and freshness with SCC owners

Obtain explicit answers for event time, timezone, grain, rates, numerator/denominator, missing data, imputation, freshness, completeness, carrier/error identifiers, and PII policy. Investigate the stale aggregate before any operational metric is treated as current.

### P0.4 — Build reconciliation baselines

For each candidate first tool, define an approved SQL baseline and compare results to SCC dashboards or reports over representative time ranges. Record discrepancies; do not silently normalize them.

### P0.5 — Define and review Metrics MCP contracts

Convert only verified fields and formulas into fixed parameterized tool schemas. Add limits, validation, provenance, limitations, and read-only credentials. Keep unknown and partial fields out of production tool responses.

## 8. P0 exit assessment

| Criterion | Status |
|---|---|
| Existing accessible repository evidence documented | PASS |
| Existing PostgreSQL schema documented to accessible extent | PASS — runtime schema inspected |
| Verified/partial/unknown areas distinguished | PASS |
| Schema discrepancies and unresolved questions recorded | PASS |
| Prioritized Metrics MCP follow-up plan | PASS |
| Schema unchanged | PASS |
| Unverified metrics exposed | PASS — none exposed |
| Direct database inspection completed | PASS |
| Applied migration history reconstructed | BLOCKED — migration history table empty |
| Freshness contract passed | BLOCKED — aggregate appears stale |
| Ingestion lag measurable | BLOCKED — no suitable schema field |
| PII/access policy approved | BLOCKED |
| Business owner approval recorded | BLOCKED |

P0 can be considered **runtime schema verified but operational contract and governance incomplete**. Metrics MCP may proceed only with reviewed, bounded prototypes and must not expose current operational metrics until freshness, access policy, PII handling, and business semantics are approved. GraphRAG knowledge ingestion may proceed independently using its own source audit and access controls.
