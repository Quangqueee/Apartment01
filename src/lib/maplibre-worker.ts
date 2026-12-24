/**
 * MapLibre GL v6 resolves its worker from `import.meta.url`, which Turbopack
 * rewrites to a non-http URL -> "Worker failed to load". We serve the worker
 * from /public (copied by scripts/copy-maplibre-worker.mjs) and pin its URL.
 */
export const MAPLIBRE_WORKER_URL = "/vendor/maplibre/maplibre-gl-worker.mjs";

interface WorkerConfigurable {
  setWorkerUrl?: (url: string) => void;
  getWorkerUrl?: () => string;
}

export function configureMapLibreWorker(mod: WorkerConfigurable): void {
  if (typeof window === "undefined") return;
  try {
    const targetUrl = new URL(MAPLIBRE_WORKER_URL, window.location.origin).href;
    if (mod.getWorkerUrl?.() !== targetUrl) {
      mod.setWorkerUrl?.(targetUrl);
    }
  } catch {
    // Keep library default; the caller's fallback path handles failures.
  }
}

/** True for errors caused by the worker/WebGL stack failing (not a flaky tile). */
export function isMapLibreWorkerError(err: unknown): boolean {
  const msg = String(
    (err && typeof err === "object" && (err as { message?: unknown }).message) ||
      err ||
      "",
  ).toLowerCase();
  return (
    msg.includes("worker failed to load") ||
    msg.includes("worker url") ||
    msg.includes("failed to fetch worker") ||
    msg.includes("failed to construct 'worker'")
  );
}
