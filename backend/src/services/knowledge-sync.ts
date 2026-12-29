import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { appConfig } from "../config/app.js";

export type KnowledgeSyncStatus = {
  syncing: boolean;
  auto_sync_seconds: number;
  watched_dirs: string[];
  store_path: string;
  documents: number;
  chunks: number;
  neo4j_entities: number | null;
  neo4j_relationships: number | null;
  last_synced_at: string | null;
  last_trigger: string | null;
  last_duration_ms: number | null;
  last_error: string | null;
};

const WATCHED_EXTENSIONS = new Set([".md", ".txt", ".markdown"]);
const IGNORED_DIRS = new Set([".git", "node_modules", "__pycache__", ".venv", "dist"]);

function getIngestDirs(): string[] {
  const raw = process.env.KNOWLEDGE_INGEST_DIRS ?? "/workspace/docs,/workspace/scc-docs";
  return raw
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
}

function getStorePath(): string {
  return process.env.KNOWLEDGE_LOCAL_STORE ?? path.resolve(process.cwd(), "../.data/knowledge.json");
}

function getAutoSyncSeconds(): number {
  const parsed = Number(process.env.KNOWLEDGE_AUTO_SYNC_SECONDS ?? "180");
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 180;
}

function readStoreCounts(storePath: string): { documents: number; chunks: number } {
  try {
    if (!existsSync(storePath)) return { documents: 0, chunks: 0 };
    const raw = JSON.parse(readFileSync(storePath, "utf-8")) as {
      documents?: Record<string, unknown>;
      chunks?: Record<string, unknown>;
    };
    return {
      documents: Object.keys(raw.documents ?? {}).length,
      chunks: Object.keys(raw.chunks ?? {}).length,
    };
  } catch {
    return { documents: 0, chunks: 0 };
  }
}

function walkDocEntries(dir: string, root: string, out: string[]): void {
  if (!existsSync(dir)) return;
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const ent of entries) {
    if (ent.name.startsWith(".")) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (!IGNORED_DIRS.has(ent.name)) walkDocEntries(full, root, out);
    } else if (ent.isFile()) {
      const ext = path.extname(ent.name).toLowerCase();
      if (!WATCHED_EXTENSIONS.has(ext)) continue;
      try {
        const st = statSync(full);
        out.push(`${path.relative(root, full)}|${st.size}|${Math.floor(st.mtimeMs)}`);
      } catch {
        /* ignore vanishing file */
      }
    }
  }
}

function computeDocsFingerprint(dirs: string[]): string {
  const entries: string[] = [];
  for (const dir of dirs) {
    const sub: string[] = [];
    walkDocEntries(dir, dir, sub);
    sub.sort();
    for (const item of sub) entries.push(`${dir}::${item}`);
  }
  return createHash("sha256").update(entries.join("\n")).digest("hex");
}

