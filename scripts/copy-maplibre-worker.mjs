// Copies the MapLibre GL web worker into /public so it can be loaded from a
// stable same-origin URL. Turbopack rewrites `import.meta.url` inside the
// maplibre bundle, which breaks the default worker lookup
// ("Worker failed to load. Check that the worker URL is correct.").
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = resolve(root, "node_modules/maplibre-gl/dist");
const out = resolve(root, "public/vendor/maplibre");
mkdirSync(out, { recursive: true });
const workerSource = readFileSync(
  resolve(dist, "maplibre-gl-worker.mjs"),
  "utf8",
).replace(/\r?\n?\/\/# sourceMappingURL=.*$/m, "");
writeFileSync(resolve(out, "maplibre-gl-worker.mjs"), workerSource, "utf8");
const { version } = JSON.parse(readFileSync(resolve(dist, "../package.json"), "utf8"));
console.log(`[maplibre-worker] copied v${version} -> public/vendor/maplibre`);
