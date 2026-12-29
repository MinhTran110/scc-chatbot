"""Idempotent bootstrap for SCC Local Knowledge Store (.data/knowledge.json) and Neo4j Knowledge Graph.

Populates:
1. Lexical Knowledge Store (.data/knowledge.json) from approved docs directories
   (excluding evaluation-only artifacts such as golden_questions.json).
2. Neo4j Knowledge Graph (Bolt local Docker or Aura HTTPS Query API v2) with
   canonical SCC entities (SIP error codes, carriers, pipeline services,
   canonical tables, NOC runbooks) and source-backed operational relationships.
"""

from __future__ import annotations

from dataclasses import replace
import json
import os
import sys
import time
import urllib.request
from pathlib import Path
from typing import Any

from .extraction import extract_entities, extract_supported_relationships
from .ingestion import ingest_directory
from .server import init_graph_adapter
from .storage import JsonKnowledgeStore

EXCLUDED_FILENAMES = {"golden_questions.json"}
EXCLUDED_SUFFIXES = {".json"}
HIGH_AUTHORITY_URIS = {"README.md", "SYSTEM_CHANGE_REPORT.md", "docs/CANONICAL_ROADMAP.md"}

SCC_CANONICAL_DOCUMENTS: list[dict[str, Any]] = [
    {
        "document_id": "doc:scc_operational_catalog_v2",
        "source_uri": "scc-anomaly-detection/README.md",
        "title": "SCC Enterprise Observability Platform v2 Architecture & SIP Catalog",
        "authority": "high_for_declared_sql_behavior",
        "status": "approved",
        "corpus_namespace": "scc-operational-v2",
    },
    {
        "document_id": "doc:scc_noc_runbooks_v2",
        "source_uri": "scc-anomaly-detection/timeseries.sql",
        "title": "SCC Canonical SQL Schema, SIP Technical Errors & NOC SOP Matrix",
        "authority": "high_for_declared_sql_behavior",
        "status": "approved",
        "corpus_namespace": "scc-operational-v2",
    },
]

