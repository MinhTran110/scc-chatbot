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
): Promise<LiveEvidenceBundle> {
  if (!baseUrl) return { evidence: [], provenance: [], limitations: [] };
  const root = baseUrl.replace(/\/$/, "");
  const range = pageContext?.range && ["15m", "1h", "6h", "24h", "7d", "30d", "all"].includes(pageContext.range)
    ? pageContext.range
    : "7d";
  const qs = new URLSearchParams({ range });
  if (pageContext?.carrier && pageContext.carrier !== "All") qs.set("carrier", pageContext.carrier);
  if (pageContext?.errorCode && pageContext.errorCode !== "All") qs.set("error_code", pageContext.errorCode);

  const [summary, incidents, carriers, errors] = await Promise.all([
    fetchJson(`${root}/api/v1/operations/summary?${qs}`),
    fetchJson(`${root}/api/v1/incidents?${qs}&limit=5`),
    fetchJson(`${root}/api/v1/carriers/observations?${qs}`),
    fetchJson(`${root}/api/v1/errors/breakdown?${qs}`),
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

  return { evidence, provenance, limitations: [] };
}
