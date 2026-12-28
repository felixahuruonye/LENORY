import express, { type Request, Response, NextFunction } from "express";
import { startSessionCleanupInterval } from "./actions/sessionCleanup";
import { registerRoutes } from "./routes";
import { setupVite, serveStatic, log } from "./vite";
import { runMigrations } from "./db";
import fs from "fs";
import path from "path";

const app = express();
app.disable("x-powered-by");
// Render terminates TLS at one trusted proxy hop; req.ip then resolves the
// client address without trusting a client-supplied left-most X-Forwarded-For.
app.set("trust proxy", 1);

// Baseline security headers (Phase 1 containment).
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(self), geolocation=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  if (req.secure || req.headers["x-forwarded-proto"] === "https") {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  next();
});

// Configurable exact-origin CORS allowlist (never wildcard *).
const DEFAULT_CORS_ORIGINS = [
  "https://lenory-classroom.vercel.app",
  "http://localhost:3000",
  "http://localhost:5173",
];
const appUrlOrigin = (() => {
  try { return process.env.APP_URL ? new URL(process.env.APP_URL).origin : ""; }
  catch { return ""; }
})();
const envCorsOrigins = (process.env.CORS_ORIGINS || "")
  .split(",")
  .map((o) => o.trim().replace(/\/+$/, ""))
  .filter(Boolean);
const allowedCorsOrigins = new Set(
  [...DEFAULT_CORS_ORIGINS, appUrlOrigin, ...envCorsOrigins].filter(Boolean).map((o) => o.replace(/\/+$/, ""))
);

function isAllowedCorsOrigin(origin: string): boolean {
  const normalized = origin.replace(/\/+$/, "");
  if (allowedCorsOrigins.has(normalized)) return true;
  return false;
}

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin) {
    if (isAllowedCorsOrigin(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Authorization,Content-Type");
      res.setHeader("Access-Control-Max-Age", "86400");
    }
    if (req.method === "OPTIONS") {
      return res.status(204).end();
    }
  } else if (req.method === "OPTIONS") {
    return res.status(204).end();
  }
  next();
});

declare module 'http' {
  interface IncomingMessage {
    rawBody: unknown
  }
}

// Bounded per-process IP rate limits. Render runs one trusted proxy hop (above),
// so req.ip is used instead of trusting a client-provided X-Forwarded-For value.
type RateBucket = { count: number; resetAt: number };
const rateBuckets = new Map<string, RateBucket>();
function createIpRateLimit(scope: string, windowMs: number, max: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.path === "/api/health") return next();
    const ip = req.ip || req.socket.remoteAddress || "unknown";
    const key = `${scope}:${ip}`;
    const now = Date.now();
    let row = rateBuckets.get(key);
    if (!row || now >= row.resetAt) {
      row = { count: 0, resetAt: now + windowMs };
      rateBuckets.set(key, row);
    }
    row.count += 1;
    // Bound memory under high-cardinality source traffic; expired buckets are
    // discarded opportunistically without a background timer.
    if (rateBuckets.size > 50000) {
      for (const [bucketKey, bucket] of rateBuckets) {
        if (now >= bucket.resetAt) rateBuckets.delete(bucketKey);
        if (rateBuckets.size <= 40000) break;
      }
    }
    res.setHeader("RateLimit-Limit", String(max));
    res.setHeader("RateLimit-Remaining", String(Math.max(0, max - row.count)));
    res.setHeader("RateLimit-Reset", String(Math.ceil(row.resetAt / 1000)));
    if (row.count > max) {
      return res.status(429).json({ message: "Too many requests. Try again later." });
    }
    next();
  };
}

// Apply a generous platform-wide ceiling, then a stricter auth/account ceiling.
app.use("/api", createIpRateLimit("api", 60_000, 600));
app.use(["/api/auth", "/api/account-lookup", "/api/check-email"], createIpRateLimit("auth", 15 * 60 * 1000, 60));

app.use(express.json({
  // Gemini's own generateContent API caps total inline request size (all
  // files + text combined, base64-encoded) at 100MB — anything larger has to
  // go through a separate Files-API upload flow, which this app doesn't use
  // yet. 140mb here isn't arbitrary: it's Gemini's 100MB budget plus base64's
  // ~33% inflation plus JSON/multi-file overhead, so a request that's
  // actually valid for Gemini never gets rejected by Express first — but a
  // request that's already too big for Gemini to accept still fails fast
  // here instead of uploading for minutes on mobile data only to be rejected
  // anyway.
  limit: "140mb",
  verify: (req, _res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ extended: false, limit: "140mb" }));

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, any> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      if (capturedJsonResponse) {
        logLine += ` :: ${JSON.stringify(capturedJsonResponse)}`;
      }

      if (logLine.length > 80) {
        logLine = logLine.slice(0, 79) + "…";
      }

      log(logLine);
    }
  });

  next();
});