SCC_CANONICAL_ENTITIES: list[dict[str, Any]] = [
    # 5 canonical SIP technical failure codes
    {
        "entity_id": "error:503_CONGESTION",
        "entity_type": "Error",
        "canonical_name": "503_CONGESTION",
        "severity": "P1",
        "category": "TECHNICAL_FAILURE",
        "description": "SIP 503 Service Unavailable — Carrier SIP trunk congestion or simultaneous channel exhaustion. Primary P1 infrastructure alert trigger.",
        "sop_summary": "Verify carrier error share in call_timeseries_error_detail, failover outbound trunk to backup carrier, and escalate to carrier NOC.",
    },
    {
        "entity_id": "error:500_SERVER_ERROR",
        "entity_type": "Error",
        "canonical_name": "500_SERVER_ERROR",
        "severity": "P1",
        "category": "TECHNICAL_FAILURE",
        "description": "SIP 500 Internal Server Error — Upstream SBC or carrier switch internal malfunction.",
        "sop_summary": "Check SBC health and carrier trunk logs in 06. Logs & Traces; route outbound traffic away from affected trunk.",
    },
    {
        "entity_id": "error:504_GATEWAY_TIMEOUT",
        "entity_type": "Error",
        "canonical_name": "504_GATEWAY_TIMEOUT",
        "severity": "P1",
        "category": "TECHNICAL_FAILURE",
        "description": "SIP 504 Server Time-out — Signaling gateway failed to receive a timely response from downstream PSTN/carrier.",
        "sop_summary": "Inspect SIP signaling RTT, carrier interconnection routing, and initiate failover if failure rate breaches Wilson 95% threshold.",
    },
    {
        "entity_id": "error:429_TOO_MANY_REQUESTS",
        "entity_type": "Error",
        "canonical_name": "429_TOO_MANY_REQUESTS",
        "severity": "P2",
        "category": "TECHNICAL_FAILURE",
        "description": "SIP 429 Too Many Requests — Outbound CPS (calls-per-second) rate limit exceeded during campaign burst.",
        "sop_summary": "Throttle auto-dialer pacing rate on active campaign in 04. Campaigns and distribute load across secondary carriers.",
    },
    {
        "entity_id": "error:408_REQUEST_TIMEOUT",
        "entity_type": "Error",
        "canonical_name": "408_REQUEST_TIMEOUT",
        "severity": "P1",
        "category": "TECHNICAL_FAILURE",
        "description": "SIP 408 Request Timeout — No provisional SIP response received from peer trunk within signaling timeout window.",
        "sop_summary": "Check network connectivity between PBX/SBC and carrier peer IP; inspect packet loss or firewall drops.",
    },
    # 3 canonical Vietnamese telecom carriers
    {
        "entity_id": "carrier:VIETTEL",
        "entity_type": "Carrier",
        "canonical_name": "VIETTEL",
        "description": "Primary outbound telecom carrier trunk monitored in SCC Contact Center.",
    },
    {
        "entity_id": "carrier:VNPT",
        "entity_type": "Carrier",
        "canonical_name": "VNPT",
        "description": "VNPT / Vinaphone outbound telecom carrier trunk monitored in SCC Contact Center.",
    },
    {
        "entity_id": "carrier:MOBIFONE",
        "entity_type": "Carrier",
        "canonical_name": "MOBIFONE",
        "description": "Mobifone outbound telecom carrier trunk monitored in SCC Contact Center.",
    },
    # Pipeline & Observability Services
    {
        "entity_id": "service:scc_producer",
        "entity_type": "Service",
        "canonical_name": "SCC Producer (PRODUCER_MODE=redis_only)",
        "description": "Generates or ingests outbound CDR events and publishes them exclusively to Redis Stream scc_call_stream in single-writer mode.",
    },
    {
        "entity_id": "service:redis_stream",
        "entity_type": "Service",
        "canonical_name": "Redis Stream (scc_call_stream + DLQ)",
        "description": "Durable event buffer (MAXLEN 100k) with consumer group processing and Dead-Letter Queue scc_call_stream:dlq.",
    },
    {
        "entity_id": "service:stream_consumer_worker",
        "entity_type": "Service",
        "canonical_name": "Stream Consumer Worker",
        "description": "Sole canonical PostgreSQL writer: persists CDRs, rebuilds 15m buckets, reconciles campaign_targets, and runs shadow detection.",
    },
    {
        "entity_id": "service:early_detection_shadow",
        "entity_type": "Service",
        "canonical_name": "Early Detection & Adaptive Shadow (1m/5m/15m, AD2, HST, ADWIN)",
        "description": "SHADOW_ONLY intelligence layer computing 1m/5m/15m early warnings, leak-free prequential AD2_DYNAMIC, prequential HST_RUNTIME_SHADOW, ADWIN drift, and live NOC reviewed precision.",
    },
    {
        "entity_id": "service:campaigns_manager",
        "entity_type": "Service",
        "canonical_name": "Outbound Campaigns & Auto Target Reconciliation",
        "description": "CRUD registry for public.campaigns and automatic target progress reconciliation from public.calls into public.campaign_targets via POST /api/v1/campaigns/reconcile-targets.",
    },
    {
        "entity_id": "service:data_quality_guard",
        "entity_type": "Service",
        "canonical_name": "Data Quality, Reconciliation & Self-Healing Queue",
        "description": "Continuously verifies Raw CDR <-> Call Events <-> 15m Call Timeseries parity, monitors Redis Dead-Letter Queue (scc_call_stream:dlq), and drains aggregate_rebuild_queue.",
    },
    {
        "entity_id": "service:fastapi_v2",
        "entity_type": "Service",
        "canonical_name": "SCC Observability API (FastAPI v2)",
        "description": "Enterprise REST API (:8001) serving all 11 React modules, Incident Episode grouping (OPEN->ACKNOWLEDGED->RESOLVED), Campaign CRUD, SCC_ENV production gate, RBAC API-Key guard, and live telemetry.",
    },
    # Canonical PostgreSQL Tables
    {
        "entity_id": "table:call_timeseries",
        "entity_type": "Service",
        "canonical_name": "public.call_timeseries",
        "description": "Official 15-minute SQL aggregation baseline table (calls_total, calls_answered, calls_connected, calls_failed, failure_rate, avg_duration).",
    },
    {
        "entity_id": "table:call_timeseries_error_detail",
        "entity_type": "Service",
        "canonical_name": "public.call_timeseries_error_detail",
        "description": "Carrier x SIP Error Code 15-minute breakdown table used for carrier root-cause isolation.",
    },
    {
        "entity_id": "table:incident_episode_state",
        "entity_type": "Service",
        "canonical_name": "public.incident_episode_state",
        "description": "Stores grouped NOC Incident Episodes lifecycle (OPEN -> ACKNOWLEDGED -> RESOLVED) and investigation notes.",
    },
    # Operational Runbooks
    {
        "entity_id": "runbook:p1_sip_trunk_failover",
        "entity_type": "Service",
        "canonical_name": "SOP P1: SIP Trunk Failover & Carrier Escalation",
        "description": "1) Verify carrier share in 02. Carriers & 06. Logs & Traces; 2) Shift outbound routing to healthy backup carrier; 3) Acknowledge incident in 07. Incidents; 4) Escalate SIP trace to carrier NOC.",
    },
    {
        "entity_id": "runbook:p2_pacing_throttle",
        "entity_type": "Service",
        "canonical_name": "SOP P2: Campaign Dialing Pacing Throttle",
        "description": "1) Identify bursting campaign in 04. Campaigns; 2) Lower auto-dialer CPS pacing or pause non-priority campaign; 3) Monitor 429_TOO_MANY_REQUESTS drop across next 15m bucket.",
    },
    {
        "entity_id": "runbook:p1_pbx_outage",
        "entity_type": "Service",
        "canonical_name": "SOP P1: PBX / Dialer Traffic Drop Recovery",
        "description": "Triggered when calls_total <= 15 during business hours (baseline mean >= 50). Inspect PBX service, Redis consumer lag, and PostgreSQL connectivity in 10. System Health.",
    },
    {
        "entity_id": "runbook:p2_quality_degradation",
        "entity_type": "Service",
        "canonical_name": "SOP P2/ML: Call Quality & Duration Degradation Investigation",
        "description": "1) Check short-call ratio (<=10s), ASR, and ACD by carrier in 03. Analytics; 2) Inspect raw CDRs in 06. Logs & Traces for stuck auto-dialer bot, silent audio, or IVR loop; 3) Confirm or mark FALSE_POSITIVE in 05. Anomalies / 07. Incidents.",
    },
    # Non-SIP Statistical & ML Anomaly Types
    {
        "entity_id": "anomaly:TRAFFIC_SPIKE",
        "entity_type": "Error",
        "canonical_name": "TRAFFIC_SPIKE (P2 Volume Surge)",
        "severity": "P2",
        "category": "TRAFFIC_ANOMALY",
        "description": "P2 statistical surge triggered when 15m outbound call volume exceeds the hourly baseline upper limit (mean + k*std, Z >= 2.5). Commonly caused by either a legitimate planned campaign burst (mark FALSE_POSITIVE if SIP error rate and ASR remain healthy) or an auto-dialer retry loop / runaway pacing (mark CONFIRMED and throttle pacing).",
        "sop_summary": "1) Check SIP failure rate & ASR inside that exact 15m window; 2) Identify which campaign in 04. Campaigns generated the burst; 3) If healthy planned campaign burst -> mark FALSE_POSITIVE (feeds ADWIN/Learning Controller baseline adaptation); 4) If causing 429/503 or retry storm -> apply SOP P2 Pacing Throttle and mark CONFIRMED.",
    },
    {
        "entity_id": "anomaly:DROP_TRAFFIC",
        "entity_type": "Error",
        "canonical_name": "DROP_TRAFFIC (P1 Silent Traffic Drop)",
        "severity": "P1",
        "category": "TRAFFIC_ANOMALY",
        "description": "P1 sudden drop in outbound traffic during business hours (calls_total <= 15 when hourly baseline mean >= 50). Indicates PBX/dialer stall, Redis ingestion outage, or upstream trunk disconnect.",
        "sop_summary": "1) Check 10. System Health (Producer, Redis Stream lag, Consumer Worker, PostgreSQL); 2) Verify active campaign status in 04. Campaigns; 3) Execute SOP P1 PBX/Dialer Traffic Drop Recovery.",
    },
    {
        "entity_id": "anomaly:QUALITY_DEGRADATION",
        "entity_type": "Error",
        "canonical_name": "QUALITY_DEGRADATION (ML/Call Outcome Risk)",
        "severity": "ML_RISK",
        "category": "QUALITY_ANOMALY",
        "description": "Call quality degradation flagged when average call duration (ACD) or answer rate (ASR) drops sharply or short-call ratio spikes without high SIP 5xx errors (e.g., stuck bot, one-way audio, or bad lead list).",
        "sop_summary": "1) Inspect carrier & campaign breakdown in the 15m window; 2) Drill down to raw CDRs in 06. Logs & Traces to verify duration <=10s pattern; 3) Label verdict in 05. Anomalies to update live ML precision.",
    },
]

