// Stamp the service worker cache version and include every production
// route chunk so pages opened for the first time can still load offline.
import { readFileSync, writeFileSync, existsSync } from "fs";
import { fileURLToPath } from "url";
import path from "path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, "..", "dist", "public");
const swPath = path.join(publicDir, "sw.js");
const htmlPath = path.join(publicDir, "index.html");
const manifestPath = path.join(publicDir, ".vite", "manifest.json");

if (!existsSync(swPath) || !existsSync(htmlPath) || !existsSync(manifestPath)) {
  throw new Error("[stamp-sw-version] Production index.html, sw.js, or Vite manifest is missing; refusing to publish an incomplete offline worker.");
}

const html = readFileSync(htmlPath, "utf8");
const htmlAssets = [...html.matchAll(/(?:src|href)=["']([^"']+)["']/g)]
  .map((match) => match[1])
  .filter((asset) => asset.startsWith("/assets/"));

const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const manifestAssets = [];
const allowedAsset = /\.(?:js|mjs|css|woff2?|ttf|otf|svg|png|jpe?g|webp|avif|gif)$/i;

for (const entry of Object.values(manifest)) {
  if (!entry || typeof entry !== "object") continue;
  const record = entry;
  if (typeof record.file === "string") manifestAssets.push(record.file);
  if (Array.isArray(record.css)) manifestAssets.push(...record.css);
  if (Array.isArray(record.assets)) manifestAssets.push(...record.assets);
}

const candidates = [...htmlAssets, ...manifestAssets]
  .filter((asset) => typeof asset === "string")
  .map((asset) => asset.startsWith("/") ? asset : `/${asset}`)
  .filter((asset) => asset.startsWith("/assets/") && allowedAsset.test(asset))
  .filter((asset) => existsSync(path.join(publicDir, asset.replace(/^\//, ""))));
const appAssets = [...new Set(candidates)];

if (!appAssets.some((asset) => /\.(?:js|mjs)$/i.test(asset))) {
  throw new Error("[stamp-sw-version] No built JavaScript assets were found; refusing to publish an incomplete offline worker.");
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
console.log(`[stamp-sw-version] Pre-cached ${appAssets.length} route and static assets.`);
