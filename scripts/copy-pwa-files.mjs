import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const dist = join(root, "dist");
const isPwaFile = (name) => name === "sw.js" || /^workbox-.*\.js$/.test(name);

// Keep this version in sync with cacheId and cacheName values in vite.config.ts.
const PWA_CACHE_VERSION = "v4";
const CACHE_NAMES = ["pi-pages", "pi-assets", "pi-fonts"].map((name) => `${name}-${PWA_CACHE_VERSION}`);

if (!existsSync(dist)) {
  console.error("[pwa-copy] dist folder not found");
  process.exit(1);
}

const files = readdirSync(dist).filter(isPwaFile);
if (!files.some((name) => name === "sw.js")) {
  console.error("[pwa-copy] dist/sw.js was not generated");
  process.exit(1);
}

const serviceWorker = readFileSync(join(dist, "sw.js"), "utf8");
const missingCaches = CACHE_NAMES.filter((name) => !serviceWorker.includes(name));
if (missingCaches.length > 0) {
  console.error(`[pwa-copy] dist/sw.js is missing cache names: ${missingCaches.join(", ")}`);
  process.exit(1);
}
console.log(`[pwa-copy] service worker cache version ${PWA_CACHE_VERSION} (${CACHE_NAMES.join(", ")})`);

/** Copies the generated service worker files into a folder, removing stale Workbox files first. */
function publish(target) {
  mkdirSync(target, { recursive: true });
  for (const name of readdirSync(target)) {
    if (isPwaFile(name)) rmSync(join(target, name), { force: true });
  }
  for (const name of files) copyFileSync(join(dist, name), join(target, name));
  console.log(`[pwa-copy] copied ${files.join(", ")} -> ${target}`);
}

// Vercel serves the Nitro build output, so the service worker must live in static/.
const vercelOutput = join(root, ".vercel", "output");
const vercelStatic = join(vercelOutput, "static");
if (existsSync(vercelOutput)) {
  publish(vercelStatic);
  // Give the serverless function 60s so long 2,400-token Pi replies finish completely.
  const functionsDir = join(vercelOutput, "functions");
  if (existsSync(functionsDir)) {
    for (const name of readdirSync(functionsDir)) {
      const configPath = join(functionsDir, name, ".vc-config.json");
      if (!existsSync(configPath)) continue;
      const config = JSON.parse(readFileSync(configPath, "utf8"));
      config.maxDuration = 60;
      writeFileSync(configPath, JSON.stringify(config, null, 2));
      console.log(`[pwa-copy] set maxDuration 60 on ${name}`);
    }
  }
}

// Also keep public/ in sync for local previews and other hosts.
publish(join(root, "public"));
