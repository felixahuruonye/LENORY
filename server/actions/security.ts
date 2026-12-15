/**
 * LENORY ACTIONS security helpers.
 * Public URL validation includes direct host checks and DNS resolution to prevent
 * common private-network / metadata SSRF paths. Page request interception rechecks
 * every browser request, including redirects and subresources.
 */
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const BLOCKED_HOST_PATTERNS = [
  /^localhost$/i,
  /\.localhost$/i,
  /\.internal$/i,
  /^127\./,
  /^10\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^192\.168\./,
  /^0\.0\.0\.0$/,
  /^169\.254\./,
  /^metadata\.google\.internal$/i,
];

const RESTRICTED_DESTINATION = /(?:^|[./-])(casino|gambling|betting|sportsbook|poker|wager|porn|explicit-content|adult-content|vape|nicotine|tobacco|alcohol-delivery|liquor-store|firearms?|weapon-store|ammunition)(?:[./-]|$)/i;
const dnsCache = new Map<string, { at: number; blocked: boolean }>();
const DNS_CACHE_MS = 30_000;

function isPrivateAddress(address: string): boolean {
  const ipVersion = isIP(address);
  if (ipVersion === 4) {
    const p = address.split(".").map(Number);
    const [a, b] = p;
    return a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 0 || b === 168)) ||
      (a === 198 && (b === 18 || b === 19));
  }
  if (ipVersion === 6) {
    const value = address.toLowerCase().split("%")[0];
    if (value === "::" || value === "::1" || value.startsWith("fc") ||
        value.startsWith("fd") || /^fe[89ab]/.test(value) ||
        value.startsWith("ff") || value.startsWith("2001:db8:")) return true;
    const mapped = value.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateAddress(mapped[1]);
  }
  return false;
}

/** Returns null if OK, or a user-safe reason if blocked. */
export function assertPublicHttpUrl(raw: string): string | null {
  let url: URL;
  try { url = new URL(raw); } catch { return "Invalid URL"; }
  if (url.username || url.password) return "URLs containing embedded credentials are not permitted.";
  const scheme = url.protocol.replace(":", "").toLowerCase();
  if (scheme !== "http" && scheme !== "https") return "Only public HTTP and HTTPS destinations are permitted.";
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (!host) return "A destination hostname is required.";
  if (RESTRICTED_DESTINATION.test(`${host}${url.pathname}`)) {
    return "LENORY cannot automate this category of age-restricted or potentially harmful service.";
  }
  if (BLOCKED_HOST_PATTERNS.some((pattern) => pattern.test(host))) {
    return "Private or local network destinations are not permitted.";
  }
  if (isIP(host) && isPrivateAddress(host)) {
    return "Private or local network destinations are not permitted.";
  }
  return null;
}

/** DNS-aware check used immediately before each browser request. */
export async function assertPublicHttpUrlResolved(raw: string): Promise<string | null> {
  const basic = assertPublicHttpUrl(raw);
  if (basic) return basic;
  let host: string;
  try { host = new URL(raw).hostname.replace(/^\[|\]$/g, "").toLowerCase(); }
  catch { return "Invalid URL"; }
  if (isIP(host)) return null;

  const cached = dnsCache.get(host);
  let blocked: boolean;
  if (cached && Date.now() - cached.at < DNS_CACHE_MS) {
    blocked = cached.blocked;
  } else {
    try {
      const records = await lookup(host, { all: true, verbatim: true });
      blocked = !records.length || records.some((record) => isPrivateAddress(record.address));
    } catch {
      blocked = true;
    }
    dnsCache.set(host, { at: Date.now(), blocked });
  }
  return blocked ? "The destination resolves to a private or unavailable network and is not permitted." : null;
}

/**
 * Document navigations stay strict. Subresources are blocked only for private,
 * local, or disallowed hosts — a DNS miss must not abort CDN/script requests,
 * or login forms never render and email fields cannot be found.
 */
export async function browserRequestDecision(raw: string, resourceType: string): Promise<"allow" | "block"> {
  const basic = assertPublicHttpUrl(raw);
  if (basic) return "block";
  const strict = resourceType === "document" || resourceType === "navigation";
  let host = "";
  try { host = new URL(raw).hostname.replace(/^\[|\]$/g, "").toLowerCase(); } catch { return "block"; }
  if (isIP(host)) return "allow";
  try {
    const records = await lookup(host, { all: true, verbatim: true });
    if (!records.length || records.some((record) => isPrivateAddress(record.address))) return "block";
    return "allow";
  } catch {
    return strict ? "block" : "allow";
  }
}

export function isUrlAllowed(raw: string): boolean {
  return assertPublicHttpUrl(raw) === null;
}

/** Default max steps / timeouts for a single browser task */
export const BROWSER_LIMITS = {
  maxPages: 8,
  navigationTimeoutMs: 30_000,
  taskTimeoutMs: 120_000,
  maxScreenshotBytes: 4 * 1024 * 1024,
};
