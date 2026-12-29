import { createServer } from "node:http";
import { WebSocket, WebSocketServer } from "ws";

export interface LiveAiTicketIdentity {
  userId: string;
}

export interface LiveAiFluxProxyOptions {
  verifyTicket: (ticket: string) => LiveAiTicketIdentity | null;
  authorizeSession: (userId: string, sessionId: string) => Promise<boolean>;
}

const MAX_CLIENT_PAYLOAD_BYTES = 32 * 1024;
const MAX_SESSION_MS = 30 * 60 * 1000;
const ALLOWED_YARN_VOICES = new Set([
  "idera", "emma", "zainab", "osagie", "wura", "jude", "chinenye", "tayo",
  "regina", "femi", "adaora", "umar", "mary", "nonso", "remi", "adam",
]);

/** Flux requires raw signed 16-bit PCM and the v2 WebSocket endpoint. */
export function buildDeepgramFluxUrl(eotTimeoutMs = 3500): string {
  const safeTimeout = Number.isSafeInteger(eotTimeoutMs)
    ? Math.max(500, Math.min(60000, eotTimeoutMs))
    : 3500;
  const url = new URL("wss://api.deepgram.com/v2/listen");
  url.searchParams.set("model", "flux-general-en");
  url.searchParams.set("encoding", "linear16");
  url.searchParams.set("sample_rate", "16000");
  url.searchParams.set("eot_threshold", "0.7");
  url.searchParams.set("eot_timeout_ms", String(safeTimeout));
  // EagerEndOfTurn stays disabled in V1 so an unfinished thought does not
  // start and charge a second model generation that may need to be cancelled.
  return url.toString();
}

/** YarnGPT voice identifiers are case-insensitive in the UI, but sent lower-case. */
export function normalizeYarnGptVoice(value: unknown): string {
  const voice = typeof value === "string" ? value.trim().toLowerCase() : "";
  return ALLOWED_YARN_VOICES.has(voice) ? voice : "idera";
}

function closeSocket(socket: WebSocket | null | undefined, code = 1000, reason = "Session ended") {
  if (!socket || socket.readyState === WebSocket.CLOSED || socket.readyState === WebSocket.CLOSING) return;
  try { socket.close(code, reason.slice(0, 120)); } catch {}
}

/**
 * Proxies browser microphone PCM to Deepgram. The permanent Deepgram API key
 * remains on the server; the browser only receives the LENORY single-use
 * WebSocket ticket, never a provider credential.
 */
