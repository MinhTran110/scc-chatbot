export type PageContext = {
  page?: string;
  range?: string;
  carrier?: string;
  errorCode?: string;
  incidentId?: string;
  summary?: string;
};

export type LiveEvidenceBundle = {
  evidence: Record<string, unknown>[];
  provenance: Record<string, unknown>[];
  limitations: string[];
};

async function fetchJson(url: string, timeoutMs = 2500): Promise<any | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    const body = (await res.json()) as { data?: unknown };
    return body?.data ?? body;
  } catch {
    return null;
  }
}

export async function probeSccApi(baseUrl: string): Promise<{ configured: boolean; reachable: boolean; status?: string }> {
  if (!baseUrl) return { configured: false, reachable: false };
  try {
    const res = await fetch(`${baseUrl.replace(/\/$/, "")}/api/v1/health`, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) return { configured: true, reachable: false };
    const body = (await res.json()) as { data?: { status?: string } };
    return { configured: true, reachable: true, status: body?.data?.status ?? "healthy" };
  } catch {
    return { configured: true, reachable: false };
  }
}

const SIP_ERROR_CODE_RE = /^[45]\d\d_[A-Z0-9_]+$/;

function extractTargetIncidentId(pageContext?: PageContext, message = ""): string | null {
  if (pageContext?.incidentId && /^\d+$/.test(String(pageContext.incidentId).trim())) {
    return String(pageContext.incidentId).trim();
  }
  const m = message.match(/(?:#|incident\s*#?|bất\s+thường\s*#?|anomaly\s*#?)(\d{1,10})\b/i);
  return m ? m[1] : null;
}

function formatWindowSummary(ws: any, rc?: any): string {
  if (!ws || typeof ws !== "object") return "";
  const parts: string[] = [];
  if (rc && typeof rc === "object") {
    parts.push(
      `ROOT CAUSE ISOLATION [${rc.primary_layer ?? "UNKNOWN"} | confidence=${rc.confidence ?? "MEDIUM"} | share=${rc.dominant_share_pct ?? 0}%]: Primary Entity=${rc.primary_entity ?? "n/a"}. Diagnosis: ${rc.summary ?? "n/a"} Recommended Action: ${rc.recommended_action ?? "n/a"}`,
    );
  }
  parts.push(
    `Window ${ws.window_start ?? "?"} -> ${ws.window_end ?? "?"}: ${Number(ws.calls_total ?? 0).toLocaleString()} calls, answered=${Number(ws.calls_answered ?? 0).toLocaleString()} (ASR ${Number(ws.asr_pct ?? 0).toFixed(1)}%), connected=${Number(ws.calls_connected ?? 0).toLocaleString()} (${Number(ws.connection_rate_pct ?? 0).toFixed(1)}%), SIP technical failures=${Number(ws.technical_failures ?? 0).toLocaleString()} (${Number(ws.failure_rate_pct ?? 0).toFixed(2)}%), business non-connect=${Number(ws.business_failures ?? 0).toLocaleString()}, short_calls<=10s=${Number(ws.short_calls_le_10s ?? 0)} (${Number(ws.short_call_ratio_pct ?? 0).toFixed(1)}%), avg_duration=${Number(ws.avg_duration_s ?? 0).toFixed(1)}s, active_agents=${ws.active_agents ?? 0}.`,
  );
  if (Array.isArray(ws.carriers) && ws.carriers.length > 0) {
    parts.push(
      "Carriers in window: " +
        ws.carriers
          .map((c: any) => `${c.carrier}=${c.calls_total} calls (${c.technical_failures} err / ${c.failure_rate_pct}%, ASR ${c.asr_pct}%)`)
          .join(" | "),
    );
  }
  if (Array.isArray(ws.sip_errors) && ws.sip_errors.length > 0) {
    parts.push(
      "SIP errors in window: " +
        ws.sip_errors.map((e: any) => `${e.error_code}@${e.carrier}=${e.count}`).join(", "),
    );
  } else {
    parts.push("SIP errors in window: none.");
  }
  if (Array.isArray(ws.campaigns) && ws.campaigns.length > 0) {
    parts.push(
      "Active campaigns in window: " +
        ws.campaigns
          .map((c: any) => `#${c.campaign_id} ${c.campaign_name} (${c.calls_total} calls, ${c.technical_failures} err, ASR ${c.asr_pct}%)`)
          .join(" | "),
    );
  }
  if (Array.isArray(ws.employees) && ws.employees.length > 0) {
    parts.push(
      "Top agents in window: " +
        ws.employees
          .slice(0, 4)
          .map((e: any) => `${e.full_name} (${e.employee_code}: ${e.calls_total} calls, ${e.technical_failures} err, ACD ${e.avg_duration_s}s, <=10s ${e.short_call_ratio_pct}%)`)
          .join(" | "),
    );
  }
  if (Array.isArray(ws.sample_cdrs) && ws.sample_cdrs.length > 0) {
    parts.push(
      "Sample evidence CDRs (raw calls_stream): " +
        ws.sample_cdrs
          .slice(0, 5)
          .map((c: any) => `call_id=#${c.call_id} (${c.start_time}, ${c.carrier}, ${c.result_code}, dur=${c.duration}s, camp=#${c.campaign_id ?? "?"})`)
          .join(" ; "),
    );
  }
  if (Array.isArray(ws.shadow_signals) && ws.shadow_signals.length > 0) {
    parts.push(
      "Overlapping shadow signals (SHADOW_ONLY): " +
        ws.shadow_signals
          .slice(0, 6)
          .map((s: any) => `${s.candidate_id} [${s.state}] ${s.entity_id} (${s.error_signature})`)
          .join(" | "),
    );
  } else {
    parts.push("Overlapping shadow signals: none in this window.");
  }
  return parts.join(" ");
}

export async function fetchLiveSccMetrics(
  baseUrl: string,
  pageContext?: PageContext,
  message = "",
): Promise<LiveEvidenceBundle> {
  if (!baseUrl) return { evidence: [], provenance: [], limitations: [] };
  const root = baseUrl.replace(/\/$/, "");
  const range = pageContext?.range && ["15m", "1h", "6h", "24h", "7d", "30d", "all"].includes(pageContext.range)
    ? pageContext.range
    : "7d";
  const qs = new URLSearchParams({ range });
  if (pageContext?.carrier && pageContext.carrier !== "All") qs.set("carrier", pageContext.carrier);
  // Only pass real SIP result_codes to call_timeseries/calls_stream filters;
  // anomaly classifications like TRAFFIC_SPIKE or DROP_TRAFFIC are NOT SIP result_codes.
  if (pageContext?.errorCode && SIP_ERROR_CODE_RE.test(pageContext.errorCode)) {
    qs.set("error_code", pageContext.errorCode);
  }

  const targetId = extractTargetIncidentId(pageContext, message);
  const wantMl = /\b(?:ml|hst|adwin|ad2|drift|shadow|early|1m|5m|15m|precision|model|mô hình|sớm)\b/i.test(message) || pageContext?.page === "ml-drift";
  const wantCampaigns = /\b(?:campaign|chiến dịch|target|mục tiêu|reconcil|đối soát|traffic_spike|đột biến tải)\b/i.test(message) || pageContext?.page === "campaigns" || Boolean(targetId);
  const wantDq = /\b(?:quality|chất lượng|dlq|rebuild|reconcil|duplicate|missing|late|freshness|worker|redis|queue)\b/i.test(message) || pageContext?.page === "data-quality" || pageContext?.page === "system-health";
  const wantAnomaliesList = Boolean(targetId) || /\b(?:anomal|bất thường|spike|drop|review|nhãn)\b/i.test(message) || pageContext?.page === "anomalies";

  const [targetAnomaly, targetIncident, summary, incidents, anomaliesList, carriers, errors, mlShadow, campaignsPayload, dq] = await Promise.all([
    targetId ? fetchJson(`${root}/api/v1/anomalies/${targetId}/context`, 3500) : Promise.resolve(null),
    targetId ? fetchJson(`${root}/api/v1/incidents/${targetId}`, 3500) : Promise.resolve(null),
    fetchJson(`${root}/api/v1/operations/summary?${qs}`),
    fetchJson(`${root}/api/v1/incidents?limit=8`),
    wantAnomaliesList ? fetchJson(`${root}/api/v1/anomalies?range=${range}&limit=8`) : Promise.resolve(null),
    fetchJson(`${root}/api/v1/carriers/observations?${qs}`),
    fetchJson(`${root}/api/v1/errors/breakdown?${qs}`),
    wantMl ? fetchJson(`${root}/api/v1/ml/detectors`) : Promise.resolve(null),
    wantCampaigns ? fetchJson(`${root}/api/v1/campaigns`) : Promise.resolve(null),
    wantDq ? fetchJson(`${root}/api/v1/data-quality`) : Promise.resolve(null),
  ]);

  if (!targetAnomaly && !targetIncident && !summary && !incidents && !carriers) {
    return { evidence: [], provenance: [], limitations: ["scc_live_metrics_unavailable"] };
  }

  const evidence: Record<string, unknown>[] = [];
  const provenance: Record<string, unknown>[] = [];

  // Highest priority: exact 15m Anomaly forensic context when investigating a specific #id
  if (targetAnomaly) {
    const pe = targetAnomaly.parent_episode;
    const revHist = Array.isArray(targetAnomaly.reviews) && targetAnomaly.reviews.length > 0
      ? "Reviews: " + targetAnomaly.reviews.slice(0, 4).map((r: any) => `${r.review_label} by ${r.reviewer} (${r.rationale || "no note"})`).join(" ; ")
      : "Reviews: UNREVIEWED (0 NOC reviews yet).";
    const excerpt = [
      `Anomaly #${targetAnomaly.incident_id} [${targetAnomaly.severity} / ${targetAnomaly.classification} / review=${targetAnomaly.review_label}] detected by ${targetAnomaly.detector_name}.`,
      `Scope: ${targetAnomaly.entity_type}=${targetAnomaly.entity_id}, type/error_code=${targetAnomaly.error_code ?? "n/a"}, score=${targetAnomaly.anomaly_score ?? "n/a"}.`,
      `Reason: ${targetAnomaly.top_reason ?? "n/a"}.`,
      `Exact 15m Bucket Metrics: ${formatWindowSummary(targetAnomaly.window_summary, targetAnomaly.root_cause)}`,
      pe ? `Parent Incident Episode: #${pe.incident_id} (${pe.episode_key}), lifecycle=${pe.lifecycle_status}, ${pe.affected_buckets} bucket(s) (${pe.duration_minutes}m), reviewed_buckets=${pe.reviewed_buckets}/${pe.affected_buckets}.` : "",
      revHist,
    ].filter(Boolean).join(" ");
    evidence.push({
      chunk_id: `live:anomaly:${targetAnomaly.incident_id}`,
      title: `Live 15m Anomaly Forensic Context (#${targetAnomaly.incident_id} · ${targetAnomaly.error_code ?? targetAnomaly.severity})`,
      source: "scc_live_api",
      source_uri: `/api/v1/anomalies/${targetAnomaly.incident_id}/context`,
      retrieval: "live_metrics_read_only",
      excerpt,
      status: "live-canonical-sql",
    });
    provenance.push({
      source: "scc_live_api",
      source_uri: `/api/v1/anomalies/${targetAnomaly.incident_id}/context`,
      retrieval: "live_metrics_read_only",
      status: "live-canonical-sql",
    });
  }

  // Exact Incident Episode detail when investigating a specific #id
  if (targetIncident) {
    const members = Array.isArray(targetIncident.member_anomalies)
      ? targetIncident.member_anomalies
          .slice(0, 8)
          .map((m: any) => `#${m.incident_id}@${m.bucket_time} (${m.calls_total} calls, ${m.calls_failed} err, ${(Number(m.error_rate ?? 0) * 100).toFixed(1)}%, ${m.review_label})`)
          .join(" ; ")
      : "";
    const excerpt = [
      `Incident Episode #${targetIncident.incident_id} (${targetIncident.episode_key}) [${targetIncident.severity} / lifecycle=${targetIncident.lifecycle_status} / verdict=${targetIncident.review_label}].`,
      `Scope: ${targetIncident.entity_type}=${targetIncident.entity_id}, error/type=${targetIncident.error_code ?? "n/a"}, window=${targetIncident.start_time} -> ${targetIncident.end_time} (${targetIncident.affected_buckets ?? 1} bucket(s), ${targetIncident.duration_minutes ?? 15}m).`,
      `Episode Totals: ${Number(targetIncident.calls_total ?? 0).toLocaleString()} calls, ${Number(targetIncident.calls_failed ?? 0).toLocaleString()} SIP errors (avg ${(Number(targetIncident.error_rate ?? 0) * 100).toFixed(2)}%, peak ${(Number(targetIncident.peak_error_rate ?? targetIncident.error_rate ?? 0) * 100).toFixed(2)}%), ACD=${targetIncident.avg_duration}s, related_raw_CDRs=${Number(targetIncident.related_cdr_count ?? 0).toLocaleString()}.`,
      `Top Reason: ${targetIncident.top_reason ?? "n/a"}.`,
      targetIncident.window_summary ? `Episode Window Breakdown: ${formatWindowSummary(targetIncident.window_summary, targetIncident.root_cause)}` : "",
      members ? `Member 15m Buckets: ${members}` : "",
    ].filter(Boolean).join(" ");
    evidence.push({
      chunk_id: `live:incident:${targetIncident.incident_id}`,
      title: `Live Incident Episode Detail (#${targetIncident.incident_id} · ${targetIncident.severity} · ${targetIncident.lifecycle_status})`,
      source: "scc_live_api",
      source_uri: `/api/v1/incidents/${targetIncident.incident_id}`,
      retrieval: "live_metrics_read_only",
      excerpt,
      status: "live-canonical-sql",
    });
    provenance.push({
      source: "scc_live_api",
      source_uri: `/api/v1/incidents/${targetIncident.incident_id}`,
      retrieval: "live_metrics_read_only",
      status: "live-canonical-sql",
    });
  }

  if (summary) {
    const inc = summary.incidents ?? {};
    const excerpt = [
      `Window (${range}): ${Number(summary.calls_total ?? 0).toLocaleString()} total calls across ${summary.buckets ?? 0} 15m buckets.`,
      `Answered: ${Number(summary.calls_answered ?? 0).toLocaleString()} (ASR ${Number(summary.asr_pct ?? 0).toFixed(1)}%), Connection Rate: ${Number(summary.connection_rate_pct ?? 0).toFixed(1)}%, Avg Duration: ${Number(summary.avg_duration ?? 0).toFixed(1)}s.`,
      `Technical SIP Failures: ${Number(summary.technical_failures ?? 0).toLocaleString()} (${Number(summary.failure_rate_pct ?? 0).toFixed(2)}%).`,
      `Active Anomalies: P1=${inc.P1 ?? 0}, P2=${inc.P2 ?? 0}, ML_RISK=${inc.ML_RISK ?? 0}. Latest event: ${summary.latest_event_time ?? "n/a"}.`,
    ].join(" ");
    evidence.push({
      chunk_id: `live:summary:${range}`,
      title: `Live SCC Operational Summary (${range})`,
      source: "scc_live_api",
      source_uri: `/api/v1/operations/summary?${qs}`,
      retrieval: "live_metrics_read_only",
      excerpt,
      status: "live-canonical-sql",
    });
    provenance.push({
      source: "scc_live_api",
      source_uri: `/api/v1/operations/summary?${qs}`,
      retrieval: "live_metrics_read_only",
      status: "live-canonical-sql",
    });
  }

  if (Array.isArray(carriers) && carriers.length > 0) {
    const lines = carriers.map(
      (c: any) => `${c.carrier}: ${Number(c.calls_total ?? 0).toLocaleString()} calls, ${Number(c.technical_failures ?? 0).toLocaleString()} SIP errors (${Number(c.failure_rate ?? 0).toFixed(2)}%), Conn ${Number(c.connection_rate_pct ?? 0).toFixed(1)}%`,
    );
    evidence.push({
      chunk_id: `live:carriers:${range}`,
      title: `Live Carrier Health (${range})`,
      source: "scc_live_api",
      source_uri: `/api/v1/carriers/observations?${qs}`,
      retrieval: "live_metrics_read_only",
      excerpt: lines.join(" | "),
      status: "live-canonical-sql",
    });
    provenance.push({
      source: "scc_live_api",
      source_uri: `/api/v1/carriers/observations?${qs}`,
      retrieval: "live_metrics_read_only",
      status: "live-canonical-sql",
    });
  }

  if (Array.isArray(incidents) && incidents.length > 0) {
    const top = incidents.slice(0, 6).map(
      (i: any) =>
        `#${i.incident_id} [${i.severity}/${i.lifecycle_status ?? "OPEN"}/${i.review_label ?? "UNREVIEWED"}] ${i.entity_type}:${i.entity_id} type=${i.error_code ?? "n/a"} (${i.affected_buckets ?? 1} buckets, ${i.calls_total ?? 0} calls, ${i.calls_failed ?? 0} err / ${(Number(i.error_rate ?? 0) * 100).toFixed(1)}%, start=${i.start_time ?? i.bucket_time}) — ${i.top_reason ?? ""}`,
    );
    evidence.push({
      chunk_id: `live:incidents:${range}`,
      title: `Top Grouped NOC Incidents (${incidents.length} shown)`,
      source: "scc_live_api",
      source_uri: `/api/v1/incidents?limit=8`,
      retrieval: "live_metrics_read_only",
      excerpt: top.join(" ; "),
      status: "live-canonical-sql",
    });
    provenance.push({
      source: "scc_live_api",
      source_uri: `/api/v1/incidents?limit=8`,
      retrieval: "live_metrics_read_only",
      status: "live-canonical-sql",
    });
  }

  if (Array.isArray(anomaliesList) && anomaliesList.length > 0) {
    const lines = anomaliesList.slice(0, 6).map(
      (a: any) =>
        `#${a.incident_id} [${a.severity}/${a.review_label}] ${a.bucket_time} ${a.entity_id} ${a.error_code ?? "n/a"} (${a.calls_total} calls, ${a.calls_failed} err, score=${a.anomaly_score ?? "n/a"}): ${a.top_reason ?? ""}`,
    );
    evidence.push({
      chunk_id: `live:anomalies:${range}`,
      title: `Recent 15m Anomalies (${anomaliesList.length} shown)`,
      source: "scc_live_api",
      source_uri: `/api/v1/anomalies?range=${range}&limit=8`,
      retrieval: "live_metrics_read_only",
      excerpt: lines.join(" ; "),
      status: "live-canonical-sql",
    });
    provenance.push({
      source: "scc_live_api",
      source_uri: `/api/v1/anomalies?range=${range}&limit=8`,
      retrieval: "live_metrics_read_only",
      status: "live-canonical-sql",
    });
  }

  if (Array.isArray(errors) && errors.length > 0) {
    const topErrs = errors.slice(0, 6).map(
      (e: any) => `${e.error_code} (${e.carrier}): ${Number(e.calls_failed ?? 0).toLocaleString()} errors across ${e.affected_buckets ?? 0} buckets`,
    );
    evidence.push({
      chunk_id: `live:errors:${range}`,
      title: `Top Technical SIP Errors (${range})`,
      source: "scc_live_api",
      source_uri: `/api/v1/errors/breakdown?${qs}`,
      retrieval: "live_metrics_read_only",
      excerpt: topErrs.join(" | "),
      status: "live-canonical-sql",
    });
    provenance.push({
      source: "scc_live_api",
      source_uri: `/api/v1/errors/breakdown?${qs}`,
      retrieval: "live_metrics_read_only",
      status: "live-canonical-sql",
    });
  }

  if (mlShadow) {
    const early = mlShadow.early_shadow ?? {};
    const es = early.summary ?? {};
    const lat = early.latency ?? {};
    const rev = mlShadow.live_review_summary ?? {};
    const detectors = Array.isArray(mlShadow.detectors)
      ? mlShadow.detectors.map((d: any) => `${d.name} [${d.mode}/${d.status}]: volume=${d.detection_volume ?? 0}${d.live_reviewed?.live_precision != null ? `, live_precision=${Math.round(d.live_reviewed.live_precision * 100)}% (${d.live_reviewed.confirmed_tp ?? 0}/${d.live_reviewed.reviewed ?? 0})` : ""}`).join(" | ")
      : "";
    const excerpt = [
      `Governance: PostgreSQL SQL baseline is official; HST, AD2, ADWIN & Early 1m/5m/15m are strictly SHADOW_ONLY (no production auto-alerting).`,
      `Live Shadow Detections (persisted in migration 008 tables): early_1m=${es.early_1m?.total ?? 0} (open=${es.early_1m?.open ?? 0}), early_5m=${es.early_5m?.total ?? 0}, early_15m=${es.early_15m?.total ?? 0}, ad2_dynamic=${es.ad2_dynamic?.total ?? 0}, hst_shadow=${es.hst_shadow?.total ?? 0} (open=${es.hst_shadow?.open ?? 0}). Shadow eval latency p50=${lat.eval_p50_ms ?? "n/a"}ms.`,
      `Live NOC Ground-Truth Reviews: reviewed=${rev.reviewed_total ?? 0}/${rev.total_incidents ?? 0}, confirmed_tp=${rev.confirmed_tp ?? 0}, false_positive_fp=${rev.false_positive_fp ?? 0}, live_precision=${rev.live_precision != null ? `${Math.round(rev.live_precision * 100)}%` : "N/A"}.`,
      detectors ? `Detectors: ${detectors}` : "",
    ].filter(Boolean).join(" ");
    evidence.push({
      chunk_id: "live:ml-detectors",
      title: "Live Shadow ML, Early Warning (1m/5m/15m) & Drift Status",
      source: "scc_live_api",
      source_uri: "/api/v1/ml/detectors",
      retrieval: "live_metrics_read_only",
      excerpt,
      status: "live-shadow-only",
    });
    provenance.push({
      source: "scc_live_api",
      source_uri: "/api/v1/ml/detectors",
      retrieval: "live_metrics_read_only",
      status: "live-shadow-only",
    });
  }

  const campaignList = Array.isArray(campaignsPayload) ? campaignsPayload : Array.isArray(campaignsPayload?.campaigns) ? campaignsPayload.campaigns : [];
  if (campaignList.length > 0) {
    const lines = campaignList.slice(0, 6).map(
      (c: any) => `#${c.campaign_id} ${c.campaign_name ?? c.name} [${c.status}]: targets=${c.targets_done ?? 0}/${c.targets_total ?? 0} (${Number(c.target_completion_pct ?? 0).toFixed(0)}%), calls=${Number(c.calls_total ?? 0).toLocaleString()}, ASR=${Number(c.asr_pct ?? 0).toFixed(1)}%, fail=${Number(c.failure_rate_pct ?? 0).toFixed(2)}%`,
    );
    evidence.push({
      chunk_id: "live:campaigns",
      title: `Live Outbound Campaigns (${campaignList.length})`,
      source: "scc_live_api",
      source_uri: "/api/v1/campaigns",
      retrieval: "live_metrics_read_only",
      excerpt: lines.join(" | "),
      status: "live-canonical-sql",
    });
    provenance.push({
      source: "scc_live_api",
      source_uri: "/api/v1/campaigns",
      retrieval: "live_metrics_read_only",
      status: "live-canonical-sql",
    });
  }

  if (dq) {
    const rec = dq.reconciliation ?? {};
    const rb = dq.rebuild_queue ?? {};
    const excerpt = [
      `Reconciliation: status=${rec.status ?? "unknown"}, raw_records=${Number(dq.raw_records ?? 0).toLocaleString()}, event_records=${Number(dq.event_records ?? 0).toLocaleString()}, missing=${dq.missing_records ?? 0}, mismatches=${rec.mismatch_count ?? 0}, provenance_coverage=${dq.provenance_coverage_pct ?? 100}%.`,
      `Redis DLQ (scc_call_stream:dlq): ${Number(dq.dlq_quarantined_records ?? 0).toLocaleString()} quarantined records.`,
      `Aggregate Rebuild Queue: completed=${rb.completed ?? 0}, pending=${rb.pending ?? 0}, failed=${rb.failed ?? 0}. Imputed buckets: ${dq.imputed_buckets ?? 0}/${dq.total_buckets ?? 0}.`,
    ].join(" ");
    evidence.push({
      chunk_id: "live:data-quality",
      title: "Live Data Quality, Reconciliation & DLQ Status",
      source: "scc_live_api",
      source_uri: "/api/v1/data-quality",
      retrieval: "live_metrics_read_only",
      excerpt,
      status: "live-canonical-sql",
    });
    provenance.push({
      source: "scc_live_api",
      source_uri: "/api/v1/data-quality",
      retrieval: "live_metrics_read_only",
      status: "live-canonical-sql",
    });
  }

  return { evidence, provenance, limitations: [] };
}
