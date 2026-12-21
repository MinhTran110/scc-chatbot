# SCC Anomaly Detection Knowledge Source Discovery

**Audit scope:** read-only inspection of `/home/admin/scc-outbound-timeseries/scc-anomaly-detection-git`  
**Audit date:** 2026-12-18  
**Repository modification:** none  
**Knowledge ingestion:** not performed  
**Neo4j/PostgreSQL/Metrics MCP:** not modified or queried

## 1. Executive summary

The repository contains substantial SCC operational and engineering knowledge, but it is a mixed corpus containing canonical specifications, closure/audit reports, implementation plans, experimental research, generated evidence, fixtures and runtime artifacts.

The strongest initial sources are:

1. `README.md` for the high-level system workflow and operational severity matrix.
2. `timeseries.sql` for the relational schema, metric grain, canonical result mapping and 15-minute aggregation behavior.
3. `docs/CANONICAL_ROADMAP.md` for current scope and source-of-truth boundaries.
4. `docs/P1_1_IMPLEMENTATION_REPORT.md`, `docs/P1_3_METRICS_SPEC.md` and `docs/P1_4_DETECTION_SPEC.md` for metric and detection contracts.
5. `docs/DDE2_RECONCILIATION_REPORT.md`, `docs/DDE3_EVENT_TIME_CLOSURE.md`, `docs/DDE4_DURATION_GOLDEN_HOUR_CLOSURE.md` and `docs/P1_7_CLOSURE_DECISION.md` for bounded, explicitly scoped evidence.
6. `docs/P1_8_DATA_TIME_SEMANTICS_AUDIT.md` for event-time/processing-time semantics.

The repository is **not yet a clean production knowledge corpus**. Many documents are phase-specific, some are explicitly offline/shadow-only, and several plans/audits overlap or preserve historical decisions. A small, curated pilot is feasible after provenance metadata and document status are retained.

**Recommendation: NEEDS SOURCE IMPROVEMENT** for a production corpus; **a restricted pilot is recommended** using the approved documents listed below.

## 2. Repository and source inventory

### 2.1 Primary source families

| Source family | Representative paths | Domain | Status/classification |
|---|---|---|---|
| System overview | `README.md`, `SYSTEM_CHANGE_REPORT.md`, `sequence_diagrams.txt` | Architecture, workflow, operations | Candidate canonical overview; verify dates/status against roadmap |
| Relational schema | `timeseries.sql`, `migrations/*.sql`, `scripts/migrate.py` | Tables, keys, indexes, metric storage | Strong technical authority; runtime application history still requires verification |
| Runtime implementation | `anomaly_detection_python/*.py`, `streaming/*.py`, `api/*.py` | Ingestion, aggregation, detection, streaming | Implementation evidence; not automatically business authority |
| Canonical roadmap | `docs/CANONICAL_ROADMAP.md` | Scope, phase decisions, source boundaries | Highest-level planning authority in this repository |
| Metrics contracts | `docs/P1_1_IMPLEMENTATION_REPORT.md`, `docs/P1_1_METRIC_CHANGE_REPORT.md`, `docs/P1_3_METRICS_SPEC.md`, `docs/DDE2_RECONCILIATION_REPORT.md` | Metric definitions and grain | Candidate authority, subject to scope/status labels |
| Detection contracts | `docs/P1_4_DETECTION_SPEC.md`, `docs/AD1_DETECTION_BASELINE_AUDIT.md` | System/carrier/error detection | System path stronger; carrier/error paths partly shadow |
| Event-time/streaming | `docs/DDE3_EVENT_TIME_CLOSURE.md`, `docs/P1_8_DATA_TIME_SEMANTICS_AUDIT.md`, `docs/P1_5_A_VALIDATION.md` | Watermarks, lateness, timestamps | Candidate technical authority with explicit scope limits |
| Bytewax | `docs/P1_5_*`, `docs/P1_7_CLOSURE_DECISION.md`, `streaming/*.py` | Shadow streaming and reconciliation | Shadow-only; not official source of truth |
| HST/ADWIN/ML | `docs/AD2_*`, `docs/AD3_*`, `docs/AD4_*`, `docs/AD5_*`, `docs/WS4_3_*`, `docs/ML_VS_HST_AUDIT.md` | Offline research/evaluation | Experimental/offline; exclude from operational facts unless labelled |
| Frontend/dashboard | `docs/frontend/*.md`, `frontend/README.md`, Grafana files | UI/API/dashboard design | Useful for operational vocabulary; not primary metric authority |
| Evidence artifacts | `p1_6_evidence/`, `p1_7_evidence/`, `p1_8_evidence/`, `report/`, `frontend/dist/` | Generated validation/output | Do not ingest as normative documents; retain as run-specific evidence only |
| Fixtures/data | `data/*.csv`, `anomaly_detection_python/data/*`, `tests/*` | Synthetic/sample/runtime data | Test/fixture evidence; not production business knowledge |

