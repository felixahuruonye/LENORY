import { WebSocket, WebSocketServer } from "ws";
import { resolveNigerianVoiceId } from "../shared/voiceCatalog";

export interface LiveAiTicketIdentity {
  userId: string;
}

export interface LiveAiFluxProxyOptions {
  verifyTicket: (ticket: string) => LiveAiTicketIdentity | null;
  authorizeSession: (userId: string, sessionId: string) => Promise<boolean>;
}

const MAX_CLIENT_PAYLOAD_BYTES = 32 * 1024;
const MAX_SESSION_MS = 30 * 60 * 1000;
/** Flux requires raw signed 16-bit PCM and the v2 WebSocket endpoint. */
export function buildDeepgramFluxUrl(eotTimeoutMs = 1800): string {
  const safeTimeout = Number.isSafeInteger(eotTimeoutMs)
    ? Math.max(500, Math.min(60000, eotTimeoutMs))
    : 1800;
  const url = new URL("wss://api.deepgram.com/v2/listen");
  url.searchParams.set("model", "flux-general-en");
  url.searchParams.set("encoding", "linear16");
  url.searchParams.set("sample_rate", "16000");
  url.searchParams.set("eager_eot_threshold", "0.45");
  url.searchParams.set("eot_threshold", "0.7");
  url.searchParams.set("eot_timeout_ms", String(Math.max(500, Math.min(1500, safeTimeout))));
  // A shorter end-of-turn window reduces conversational dead air while
  // retaining a small pause for people who speak in complete thoughts.
  return url.toString();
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
  options: LiveAiFluxProxyOptions,
): WebSocketServer {
  // Use noServer so this endpoint can share the HTTP server with the app's
  // other WebSocket endpoints. A single upgrade dispatcher selects the path.
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_CLIENT_PAYLOAD_BYTES,
    perMessageDeflate: false,
  });
  const activeByUser = new Map<string, WebSocket>();

  wss.on("connection", (client, request) => {
    const url = new URL(request.url || "", `http://${request.headers.host || "localhost"}`);
    const ticket = url.searchParams.get("ticket") || "";
    const sessionId = (url.searchParams.get("sessionId") || "").trim();
    const mode = url.searchParams.get("mode") === "tts" ? "tts" : "stt";
    const voice = resolveNigerianVoiceId(url.searchParams.get("voice"));
    const connectionStartedAt = Date.now();
    const identity = options.verifyTicket(ticket);
    const connectionKey = identity?.userId ? String(identity.userId) + ":" + mode : "";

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
        if (activeByUser.get(connectionKey) === client) activeByUser.delete(connectionKey);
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

        const existing = activeByUser.get(connectionKey);
        if (existing && existing !== client && existing.readyState === WebSocket.OPEN) {
          try { existing.send(JSON.stringify({ type: "error", code: "VOICE_SESSION_REPLACED", message: "A newer voice connection replaced this one." })); } catch {}
          closeSocket(existing, 4009, "Voice connection replaced");
        }
        activeByUser.set(connectionKey, client);

        const upstreamUrl = mode === "tts" ? (() => { const target = new URL("wss://api.deepgram.com/v2/speak"); target.searchParams.set("model", voice); target.searchParams.set("encoding", "linear16"); target.searchParams.set("sample_rate", "24000"); target.searchParams.set("normalize_volume", "true"); return target.toString(); })() : buildDeepgramFluxUrl();
        upstream = new WebSocket(upstreamUrl, {
          headers: { Authorization: `Token ${apiKey}` },
          handshakeTimeout: 12_000,
          perMessageDeflate: false,
          maxPayload: MAX_CLIENT_PAYLOAD_BYTES,
        });

        upstream.once("open", () => {
          console.info(`[live-ai-flux] upstream ready mode=${mode} connect_ms=${Date.now() - connectionStartedAt}`);
          if (client.readyState !== WebSocket.OPEN) {
            closeSocket(upstream);
            return;
          }
          client.send(JSON.stringify({ type: "ready", provider: mode === "tts" ? "deepgram-flux-tts" : "deepgram-flux-stt" }));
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
          console.warn(`[live-ai-flux] Deepgram error mode=${mode} after_ms=${Date.now() - connectionStartedAt}:`, String(error?.message || error).slice(0, 160));
          if (client.readyState === WebSocket.OPEN) {
            try { client.send(JSON.stringify({ type: "error", code: "DEEPGRAM_CONNECTION_FAILED", message: "Could not connect to live speech recognition. Please try again." })); } catch {}
          }
          closeSocket(client, 1011, "Speech recognition connection failed");
          cleanup();
        });

        upstream.once("close", (code, reason) => {
          console.info(`[live-ai-flux] upstream closed mode=${mode} code=${code} reason=${String(reason || "").slice(0, 80)}`);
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
            if (mode === "tts") {
              if (control?.type === "Speak") {
                const text = String(control.text || "").trim();
                if (text && text.length <= 8000) upstream.send(JSON.stringify({ type: "Speak", text }));
              } else if (["Flush", "Interrupt", "Close"].includes(control?.type)) {
                const message: any = { type: control.type };
                if (control.type === "Interrupt" && Number.isFinite(control?.playback_offset?.value)) {
                  message.playback_offset = { type: "time_ms", value: Math.max(0, Math.floor(control.playback_offset.value)) };
                }
                upstream.send(JSON.stringify(message));
              }
            } else if (["KeepAlive", "ForceEndTurn", "CloseStream"].includes(control?.type)) {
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
