/**
 * Provider-independent browser runtime contract for LENORY AI Secure Automation Engine.
 * Connection credentials are backend-only and must never be returned to clients.
 */
export type BrowserProvider = "browserbase" | "local";

export interface CreateSessionOptions {
  userId: string;
  taskId?: string;
  viewport?: { width: number; height: number };
  keepAlive?: boolean;
}

export interface BrowserSessionHandle {
  provider: BrowserProvider;
  sessionId: string;
  /** Internal-only remote debugging endpoint. Never serialize to API responses. */
  connectUrl?: string;
  createdAt: string;
  userId: string;
  taskId?: string;
}

/** Backwards-compatible name used by the cloud runtime adapter. */
export type BrowserSessionInfo = BrowserSessionHandle;

export interface LiveViewInfo {
  sessionId: string;
  /** Short-lived preview URL scoped to the task owner. */
  liveViewUrl: string;
  debuggerUrl?: string;
  pages?: { url?: string; debuggerFullscreenUrl?: string }[];
}

export interface BrowserRuntime {
  readonly provider: BrowserProvider;
  isAvailable(): Promise<boolean>;
  createSession(opts: CreateSessionOptions): Promise<BrowserSessionHandle>;
  getConnectUrl(sessionId: string): Promise<string>;
  getLiveView(sessionId: string, userId: string): Promise<LiveViewInfo>;
  closeSession(sessionId: string, userId: string): Promise<void>;
}

const sessionRegistry = new Map<string, BrowserSessionHandle & { closed?: boolean }>();

export function registerSession(handle: BrowserSessionHandle): void {
  sessionRegistry.set(handle.sessionId, { ...handle, closed: false });
}
export function getRegisteredSession(sessionId: string): BrowserSessionHandle | null {
  const session = sessionRegistry.get(sessionId);
  return !session || session.closed ? null : session;
}
export function markSessionClosed(sessionId: string): void {
  const session = sessionRegistry.get(sessionId);
  if (session) session.closed = true;
}
export function listRegisteredSessionsForUser(userId: string): BrowserSessionHandle[] {
  return [...sessionRegistry.values()].filter((session) => session.userId === userId && !session.closed);
}
export function getRuntimeProviderName(): BrowserProvider {
  return (process.env.BROWSER_RUNTIME || "browserbase").toLowerCase() === "local" ? "local" : "browserbase";
}