SCC_CANONICAL_RELATIONSHIPS: list[tuple[str, str, str, dict[str, Any]]] = [
    # SIP errors affecting carriers
    ("AFFECTS", "error:503_CONGESTION", "carrier:VIETTEL", {"evidence": "Canonical SIP technical error monitored per carrier"}),
    ("AFFECTS", "error:503_CONGESTION", "carrier:VNPT", {"evidence": "Canonical SIP technical error monitored per carrier"}),
    ("AFFECTS", "error:503_CONGESTION", "carrier:MOBIFONE", {"evidence": "Canonical SIP technical error monitored per carrier"}),
    ("AFFECTS", "error:500_SERVER_ERROR", "carrier:VIETTEL", {"evidence": "Upstream SBC/switch error monitored per carrier"}),
    ("AFFECTS", "error:500_SERVER_ERROR", "carrier:VNPT", {"evidence": "Upstream SBC/switch error monitored per carrier"}),
    ("AFFECTS", "error:504_GATEWAY_TIMEOUT", "carrier:VNPT", {"evidence": "Gateway timeout monitored per carrier"}),
    ("AFFECTS", "error:504_GATEWAY_TIMEOUT", "carrier:MOBIFONE", {"evidence": "Gateway timeout monitored per carrier"}),
    ("AFFECTS", "error:408_REQUEST_TIMEOUT", "carrier:VIETTEL", {"evidence": "SIP request timeout monitored per carrier"}),
    ("AFFECTS", "error:408_REQUEST_TIMEOUT", "carrier:MOBIFONE", {"evidence": "SIP request timeout monitored per carrier"}),
    ("AFFECTS", "error:429_TOO_MANY_REQUESTS", "carrier:VIETTEL", {"evidence": "CPS rate limiting during campaign bursts"}),
    ("AFFECTS", "error:429_TOO_MANY_REQUESTS", "carrier:VNPT", {"evidence": "CPS rate limiting during campaign bursts"}),
    # Runbooks resolving errors & traffic/quality anomalies
    ("RESOLVES", "runbook:p1_sip_trunk_failover", "error:503_CONGESTION", {"sop": "P1 Carrier Trunk Failover"}),
    ("RESOLVES", "runbook:p1_sip_trunk_failover", "error:500_SERVER_ERROR", {"sop": "P1 Carrier Trunk Failover"}),
    ("RESOLVES", "runbook:p1_sip_trunk_failover", "error:504_GATEWAY_TIMEOUT", {"sop": "P1 Carrier Trunk Failover"}),
    ("RESOLVES", "runbook:p1_sip_trunk_failover", "error:408_REQUEST_TIMEOUT", {"sop": "P1 Carrier Trunk Failover"}),
    ("RESOLVES", "runbook:p2_pacing_throttle", "error:429_TOO_MANY_REQUESTS", {"sop": "P2 Dialer Pacing Control"}),
    ("RESOLVES", "runbook:p2_pacing_throttle", "anomaly:TRAFFIC_SPIKE", {"sop": "Verify campaign burst vs throttle runaway dialer"}),
    ("RESOLVES", "runbook:p1_pbx_outage", "anomaly:DROP_TRAFFIC", {"sop": "P1 PBX / Dialer Traffic Drop Recovery"}),
    ("RESOLVES", "runbook:p2_quality_degradation", "anomaly:QUALITY_DEGRADATION", {"sop": "P2 Call Quality & Stuck Bot Investigation"}),
    ("ASSOCIATED_WITH", "anomaly:TRAFFIC_SPIKE", "table:call_timeseries", {"role": "Hourly Z-score baseline source"}),
    ("ASSOCIATED_WITH", "anomaly:TRAFFIC_SPIKE", "service:campaigns_manager", {"role": "Check active campaign burst cause"}),
    ("ASSOCIATED_WITH", "anomaly:DROP_TRAFFIC", "table:call_timeseries", {"role": "Business-hour volume drop source"}),
    ("ASSOCIATED_WITH", "anomaly:QUALITY_DEGRADATION", "table:call_timeseries", {"role": "ACD & ASR degradation source"}),
    # Pipeline data lineage
    ("CONNECTS_TO", "service:scc_producer", "service:redis_stream", {"mode": "PRODUCER_MODE=redis_only"}),
    ("CONNECTS_TO", "service:redis_stream", "service:stream_consumer_worker", {"mode": "XREADGROUP + DLQ"}),
    ("GENERATES", "service:stream_consumer_worker", "table:call_timeseries", {"granularity": "15m SQL official baseline"}),
    ("GENERATES", "service:stream_consumer_worker", "table:call_timeseries_error_detail", {"granularity": "15m carrier x error_code"}),
    ("DEPENDS_ON", "service:early_detection_shadow", "service:stream_consumer_worker", {"mode": "SHADOW_ONLY 1m/5m/15m + AD2 + HST"}),
    ("DEPENDS_ON", "service:campaigns_manager", "service:stream_consumer_worker", {"role": "Auto target reconciliation from calls"}),
    ("DEPENDS_ON", "service:data_quality_guard", "service:redis_stream", {"role": "Monitors scc_call_stream:dlq & lag"}),
    ("DEPENDS_ON", "service:data_quality_guard", "table:call_timeseries", {"role": "Raw-to-Mart reconciliation"}),
    ("DEPENDS_ON", "service:fastapi_v2", "table:call_timeseries", {"role": "Official baseline API"}),
    ("DEPENDS_ON", "service:fastapi_v2", "table:incident_episode_state", {"role": "Incident Episodes lifecycle"}),
    ("ASSOCIATED_WITH", "error:503_CONGESTION", "table:call_timeseries_error_detail", {"role": "Error breakdown source"}),
    ("ASSOCIATED_WITH", "error:408_REQUEST_TIMEOUT", "table:call_timeseries_error_detail", {"role": "Error breakdown source"}),
    ("ASSOCIATED_WITH", "error:429_TOO_MANY_REQUESTS", "table:call_timeseries_error_detail", {"role": "Error breakdown source"}),
]