### 2.2 Format and hash inventory

The repository contains Markdown, SQL, Python, YAML, JSON, CSV, HTML, TypeScript/React, Docker files and generated artifacts. Markdown source hashes were computed during this audit for traceability; hashes are repository-state identifiers, not semantic approval.

Representative Markdown hashes (SHA-256 prefix, repository state at audit time):

| Path | Hash prefix | Classification |
|---|---:|---|
| `docs/CANONICAL_ROADMAP.md` | `75b76357435d79bd` | Current roadmap |
| `docs/P1_1_IMPLEMENTATION_REPORT.md` | `125910ec657d7fa5` | Implementation report |
| `docs/P1_3_METRICS_SPEC.md` | `9b9c4b3f091d2fb1` | Proposed/contract specification |
| `docs/P1_4_DETECTION_SPEC.md` | `5a068358c0c43d82` | Detection specification |
| `docs/P1_7_CLOSURE_DECISION.md` | `1b6ff7e6fa8e4c21` | Closure decision |
| `docs/P1_8_DATA_TIME_SEMANTICS_AUDIT.md` | `0b9bb08d2bc7d159` | Semantics audit |
| `docs/DDE2_RECONCILIATION_REPORT.md` | `d3a3dd9d8b6f986f` | Bounded reconciliation |
| `docs/DDE3_EVENT_TIME_CLOSURE.md` | `fd5586ddf4efabe1` | Bounded event-time closure |
| `docs/AD1_DETECTION_BASELINE_AUDIT.md` | `62a02906eb3b2bd4` | Read-only baseline audit |
| `docs/AD5_ADWIN_PROTOCOL_AUDIT.md` | `7041a2a03329f980` | Not implemented/activated |

For the initial pilot, store full SHA-256, source commit, relative path, title, status, owner and access scope in ingestion metadata. Do not use generated hash artifacts as documents without their run context.

## 3. Candidate source inventory by knowledge domain

### 3.1 Architecture and operational workflow

**Candidate sources:**

- `README.md`
- `docs/CANONICAL_ROADMAP.md`
- `sequence_diagrams.txt`
- `SYSTEM_CHANGE_REPORT.md`
- `docs/P1_3_CURRENT_STATE_AUDIT.md`
- `docs/P1_4_CURRENT_STATE_AUDIT.md`

**Knowledge:** Redis stream ingestion, PostgreSQL raw/aggregate storage, analytics engine, dashboard and alerting boundaries; scope decisions and shadow/official distinctions.

**Assessment:** README is useful and detailed, but contains product-style claims that should be reconciled with current runtime evidence. The canonical roadmap is stronger for scope decisions.

### 3.2 Database schema, metrics and data semantics

**Candidate sources:**

- `timeseries.sql`
- `migrations/001_add_incidents.sql` through `migrations/008_shadow_state_alert_latency.sql`
- `scripts/migrate.py`
- `docs/P1_1_IMPLEMENTATION_REPORT.md`
- `docs/P1_1_METRIC_CHANGE_REPORT.md`
- `docs/P1_3_METRICS_SPEC.md`
- `docs/DDE2_RECONCILIATION_REPORT.md`
- `docs/WS4_1_SQL_FEATURE_SNAPSHOT.md`
- `docs/P1_8_DATA_TIME_SEMANTICS_AUDIT.md`

**Knowledge:** `calls_stream`, `call_timeseries`, `call_timeseries_error_detail`, campaign detail, raw/aggregate grain, numerator/denominator, event time, zero/imputation semantics, reconciliation boundaries.

**Assessment:** `timeseries.sql` and the SQL feature/reconciliation documents are the strongest technical sources. `P1_3_METRICS_SPEC.md` contains proposed/contract material and must retain its contract status; it is not automatically proof of runtime behavior.

### 3.3 Error and carrier logic

**Candidate sources:**

- `anomaly_detection_python/result_mapping.py`
- `anomaly_detection_python/canonical_metrics.py`
- `anomaly_detection_python/entity_detection.py`
- `docs/P1_4_DETECTION_SPEC.md`
- `docs/P1_4_CARRIER_SHADOW_REPORT.md`
- `docs/DDE2_RECONCILIATION_REPORT.md`
- `migrations/004_add_timeseries_error_detail.sql`
- `timeseries.sql`