(async () => {
  console.log("Boot: running migrations check...");
  try {
    await Promise.race([
      runMigrations(),
      new Promise((_, reject) => setTimeout(() => reject(new Error("runMigrations timeout")), 12_000)),
    ]);
  } catch (e: any) {
    console.warn("Boot: migrations skipped/failed:", e?.message || e);
  }
  console.log("Boot: registering routes...");
  const server = await registerRoutes(app);
  console.log("Boot: routes registered");

  const { logAdminError } = await import("./adminTools");

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";
    logAdminError(_req.path || "unknown-route", err);
    if (!res.headersSent) {
      res.status(status).json({ message });
    }
    // Deliberately NOT re-throwing here — a single bad request must never
    // take down the whole server for every other user.
  });

  // Process-level safety net: log and keep running instead of crashing.
  process.on("uncaughtException", (err) => {
    console.error("UNCAUGHT EXCEPTION (server kept running):", err);
    logAdminError("uncaughtException", err);
  });
  process.on("unhandledRejection", (reason) => {
    console.error("UNHANDLED REJECTION (server kept running):", reason);
    logAdminError("unhandledRejection", reason);
  });

  // Link-preview HTML for WhatsApp / Telegram / Facebook crawlers on /shared/:code
  // Must be registered before the SPA static fallback.
  app.get(["/shared/:code", "/notes/shared/:code"], async (req: Request, res: Response, next: NextFunction) => {
    const ua = String(req.headers["user-agent"] || "");
    const isBot = /whatsapp|telegram|facebookexternalhit|facebot|twitterbot|slackbot|linkedinbot|discordbot|preview|bot|crawl|spider/i.test(ua);
    // Always inject OG when ?preview=1 or bot; browsers still get the SPA via next()
    // unless we serve a full page. For bots we return HTML with meta only.
    if (!isBot && req.query.preview !== "1") return next();
    try {
      const { storage } = await import("./storage");
      const code = req.params.code;
      const folder = await storage.getKBFolderByShareCode(code);
      if (!folder) return next();
      const files = await storage.getKBFiles(folder.id);
      const host = req.get("host") || "lenory.app";
      const proto = (req.headers["x-forwarded-proto"] as string) || req.protocol || "https";
      const url = `${proto}://${host}/shared/${code}`;
      const title = `${folder.name || "Notebook"} · LENORY`;
      const description = `Shared notebook on LENORY · ${(files || []).length} topic${(files || []).length === 1 ? "" : "s"}. Open to preview or save to your library.`;
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.send(`<!DOCTYPE html>
<html lang="en"><head>
<meta charset="utf-8"/>
<title>${title.replace(/</g, "")}</title>
<meta name="description" content="${description.replace(/"/g, "'")}"/>
<meta property="og:type" content="website"/>
<meta property="og:site_name" content="LENORY"/>
<meta property="og:title" content="${title.replace(/"/g, "'")}"/>
<meta property="og:description" content="${description.replace(/"/g, "'")}"/>
<meta property="og:url" content="${url}"/>
<meta property="og:image" content="${proto}://${host}/favicon.png"/>
<meta name="twitter:card" content="summary"/>
<meta name="twitter:title" content="${title.replace(/"/g, "'")}"/>
<meta name="twitter:description" content="${description.replace(/"/g, "'")}"/>
<meta http-equiv="refresh" content="0;url=${url}"/>
</head><body>
<p>Shared notebook: <a href="${url}">${(folder.name || "LENORY").replace(/</g, "")}</a></p>
</body></html>`);
    } catch {
      next();
    }
  });

  // Always use static build files if they exist (avoids HMR issues)
  const distPath = path.resolve(import.meta.dirname, "public");
  const hasStaticBuild = fs.existsSync(path.join(distPath, "index.html"));

  if (hasStaticBuild) {
    console.log("✅ Serving static build files from", distPath);
    serveStatic(app);
  } else if (process.env.NODE_ENV === "production") {
    // Never block boot on Vite in production — Render needs a bound PORT quickly.
    console.warn("⚠️ Static build not found at", distPath, "— API-only mode");
    app.get("*", (_req, res) => {
      res.status(503).json({
        message: "Frontend static build missing. API is up.",
        health: "/api/health",
      });
    });
  } else {
    console.log("⚠️ Static build not found, using Vite dev server");
    await setupVite(app, server);
  }

  // Render injects PORT (e.g. 10000). Hardcoding 3000 causes deploy port-scan timeout.
  const port = Number(process.env.PORT) || 3000;
  console.log(`Starting HTTP server on 0.0.0.0:${port} (PORT env=${process.env.PORT || "unset"})`);
  server.listen(port, "0.0.0.0", () => {
    log(`serving on port ${port}`);
    console.log(`✅ LENORY backend listening on 0.0.0.0:${port}`);
    try {
      startSessionCleanupInterval();
      log("actions session cleanup interval started");
    } catch (e) {
      console.warn("[actions-cleanup] failed to start", e);
    }
    // Non-billable startup diagnostic: verify fal credentials and private
    // generated-image storage without generating or charging for an image.
    setTimeout(() => {
      import("./imageStudio").then(({ imageSelfTest }) => {
        imageSelfTest().then((result) => {
          console.log("[image-self-test]", JSON.stringify(result));
        }).catch((error) => {
          console.warn("[image-self-test] failed", error?.message || error);
        });
      }).catch((error) => {
        console.warn("[image-self-test] module load failed", error?.message || error);
      });
    }, 3_000).unref?.();
    // Read-only Paystack balance check: confirms the configured key and mode.
    // It never initializes or charges a transaction.
    setTimeout(() => {
      import("./paystack").then(({ paystackSelfTest }) => {
        paystackSelfTest().then((result) => {
          console.log("[paystack-self-test]", JSON.stringify(result));
        }).catch((error) => {
          console.warn("[paystack-self-test] failed", error?.message || error);
        });
      }).catch((error) => {
        console.warn("[paystack-self-test] module load failed", error?.message || error);
      });
    }, 3_000).unref?.();
    // Warm preferred models a few seconds after boot so the first real chat
    // after deploy doesn't pay cold-start latency. Re-warm every 45 min so
    // long-idle instances stay responsive.
    setTimeout(() => {
      import("./aiRouter").then(({ warmPreferredModels }) => {
        warmPreferredModels().catch(() => {});
        setInterval(() => { warmPreferredModels().catch(() => {}); }, 45 * 60 * 1000).unref?.();
      }).catch(() => {});
    }, 12_000).unref?.();
  });
})();