def ingest_local_store(store_path: Path, doc_roots: list[Path]) -> dict[str, int]:
    """Build cleanly in memory and replace store_path atomically (zero downtime for live MCP reads)."""
    store = JsonKnowledgeStore(store_path)
    store.documents.clear()
    store.chunks.clear()
    store.entities.clear()
    store.relationships.clear()
    docs_count = 0
    chunks_count = 0
    for root in doc_roots:
        if not root.exists():
            continue
        is_scc_primary = "scc-docs" in root.as_posix()
        for doc, chunks in ingest_directory(root):
            src_name = Path(doc.source_uri).name
            if src_name in EXCLUDED_FILENAMES or Path(doc.source_uri).suffix.lower() in EXCLUDED_SUFFIXES:
                continue
            if is_scc_primary and (doc.source_uri in HIGH_AUTHORITY_URIS or src_name == "README.md"):
                doc = replace(
                    doc,
                    authority="high_for_declared_sql_behavior",
                    status="approved",
                    corpus_namespace="scc-operational-v2",
                    metadata={**doc.metadata, "authority": "high_for_declared_sql_behavior"},
                )
            elif is_scc_primary:
                doc = replace(
                    doc,
                    authority="high_bounded_scope",
                    status="approved",
                    corpus_namespace="scc-operational-v2",
                    metadata={**doc.metadata, "authority": "high_bounded_scope"},
                )
            entities = []
            rels = []
            for chunk in chunks:
                chunk_entities = extract_entities(chunk)
                entities.extend(chunk_entities)
                rels.extend(extract_supported_relationships(chunk, chunk_entities))
            store.upsert(doc, chunks, entities, rels, auto_flush=False)
            docs_count += 1
            chunks_count += len(chunks)
    store.flush()
    return {"documents": len(store.documents), "chunks": len(store.chunks), "ingested_docs": docs_count, "ingested_chunks": chunks_count}