**Knowledge:** technical error set, carrier normalization, carrier/error grain, technical-failure rates, sample/coverage requirements, shadow candidate lifecycle.

**Important boundary:** `DROP_TRAFFIC` is treated specially in the metric contract; `call_timeseries.failed_carrier` and `specific_error` are representative fields, not a complete carrier/error breakdown. Carrier detection is shadow-only unless a later promotion gate is approved.

### 3.4 Event-time, Bytewax and late events

**Candidate sources:**

- `streaming/time_semantics.py`
- `streaming/event_time_aggregator.py`
- `streaming/live_stateful_aggregation.py`
- `docs/DDE3_EVENT_TIME_CLOSURE.md`
- `docs/P1_8_DATA_TIME_SEMANTICS_AUDIT.md`
- `docs/P1_5_A_VALIDATION.md`
- `docs/P1_5_CONTROLLED_INTEGRATION.md`
- `docs/P1_5_ACCEPTANCE_EVIDENCE.md`
- `docs/P1_7_CLOSURE_DECISION.md`

**Knowledge:** `start_time` event time, UTC convention, watermark/allowed lateness, provisional/finalized/correction states, replay and shadow validation.

**Authority:** SQL/PostgreSQL remains the official historical baseline; Bytewax is explicitly shadow-only and must not be presented as the official operational source.

### 3.5 HST, ADWIN and ML

**Candidate sources:**

- `docs/AD1_DETECTION_BASELINE_AUDIT.md`
- `docs/AD2_TEMPORAL_BASELINE.md`
- `docs/AD3_OFFLINE_GROUND_TRUTH_EVALUATION.md`
- `docs/AD4_HST_COMPARISON.md`
- `docs/AD5_ADWIN_PROTOCOL_AUDIT.md`
- `docs/WS4_3_HST_OFFLINE_PLAN.md`
- `docs/WS4_3_R_CLOSURE_AUDIT.md`
- `docs/ML_VS_HST_AUDIT.md`
- `anomaly_detection_python/ml_inference_engine.py`

**Knowledge:** existing statistical system detector, carrier shadow detector, Isolation Forest experimental path, offline HST protocol and ADWIN status.

**Assessment:** ingest only as explicitly labelled research/evaluation knowledge. HST is offline; ADWIN is not implemented/activated; ML is experimental and not a source of official operational truth.

## 4. Quality, duplicate and contradiction assessment

### 4.1 Duplicate/overlapping material

- `P1_1_*`, `P1_3_*`, `P1_4_*`, `P1_5_*`, `WS4_*`, `AD*` and `DDE*` documents often describe the same subsystem at different phase boundaries.
- Implementation reports, current-state audits and closure reports should not all be ingested as equal facts.
- `timeseries.sql`, runtime Python DDL and migrations are overlapping schema authorities and must be versioned/compared during ingestion.
- `README.md` repeats metric and deployment claims that are more precisely defined in SQL/spec documents.

### 4.2 Outdated or superseded risk

- Documents with “Implementation Plan” titles may describe intended work rather than completed behavior.
- Documents marked `OFFLINE`, `SHADOW-ONLY`, `DEFERRED`, `NO-GO`, `NOT IMPLEMENTED` or `CLOSED WITH LIMITATIONS` must preserve those statuses in metadata.
- Generated `p1_*_evidence`, HTML reports, `frontend/dist`, caches, model binaries and CSV fixtures are not normative source documents.
- `docs/CANONICAL_ROADMAP.md` explicitly preserves SQL as baseline and Bytewax/HST/ADWIN boundaries; it should be used to resolve planning conflicts.

### 4.3 Contradictions or unresolved boundaries

1. README presents an end-to-end operational pipeline, while closure/audit documents constrain Bytewax, HST and carrier detection to shadow/offline scope.
2. Runtime schema expectations exist in `timeseries.sql`, migrations and `db_writer.py`; applied migration history and runtime drift must be tracked separately.
3. Campaign documentation identifies incomplete/unknown runtime campaign coverage; campaign facts must not be inferred from configuration alone.
4. Carrier/error detail supports explanation and correlation, but carrier outage promotion requires denominator, coverage and approval gates.
5. Future-dated/future-event evidence in audit artifacts is a simulation/runtime-quality classification, not proof of production behavior.

## 5. Candidate entities and explicitly documented relationships

### 5.1 Candidate entities

