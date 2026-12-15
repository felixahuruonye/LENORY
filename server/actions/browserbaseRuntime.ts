/**
 * Cloud browser adapter for LENORY AI Secure Automation Engine.
 * Provider credentials and remote debugging URLs stay server-side.
 */
import type { BrowserRuntime, BrowserSessionHandle, CreateSessionOptions, LiveViewInfo } from "./browserRuntime";
import { registerSession, markSessionClosed } from "./browserRuntime";
import { buildBrowserSessionBody } from "./browserSessionRequest";

const API_BASE = "https://api.browserbase.com/v1";
const registry = new Map<string, { connectUrl?: string; createdAt: number }>();

function apiKey(): string {
  const value = process.env.BROWSERBASE_API_KEY || "";
  if (value.length < 8) throw new Error("Secure browser service is not configured.");
  return value;
}
function projectId(): string | undefined {
  return process.env.BROWSERBASE_PROJECT_ID || undefined;
}
function safeProviderError(status: number, body?: any): Error {
  const providerDetail = [
    body?.message,
    body?.error_description,
    typeof body?.error === "string" ? body.error : body?.error?.message,
    body?.detail,
  ].filter((value) => typeof value === "string" && value.trim())
    .join(" ")
    .replace(/(api[_-]?key|token|secret|authorization)\s*[:=]\s*[^\s,;]+/gi, "$1=[redacted]")
    .replace(/wss?:\/\/[^\s]+/gi, "[redacted connection]")
    .replace(/https?:\/\/[^\s]+/gi, "[redacted URL]")
    .slice(0, 220);
  const message = status === 429
    ? "LENORY browser capacity is temporarily busy. Please retry shortly."
    : status >= 500
      ? "LENORY browser service is temporarily unavailable."
      : status === 400
        ? "Browser provider rejected the session settings (HTTP 400)" + (providerDetail ? ": " + providerDetail : ". Check the Browserbase project configuration and session settings.")
        : status === 401 || status === 403
          ? "Browser provider authentication or project permission was rejected. Check the server-side Browserbase API key and project access."
          : "Browser provider request failed (HTTP " + status + ")" + (providerDetail ? ": " + providerDetail : ".");
  const error: any = new Error(message);
  error.statusCode = status;
  return error;
}
async function cloudRequest(path: string, init: RequestInit = {}): Promise<any> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      "X-BB-API-Key": apiKey(),
      ...(init.headers || {}),
    },
    signal: init.signal,
  });
  const raw = await response.text();
  let body: any = null;
  try { body = raw ? JSON.parse(raw) : null; } catch { body = null; }
  if (!response.ok) throw safeProviderError(response.status, body);
  return body;
}

export class BrowserbaseRuntime implements BrowserRuntime {
  readonly provider = "browserbase" as const;

  async isAvailable(): Promise<boolean> {
    return (process.env.BROWSERBASE_API_KEY || "").length > 8 && !!projectId();
  }

  async createSession(opts: CreateSessionOptions): Promise<BrowserSessionHandle> {
    const project = projectId();
    const attempt = async (keepAlive: boolean) => {
      const session = await cloudRequest("/sessions", {
        method: "POST",
        body: JSON.stringify(buildBrowserSessionBody({
          projectId: project,
          viewport: opts.viewport,
          keepAlive,
        })),
      });
      return session;
    };
    let session: any;
    try {
      session = await attempt(opts.keepAlive === true);
    } catch (error: any) {
      // Persistent sessions are a project setting. A 400 with keepAlive on is
      // retried once without it so a missing entitlement does not kill browsing.
      if (opts.keepAlive === true && error?.statusCode === 400) {
        console.warn(`[browser] session create HTTP 400 with keepAlive for task=${opts.taskId || "none"}; retrying without keepAlive`);
        session = await attempt(false);
      } else {
        console.warn(`[browser] session create failed status=${error?.statusCode || "?"} task=${opts.taskId || "none"}: ${String(error?.message || "").slice(0, 180)}`);
        throw error;
      }
    }
    const sessionId = String(session?.id || "");
    if (!sessionId) throw new Error("LENORY could not create a browser session.");
    const connectUrl = String(
      session.connectUrl ||
      session.connect_url ||
      `wss://connect.browserbase.com?apiKey=${encodeURIComponent(apiKey())}&sessionId=${encodeURIComponent(sessionId)}`
    );
    const handle: BrowserSessionHandle = {
      provider: this.provider,
      sessionId,
      connectUrl,
      createdAt: session.createdAt || new Date().toISOString(),
      userId: opts.userId,
      taskId: opts.taskId,
    };
    registry.set(sessionId, { connectUrl, createdAt: Date.now() });
    registerSession(handle);
    return handle;
  }

  async getConnectUrl(sessionId: string): Promise<string> {
    const cached = registry.get(sessionId)?.connectUrl;
    if (cached) return cached;
    const detail = await cloudRequest(`/sessions/${encodeURIComponent(sessionId)}`);
    const url = String(detail?.connectUrl || detail?.connect_url || "");
    if (!url) throw new Error("LENORY could not reconnect to the active browser session.");
    registry.set(sessionId, { connectUrl: url, createdAt: Date.now() });
    return url;
  }

  async getLiveView(sessionId: string, _userId: string): Promise<LiveViewInfo> {
    const debug = await cloudRequest(`/sessions/${encodeURIComponent(sessionId)}/debug`);
    const liveViewUrl = String(
      debug?.debuggerFullscreenUrl ||
      debug?.debuggerUrl ||
      debug?.pages?.[0]?.debuggerFullscreenUrl ||
      debug?.pages?.[0]?.debuggerUrl ||
      ""
    );
    if (!liveViewUrl || !/^https:\/\//i.test(liveViewUrl)) {
      throw new Error("LENORY browser preview is not available for this session.");
    }
    return { sessionId, liveViewUrl };
  }

  async closeSession(sessionId: string, _userId: string): Promise<void> {
    const isTerminal = (status: unknown) =>
      ["COMPLETED", "ERROR", "TIMED_OUT"].includes(String(status || "").toUpperCase());
    const waitForTermination = async (): Promise<boolean> => {
      for (let attempt = 0; attempt < 8; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 250));
        try {
          const detail = await cloudRequest(`/sessions/${encodeURIComponent(sessionId)}`);
          if (isTerminal(detail?.status)) return true;
        } catch (error: any) {
          if (error?.statusCode === 404) return true;
        }
      }
      return false;
    };

    let closed = false;
    try {
      const released = await cloudRequest(`/sessions/${encodeURIComponent(sessionId)}`, {
        method: "POST",
        body: JSON.stringify({ projectId: projectId(), status: "REQUEST_RELEASE" }),
      });
      closed = isTerminal(released?.status) || await waitForTermination();
    } catch (releaseError: any) {
      if (releaseError?.statusCode === 404) {
        closed = true;
      } else {
        try {
          await cloudRequest(`/sessions/${encodeURIComponent(sessionId)}`, { method: "DELETE" });
          closed = true;
        } catch (deleteError: any) {
          if (deleteError?.statusCode === 404) closed = true;
        }
      }
    } finally {
      if (closed) {
        registry.delete(sessionId);
        markSessionClosed(sessionId);
      }
    }
    if (!closed) {
      throw new Error("LENORY could not confirm browser session termination. Cleanup will retry automatically.");
    }
  }
}

export const browserbaseRuntime = new BrowserbaseRuntime();