def _fetch_live_json(url: str, timeout: float = 3.0) -> Any | None:
    try:
        req = urllib.request.Request(url, headers={"Accept": "application/json"})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            if resp.status != 200:
                return None
            body = json.loads(resp.read().decode("utf-8"))
            return body.get("data", body) if isinstance(body, dict) else body
    except Exception:
        return None


def _sync_live_catalog_to_neo4j(adapter: Any) -> dict[str, int]:
    """Read-Only sync of live PostgreSQL Campaigns & Carriers (via FastAPI v2) into Neo4j."""
    base_url = os.getenv("SCC_API_BASE_URL", "").strip().rstrip("/")
    if not base_url:
        return {"campaigns_synced": 0, "carriers_synced": 0}

    campaigns_synced = 0
    carriers_synced = 0

    camp_payload = _fetch_live_json(f"{base_url}/api/v1/campaigns")
    camp_list = (
        camp_payload
        if isinstance(camp_payload, list)
        else (camp_payload.get("campaigns", []) if isinstance(camp_payload, dict) else [])
    )
    for c in camp_list:
        cid = c.get("campaign_id")
        if cid is None:
            continue
        eid = f"campaign:campaign_{cid}"
        cname = str(c.get("campaign_name") or f"Campaign #{cid}")
        desc = (
            f"Outbound Campaign #{cid} ({cname}) · status={c.get('status', 'unknown')} · "
            f"manager={c.get('manager_name') or 'unassigned'} · start_date={c.get('start_date') or 'n/a'}. "
            f"{c.get('description') or ''}"
        ).strip()
        adapter.upsert_node(
            "KnowledgeEntity",
            "entity_id",
            eid,
            {
                "entity_id": eid,
                "entity_type": "Campaign",
                "canonical_name": cname,
                "status": str(c.get("status") or "unknown"),
                "description": desc,
                "verification_status": "verified",
                "corpus_namespace": "scc-live-catalog",
            },
        )
        adapter.upsert_relationship(
            "ASSOCIATED_WITH",
            eid,
            "service:campaigns_manager",
            {"role": "Live campaign synced from PostgreSQL", "verification_status": "verified", "corpus_namespace": "scc-live-catalog"},
        )
        campaigns_synced += 1

    carriers_payload = _fetch_live_json(f"{base_url}/api/v1/carriers/observations?range=30d")
    if isinstance(carriers_payload, list):
        for row in carriers_payload:
            carrier = str(row.get("carrier") or "").strip().upper()
            if not carrier or carrier in {"UNKNOWN", "-"}:
                continue
            eid = f"carrier:{carrier}"
            adapter.upsert_node(
                "KnowledgeEntity",
                "entity_id",
                eid,
                {
                    "entity_id": eid,
                    "entity_type": "Carrier",
                    "canonical_name": carrier,
                    "description": f"Active outbound telecom carrier trunk ({carrier}) observed in live PostgreSQL calls_stream.",
                    "verification_status": "verified",
                    "corpus_namespace": "scc-operational-v2",
                },
            )
            carriers_synced += 1

    return {"campaigns_synced": campaigns_synced, "carriers_synced": carriers_synced}


