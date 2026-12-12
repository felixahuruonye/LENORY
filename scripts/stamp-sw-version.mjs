// Stamp the service worker cache version and inject Vite's production
// entry assets so a fresh PWA installation can render its UI offline.
import { readFileSync, writeFileSync, existsSync } from "fs";
import { fileURLToPath } from "url";
import path from "path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, "..", "dist", "public");
const swPath = path.join(publicDir, "sw.js");
const htmlPath = path.join(publicDir, "index.html");

if (!existsSync(swPath) || !existsSync(htmlPath)) {
  throw new Error("[stamp-sw-version] Production index.html or sw.js is missing; refusing to publish an incomplete offline worker.");
}

const html = readFileSync(htmlPath, "utf8");
const assetMatches = [...html.matchAll(/(?:src|href)=["']([^"']+)["']/g)]
  .map((match) => match[1])
  .filter((asset) => asset.startsWith("/assets/") && /\.(?:js|css)(?:\?|$)/i.test(asset));
const appAssets = [...new Set(assetMatches)];

if (appAssets.length === 0) {
  throw new Error("[stamp-sw-version] No built JS/CSS entry assets were found in dist/public/index.html.");
}

const version = new Date().toISOString().replace(/[:.]/g, "-");
let sw = readFileSync(swPath, "utf8");

if (!sw.includes("__BUILD_VERSION__") || !sw.includes("__PRECACHE_ASSETS__")) {
  throw new Error("[stamp-sw-version] Required service-worker build placeholders are missing.");
}

sw = sw
  .replaceAll("__BUILD_VERSION__", version)
  .replace("__PRECACHE_ASSETS__", JSON.stringify(appAssets));

writeFileSync(swPath, sw);
console.log(`[stamp-sw-version] Cache: lenory-cache-${version}`);
console.log(`[stamp-sw-version] Pre-cached ${appAssets.length} Vite entry asset(s): ${appAssets.join(", ")}`);