| Entity type | Candidate identifiers/examples | Evidence sources | Status |
|---|---|---|---|
| System | SCC outbound/contact-center system | README, roadmap | Candidate; canonical ID requires owner approval |
| Component/Service | PBX, dialer, gateway, Redis, PostgreSQL, dashboard, producer, analytics engine | README, architecture docs, source | Candidate; normalize aliases carefully |
| Carrier | VIETTEL, VNPT, MOBIFONE, `UNKNOWN` | CDR contract, carrier detection docs, SQL | Candidate; `UNKNOWN` is a data-quality value, not a real carrier |
| Error | `503_CONGESTION`, `500_SERVER_ERROR`, `504_GATEWAY_TIMEOUT`, `429_TOO_MANY_REQUESTS`, `408_REQUEST_TIMEOUT`, `DROP_TRAFFIC` | result mapping, SQL, README | Strong candidate; preserve technical/business classification |
| Metric | calls total, connected, failed, error rate, duration, coverage | SQL, metric reports/specs | Candidate; map only with source/grain metadata |
| Time window | 1/5/15-minute windows, working-hour buckets | SQL, event-time docs | Candidate; preserve event-time/window semantics |
| Data store/table | `calls_stream`, `call_timeseries`, `call_timeseries_error_detail` | SQL/migrations/dashboard queries | Candidate; operational data source, not document-only entity |
| Detection rule | P1 PBX drop, P1 SIP trunk, P2 traffic surge | README, detection audit | Candidate; distinguish rule from confirmed incident |
| Incident/candidate | shadow candidate, persistent, recovering, resolved | P1.4 hardening/ground-truth docs | Candidate; shadow status must remain explicit |
| Processing concept | watermark, allowed lateness, correction, finalized | streaming/DDE docs | Candidate technical entity |
| Experiment | HST, ADWIN, Isolation Forest | AD/WS4 docs | Experimental; exclude from official operational claims |
| Runbook/SOP | PBX, SIP trunk, carrier failover actions | README severity matrix, frontend/dashboard docs | Candidate, but operational owner/runbook source is incomplete |

### 5.2 Explicitly documented relationship candidates

Only create these after preserving source chunk evidence; do not infer beyond the wording.

| Relationship | Evidence/meaning | Confidence/status |
|---|---|---|
| Redis Stream `scc_call_stream` → `calls_stream` | Redis events are consumed and written to raw PostgreSQL CDR | Explicit in README/code |
| `calls_stream` → `call_timeseries` | SQL aggregation/upsert creates 15-minute aggregate | Explicit in SQL/code |
| `call_timeseries_error_detail` → carrier/error breakdown | Detail table stores bucket/carrier/error combinations | Explicit in SQL/migration/docs |
| `start_time` → event-time window | CDR event time drives bucketing/watermarks | Explicit in DDE/P1.8/streaming code |
| technical error → carrier/system explanation | Error detail is used for breakdown/correlation | Explicit but not proof of root cause |
| Bytewax → shadow observations | Bytewax produces isolated/shadow validation output | Explicit; non-authoritative |
| SQL/PostgreSQL → official historical baseline | Closure documents state SQL remains official baseline | Explicit |
| HST → offline evaluation | HST reads frozen data and is not production scoring | Explicit |
| ADWIN → deferred research | ADWIN not implemented/activated | Explicit negative status |
| detection rule → SOP/action | README severity matrix gives operational action examples | Candidate; needs authoritative runbook owner/source |

Do not create edges such as “carrier caused error”, “component caused incident” or “HST detects production anomaly” without direct evidence and verification.

## 6. Authoritative versus non-authoritative classification

### Suitable as normative technical sources

- `timeseries.sql` and reviewed migrations for schema/SQL behavior.
- `docs/CANONICAL_ROADMAP.md` for current scope and source boundaries.
- `docs/P1_1_IMPLEMENTATION_REPORT.md` and closure/reconciliation reports for explicitly scoped completed behavior.
- `docs/DDE2_RECONCILIATION_REPORT.md`, `docs/DDE3_EVENT_TIME_CLOSURE.md`, `docs/DDE4_DURATION_GOLDEN_HOUR_CLOSURE.md` where their fixture/runtime scope is retained.
- `docs/P1_8_DATA_TIME_SEMANTICS_AUDIT.md` for time semantics.

### Suitable only with status metadata

- Implementation plans.
- Current-state audits.
- P1.4 carrier/shadow documents.
- P1.5 Bytewax documents.
- AD/WS4 HST/ML documents.
- Frontend/dashboard specifications.

### Exclude from the normative corpus