def populate_neo4j(retries: int = 12, delay_seconds: float = 2.0) -> dict[str, Any]:
    adapter = init_graph_adapter()
    if adapter is None:
        return {"status": "SKIPPED", "reason": "Neo4j not configured in environment"}

    last_error = ""
    for attempt in range(1, retries + 1):
        try:
            conn = adapter.verify_connectivity()
            if conn.get("ok"):
                break
        except Exception as exc:
            last_error = str(exc)
            if attempt < retries:
                time.sleep(delay_seconds)
    else:
        return {"status": "BLOCKED", "reason": f"Neo4j unreachable after {retries} retries: {last_error}"}

    adapter.apply_schema()
    for doc in SCC_CANONICAL_DOCUMENTS:
        adapter.upsert_node("Document", "document_id", doc["document_id"], doc)

    for entity in SCC_CANONICAL_ENTITIES:
        adapter.upsert_node("KnowledgeEntity", "entity_id", entity["entity_id"], {
            **entity,
            "verification_status": "verified",
            "corpus_namespace": "scc-operational-v2",
        })
        doc_id = "doc:scc_noc_runbooks_v2" if entity["entity_id"].startswith(("error:", "runbook:", "table:")) else "doc:scc_operational_catalog_v2"
        adapter.query(
            "MATCH (n:KnowledgeEntity {entity_id: $entity_id}), (d:Document {document_id: $doc_id}) "
            "MERGE (n)-[:DOCUMENTED_IN]->(d)",
            {"entity_id": entity["entity_id"], "doc_id": doc_id},
        )

    rel_count = 0
    for rel_type, subject_id, object_id, props in SCC_CANONICAL_RELATIONSHIPS:
        adapter.upsert_relationship(
            rel_type,
            subject_id,
            object_id,
            {**props, "verification_status": "verified", "corpus_namespace": "scc-operational-v2"},
        )
        rel_count += 1

    live_sync = _sync_live_catalog_to_neo4j(adapter)
    adapter.close()
    return {
        "status": "CONNECTED_AND_POPULATED",
        "transport": getattr(adapter, "transport_name", "unknown"),
        "documents": len(SCC_CANONICAL_DOCUMENTS),
        "entities": len(SCC_CANONICAL_ENTITIES) + live_sync["campaigns_synced"],
        "relationships": rel_count + live_sync["campaigns_synced"],
        "live_catalog_sync": live_sync,
    }


def main() -> int:
    store_path = Path(os.getenv("KNOWLEDGE_LOCAL_STORE", ".data/knowledge.json"))
    raw_roots = os.getenv("KNOWLEDGE_INGEST_DIRS", "docs,/workspace/scc-docs")
    roots = [Path(p.strip()) for p in raw_roots.split(",") if p.strip()]
    local_summary = ingest_local_store(store_path, roots)
    graph_summary = populate_neo4j(
        retries=int(os.getenv("NEO4J_BOOTSTRAP_RETRIES", "15")),
        delay_seconds=float(os.getenv("NEO4J_BOOTSTRAP_DELAY", "2.0")),
    )
    print(json.dumps({"local_store": local_summary, "neo4j_graph": graph_summary}, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