export function attachLiveAiFluxProxy(
  server: ReturnType<typeof createServer>,
  options: LiveAiFluxProxyOptions,
): WebSocketServer {
  const wss = new WebSocketServer({
    server,
    path: "/ws/live-ai-flux",
    maxPayload: MAX_CLIENT_PAYLOAD_BYTES,
    perMessageDeflate: false,
  });
  const activeByUser = new Map<string, WebSocket>();

  wss.on("connection", (client, request) => {
    const url = new URL(request.url || "", `http://${request.headers.host || "localhost"}`);
    const ticket = url.searchParams.get("ticket") || "";
    const sessionId = (url.searchParams.get("sessionId") || "").trim();
    const identity = options.verifyTicket(ticket);

    if (!identity?.userId || !sessionId) {
      closeSocket(client, 4401, "Unauthorized");
      return;
    }

    void (async () => {
      let upstream: WebSocket | null = null;
      let heartbeat: ReturnType<typeof setInterval> | null = null;
      let sessionLimit: ReturnType<typeof setTimeout> | null = null;
      const cleanup = () => {
        if (heartbeat) clearInterval(heartbeat);
        if (sessionLimit) clearTimeout(sessionLimit);
        if (activeByUser.get(identity.userId) === client) activeByUser.delete(identity.userId);
        closeSocket(upstream);
      };

      client.once("close", cleanup);
      client.once("error", cleanup);

      try {
        const authorized = await options.authorizeSession(identity.userId, sessionId);
        if (!authorized || client.readyState !== WebSocket.OPEN) {
          closeSocket(client, 4403, "Voice session not found");
          cleanup();
          return;
        }

        const apiKey = process.env.DEEPGRAM_API_KEY;
        if (!apiKey) {
          try { client.send(JSON.stringify({ type: "error", code: "DEEPGRAM_NOT_CONFIGURED", message: "Live speech recognition is not configured yet." })); } catch {}
          closeSocket(client, 1011, "Speech provider unavailable");
          cleanup();
          return;
        }

        const existing = activeByUser.get(identity.userId);
        if (existing && existing !== client && existing.readyState === WebSocket.OPEN) {
          try { existing.send(JSON.stringify({ type: "error", code: "VOICE_SESSION_REPLACED", message: "A newer voice connection replaced this one." })); } catch {}
          closeSocket(existing, 4009, "Voice connection replaced");
        }
        activeByUser.set(identity.userId, client);

        upstream = new WebSocket(buildDeepgramFluxUrl(), {
          headers: { Authorization: `Token ${apiKey}` },
          handshakeTimeout: 12_000,
          perMessageDeflate: false,
          maxPayload: MAX_CLIENT_PAYLOAD_BYTES,
        });

        upstream.once("open", () => {
          if (client.readyState !== WebSocket.OPEN) {
            closeSocket(upstream);
            return;
          }
          client.send(JSON.stringify({ type: "ready", provider: "deepgram-flux" }));
          // Flux v2 uses WebSocket control-frame pings during long pauses.
          // Do not send v1 KeepAlive text messages to /v2/listen.
          heartbeat = setInterval(() => {
            if (upstream?.readyState === WebSocket.OPEN) {
              try { upstream.ping(); } catch {}
            }
          }, 15_000);
          sessionLimit = setTimeout(() => {
            try { client.send(JSON.stringify({ type: "error", code: "VOICE_SESSION_LIMIT", message: "This voice session has reached its time limit. Start a new session to continue." })); } catch {}
            closeSocket(client, 4008, "Voice session time limit reached");
            cleanup();
          }, MAX_SESSION_MS);
        });

        upstream.on("message", (data, isBinary) => {
          if (client.readyState !== WebSocket.OPEN) return;
          try { client.send(data, { binary: isBinary }); } catch { cleanup(); }
        });

        upstream.once("error", (error) => {
          console.warn("[live-ai-flux] Deepgram connection error:", String(error?.message || error).slice(0, 160));
          if (client.readyState === WebSocket.OPEN) {
            try { client.send(JSON.stringify({ type: "error", code: "DEEPGRAM_CONNECTION_FAILED", message: "Could not connect to live speech recognition. Please try again." })); } catch {}
          }
          closeSocket(client, 1011, "Speech recognition connection failed");
          cleanup();
        });

        upstream.once("close", (code) => {
          if (client.readyState === WebSocket.OPEN) {
            try { client.send(JSON.stringify({ type: "provider_closed", code })); } catch {}
            closeSocket(client, 1011, "Speech recognition disconnected");
          }
          cleanup();
        });

        client.on("message", (data, isBinary) => {
          if (!upstream || upstream.readyState !== WebSocket.OPEN) return;
          // Only forward binary PCM and the limited Flux control messages used
          // by the client. Arbitrary JSON is not forwarded to the provider.
          if (isBinary) {
            if (Buffer.isBuffer(data) && data.length > 0 && data.length <= MAX_CLIENT_PAYLOAD_BYTES) {
              try { upstream.send(data, { binary: true }); } catch { cleanup(); }
            }
            return;
          }
          try {
            const control = JSON.parse(data.toString());
            if (control?.type === "KeepAlive" || control?.type === "ForceEndTurn" || control?.type === "CloseStream") {
              upstream.send(JSON.stringify({ type: control.type }));
            }
          } catch {
            // Ignore malformed client control messages; audio relay remains open.
          }
        });
      } catch (error: any) {
        console.warn("[live-ai-flux] Session setup failed:", String(error?.message || error).slice(0, 160));
        if (client.readyState === WebSocket.OPEN) {
          try { client.send(JSON.stringify({ type: "error", code: "VOICE_SESSION_SETUP_FAILED", message: "Could not start live voice. Please try again." })); } catch {}
        }
        closeSocket(client, 1011, "Voice session setup failed");
        cleanup();
      }
    })();
  });

  wss.on("close", () => {
    for (const socket of activeByUser.values()) closeSocket(socket);
    activeByUser.clear();
  });

  return wss;
}