async function computeLiveCatalogFingerprint(): Promise<string> {
  const base = appConfig.sccApiBaseUrl?.replace(/\/$/, "");
  if (!base) return "";
  try {
    const [campRes, carRes] = await Promise.all([
      fetch(`${base}/api/v1/campaigns`, { signal: AbortSignal.timeout(2500) }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch(`${base}/api/v1/carriers/observations?range=30d`, { signal: AbortSignal.timeout(2500) }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    const campData = (campRes as any)?.data ?? campRes;
    const camps = Array.isArray(campData) ? campData : Array.isArray(campData?.campaigns) ? campData.campaigns : [];
    const campSig = camps
      .map((c: any) => `${c.campaign_id}:${c.campaign_name ?? ""}:${c.status ?? ""}:${c.manager_name ?? ""}`)
      .sort()
      .join("|");
    const carData = (carRes as any)?.data ?? carRes;
    const carSig = Array.isArray(carData)
      ? carData.map((c: any) => String(c.carrier ?? "")).sort().join("|")
      : "";
    return createHash("sha256").update(`${campSig}##${carSig}`).digest("hex");
  } catch {
    return "";
  }
}

function runPopulateScript(): Promise<Record<string, any>> {
  return new Promise((resolve, reject) => {
    const pyBin = process.env.KNOWLEDGE_PYTHON_BIN ?? "python3";
    const mcpPath = process.env.PYTHONPATH ?? path.resolve(process.cwd(), "../mcp-servers");
    execFile(
      pyBin,
      ["-m", "knowledge.populate_scc_graph"],
      {
        env: {
          ...process.env,
          PYTHONPATH: mcpPath,
          NEO4J_BOOTSTRAP_RETRIES: "2",
          NEO4J_BOOTSTRAP_DELAY: "1.0",
        },
        timeout: 60_000,
        maxBuffer: 2 * 1024 * 1024,
      },
      (err, stdout, stderr) => {
        if (err) {
          reject(new Error(stderr?.trim() || err.message));
          return;
        }
        try {
          resolve(JSON.parse(stdout.trim()) as Record<string, any>);
        } catch {
          resolve({ raw_output: stdout.trim() });
        }
      },
    );
  });
}

let inFlight: Promise<KnowledgeSyncStatus> | null = null;
let watchTimer: NodeJS.Timeout | null = null;
let lastDocsFingerprint = "";
let lastCatalogFingerprint = "";

const state: KnowledgeSyncStatus = {
  syncing: false,
  auto_sync_seconds: getAutoSyncSeconds(),
  watched_dirs: getIngestDirs(),
  store_path: getStorePath(),
  documents: 0,
  chunks: 0,
  neo4j_entities: null,
  neo4j_relationships: null,
  last_synced_at: null,
  last_trigger: null,
  last_duration_ms: null,
  last_error: null,
};

export function getKnowledgeSyncStatus(): KnowledgeSyncStatus {
  const counts = readStoreCounts(state.store_path);
  return {
    ...state,
    documents: counts.documents || state.documents,
    chunks: counts.chunks || state.chunks,
  };
}

export async function triggerKnowledgeReindex(trigger = "manual"): Promise<KnowledgeSyncStatus> {
  if (inFlight) return inFlight;
  const started = Date.now();
  state.syncing = true;
  state.last_error = null;

  inFlight = (async () => {
    try {
      const dirs = getIngestDirs();
      state.watched_dirs = dirs;
      const result = await runPopulateScript();
      const local = result.local_store ?? {};
      const graph = result.neo4j_graph ?? {};
      const counts = readStoreCounts(state.store_path);
      state.documents = Number(local.documents ?? counts.documents);
      state.chunks = Number(local.chunks ?? counts.chunks);
      if (typeof graph.entities === "number") state.neo4j_entities = graph.entities;
      if (typeof graph.relationships === "number") state.neo4j_relationships = graph.relationships;
      state.last_synced_at = new Date().toISOString();
      state.last_trigger = trigger;
      state.last_duration_ms = Date.now() - started;
      lastDocsFingerprint = computeDocsFingerprint(dirs);
      lastCatalogFingerprint = await computeLiveCatalogFingerprint();
    } catch (err) {
      state.last_error = err instanceof Error ? err.message : String(err);
      state.last_trigger = trigger;
      state.last_duration_ms = Date.now() - started;
    } finally {
      state.syncing = false;
      inFlight = null;
    }
    return getKnowledgeSyncStatus();
  })();

  return inFlight;
}

export function startKnowledgeAutoSync(): void {
  const intervalSec = getAutoSyncSeconds();
  state.auto_sync_seconds = intervalSec;
  state.watched_dirs = getIngestDirs();
  const counts = readStoreCounts(state.store_path);
  state.documents = counts.documents;
  state.chunks = counts.chunks;
  state.last_synced_at = counts.documents > 0 ? new Date().toISOString() : null;
  state.last_trigger = counts.documents > 0 ? "startup_bootstrap" : null;
  lastDocsFingerprint = computeDocsFingerprint(state.watched_dirs);

  // Capture initial live catalog fingerprint asynchronously
  void computeLiveCatalogFingerprint().then((fp) => {
    lastCatalogFingerprint = fp;
  });

  if (intervalSec <= 0 || watchTimer) return;
  watchTimer = setInterval(async () => {
    if (state.syncing) return;
    try {
      const dirs = getIngestDirs();
      const nextDocsFp = computeDocsFingerprint(dirs);
      const nextCatFp = await computeLiveCatalogFingerprint();
      const docsChanged = Boolean(lastDocsFingerprint && nextDocsFp !== lastDocsFingerprint);
      const catalogChanged = Boolean(lastCatalogFingerprint && nextCatFp && nextCatFp !== lastCatalogFingerprint);
      if (docsChanged || catalogChanged) {
        const reason = docsChanged && catalogChanged ? "auto_watch_docs_and_catalog" : docsChanged ? "auto_watch_docs" : "auto_watch_catalog";
        console.log(`[knowledge-sync] Change detected (${reason}), reindexing corpus & Neo4j...`);
        await triggerKnowledgeReindex(reason);
      }
    } catch (err) {
      console.error("[knowledge-sync] Auto-sync tick failed:", err);
    }
  }, intervalSec * 1000);
  watchTimer.unref?.();
}

export function stopKnowledgeAutoSync(): void {
  if (watchTimer) {
    clearInterval(watchTimer);
    watchTimer = null;
  }
}