- `__pycache__`, `node_modules`, `frontend/dist`, build info and binaries.
- Generated HTML reports and run-specific evidence directories as standalone knowledge documents.
- CSV fixtures, mock CDR data, model artifacts and exported reports as normative documentation.
- Secrets, `.env` files and runtime logs.

Run-specific evidence may later be attached as evidence records with run ID, timestamp and scope, but should not be indexed as timeless operational truth.

## 7. Recommended initial Knowledge Graph pilot documents

Use a small, explicit pilot rather than ingesting all `docs/`.

### Tier 1 — Recommended pilot

1. `README.md` — system workflow, severity matrix and operator vocabulary.
2. `timeseries.sql` — schema, aggregation, canonical result sets and zero-fill logic.
3. `docs/CANONICAL_ROADMAP.md` — source boundaries and official/shadow decisions.
4. `docs/P1_1_IMPLEMENTATION_REPORT.md` — canonical metric implementation evidence.
5. `docs/P1_3_METRICS_SPEC.md` — metric contract, labelled as specification/contract.
6. `docs/P1_4_DETECTION_SPEC.md` — carrier/error detection semantics, labelled shadow/approval-gated.
7. `docs/DDE2_RECONCILIATION_REPORT.md` — global/carrier/error reconciliation with fixture scope.
8. `docs/DDE3_EVENT_TIME_CLOSURE.md` — event-time and late-event semantics.
9. `docs/P1_8_DATA_TIME_SEMANTICS_AUDIT.md` — event/processing/ingestion time distinctions.
10. `docs/P1_7_CLOSURE_DECISION.md` — Bytewax shadow-only/source-of-truth boundary.

### Tier 2 — Add after status-aware ingestion

- `docs/P1_4_CARRIER_SHADOW_REPORT.md`
- `docs/P1_4_PHASE1_GROUND_TRUTH_REPORT.md`
- `docs/P1_5_CONTROLLED_INTEGRATION.md`
- `docs/P1_5_INTEGRATION_EVIDENCE.md`
- `docs/AD1_DETECTION_BASELINE_AUDIT.md`
- `docs/AD2_TEMPORAL_BASELINE.md`
- `docs/AD4_HST_COMPARISON.md`
- `docs/AD5_ADWIN_PROTOCOL_AUDIT.md`

These are valuable for investigation but must carry `shadow`, `offline`, `experimental`, `deferred` or `not_implemented` metadata.

## 8. Missing operational knowledge

The repository does not provide enough authoritative material for:

- Named operational owners and escalation contacts.
- Approved production runbooks beyond README-level SOP summaries.
- Carrier catalog, canonical carrier aliases and ownership.
- Complete error catalog with user-facing meaning, remediation and severity ownership.
- PII classification and permitted raw CDR fields.
- Production access scopes/RBAC for documents, graph and operational data.
- Complete topology/dependency inventory beyond code/schema references.
- Production incident history and confirmed root-cause labels.
- SLOs, freshness objectives and alert delivery ownership.
- Approved timezone/business-calendar policy beyond current implementation conventions.
- Retention/legal deletion policy for knowledge documents and operational evidence.
- Versioned approval record for promoting shadow Bytewax/carrier/HST output.
- Human-labelled retrieval/evidence golden set.

These gaps must be sourced from SCC owners or approved operational repositories. They must not be invented from code or synthetic fixtures.

## 9. Recommended next steps

1. Approve the Tier 1 pilot list and assign owners/status/access scope to each document.
2. Copy or reference approved source files without changing the SCC repository; ingest only after the source manifest is reviewed.
3. Add source metadata: repository commit, full SHA-256, title, domain, status, owner, version, access scope and supersedes/superseded-by links.
4. Preserve explicit negative status (`shadow-only`, `offline`, `deferred`, `not implemented`) in every chunk/evidence record.
5. Build a labelled entity/relationship review set before writing graph nodes or edges to Neo4j Aura.
6. Start with a sandbox/pilot namespace and preflight duplicate/collision report; do not bulk-populate the existing Aura graph yet.
7. Obtain missing owner/runbook/error-catalog/PII/RBAC information.
8. Evaluate retrieval with expected document/chunk/entity/relationship IDs before enabling graph-derived answers.

## 10. Final recommendation

**NEEDS SOURCE IMPROVEMENT** for a production SCC Operational Knowledge Corpus.

**READY FOR PILOT CORPUS** only for the restricted Tier 1 set, with status-aware metadata, source hashes, explicit scope labels and human review before Neo4j population. The repository is not suitable for unfiltered ingestion because it mixes authoritative SQL/contracts with shadow experiments, plans, generated evidence and test artifacts.
