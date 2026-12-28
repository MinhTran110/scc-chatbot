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
  if (pageContext?.errorCode && pageContext.errorCode !== "All") qs.set("error_code", pageContext.errorCode);

  const wantMl = /\b(?:ml|hst|adwin|ad2|drift|shadow|early|1m|5m|15m|precision|model|mô hình|sớm)\b/i.test(message) || pageContext?.page === "ml-drift";
  const wantCampaigns = /\b(?:campaign|chiến dịch|target|mục tiêu|reconcil|đối soát)\b/i.test(message) || pageContext?.page === "campaigns";
  const wantDq = /\b(?:quality|chất lượng|dlq|rebuild|reconcil|duplicate|missing|late|freshness|worker|redis|queue)\b/i.test(message) || pageContext?.page === "data-quality" || pageContext?.page === "system-health";

  const [summary, incidents, carriers, errors, mlShadow, campaignsPayload, dq] = await Promise.all([
    fetchJson(`${root}/api/v1/operations/summary?${qs}`),
    fetchJson(`${root}/api/v1/incidents?${qs}&limit=5`),
    fetchJson(`${root}/api/v1/carriers/observations?${qs}`),
    fetchJson(`${root}/api/v1/errors/breakdown?${qs}`),
    wantMl ? fetchJson(`${root}/api/v1/ml/detectors`) : Promise.resolve(null),
    wantCampaigns ? fetchJson(`${root}/api/v1/campaigns`) : Promise.resolve(null),
    wantDq ? fetchJson(`${root}/api/v1/data-quality`) : Promise.resolve(null),
  ]);

  if (!summary && !incidents && !carriers) {
    return { evidence: [], provenance: [], limitations: ["scc_live_metrics_unavailable"] };
  }

  const evidence: Record<string, unknown>[] = [];
  const provenance: Record<string, unknown>[] = [];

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
    const top = incidents.slice(0, 5).map(
      (i: any) => `[${i.severity}/${i.status}] ${i.title ?? i.episode_id} (${i.affected_carrier ?? i.entity_id ?? "ALL"}, ${i.bucket_count ?? 1} buckets, error=${i.error_code ?? "n/a"})`,
    );
    evidence.push({
      chunk_id: `live:incidents:${range}`,
      title: `Top Grouped NOC Incidents (${incidents.length} shown)`,
      source: "scc_live_api",
      source_uri: `/api/v1/incidents?${qs}`,
      retrieval: "live_metrics_read_only",
      excerpt: top.join(" ; "),
      status: "live-canonical-sql",
    });
    provenance.push({
      source: "scc_live_api",
      source_uri: `/api/v1/incidents?${qs}`,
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
