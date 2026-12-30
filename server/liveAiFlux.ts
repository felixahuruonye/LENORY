import { WebSocket, WebSocketServer } from "ws";
import { resolveNigerianVoiceId } from "../shared/voiceCatalog";

export interface LiveAiTicketIdentity { userId: string; }
export interface LiveAiTtsProxyOptions {
  verifyTicket: (ticket: string) => LiveAiTicketIdentity | null;
  authorizeSession: (userId: string, sessionId: string) => Promise<boolean>;
}

function closeSocket(socket: WebSocket | null | undefined, code = 1000, reason = "Session ended") {
  if (!socket || socket.readyState === WebSocket.CLOSED || socket.readyState === WebSocket.CLOSING) return;
  try { socket.close(code, reason.slice(0, 120)); } catch {}
}

/** Deepgram is retained only as the streamed TTS output provider; STT is Groq Whisper. */
export function attachLiveAiTtsProxy(options: LiveAiTtsProxyOptions): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024, perMessageDeflate: false });
  const activeByUser = new Map<string, WebSocket>();

  wss.on("connection", (client, request) => {
    const url = new URL(request.url || "", `http://${request.headers.host || "localhost"}`);
    const ticket = url.searchParams.get("ticket") || "";
    const sessionId = (url.searchParams.get("sessionId") || "").trim();
    const voice = resolveNigerianVoiceId(url.searchParams.get("voice"));
    const startedAt = Date.now();
    const identity = options.verifyTicket(ticket);
    if (!identity?.userId || !sessionId) { closeSocket(client, 4401, "Unauthorized"); return; }

    void (async () => {
      let upstream: WebSocket | null = null;
      let heartbeat: ReturnType<typeof setInterval> | null = null;
      let sessionLimit: ReturnType<typeof setTimeout> | null = null;
      const key = String(identity.userId) + ":tts";
      const cleanup = () => {
        if (heartbeat) clearInterval(heartbeat);
        if (sessionLimit) clearTimeout(sessionLimit);
        if (activeByUser.get(key) === client) activeByUser.delete(key);
        closeSocket(upstream);
      };
      client.once("close", cleanup);
      client.once("error", cleanup);
      try {
        const authorized = await options.authorizeSession(identity.userId, sessionId);
        if (!authorized || client.readyState !== WebSocket.OPEN) { closeSocket(client, 4403, "Voice session not found"); cleanup(); return; }
        const apiKey = process.env.DEEPGRAM_API_KEY;
        if (!apiKey) {
          try { client.send(JSON.stringify({ type: "error", code: "DEEPGRAM_TTS_NOT_CONFIGURED", message: "Live AI speech output is not configured yet." })); } catch {}
          closeSocket(client, 1011, "Speech output unavailable"); cleanup(); return;
        }
        const existing = activeByUser.get(key);
        if (existing && existing !== client && existing.readyState === WebSocket.OPEN) {
          try { existing.send(JSON.stringify({ type: "error", code: "VOICE_SESSION_REPLACED", message: "A newer voice connection replaced this one." })); } catch {}
          closeSocket(existing, 4009, "Voice connection replaced");
        }
        activeByUser.set(key, client);
        const target = new URL("wss://api.deepgram.com/v2/speak");
        target.searchParams.set("model", voice);
        target.searchParams.set("encoding", "linear16");
        target.searchParams.set("sample_rate", "24000");
        target.searchParams.set("normalize_volume", "true");
        upstream = new WebSocket(target.toString(), {
          headers: { Authorization: `Token ${apiKey}` },
          handshakeTimeout: 12_000,
          perMessageDeflate: false,
          maxPayload: 32 * 1024,
        });
        upstream.once("open", () => {
          console.info(`[live-ai-tts] upstream ready connect_ms=${Date.now() - startedAt}`);
          if (client.readyState !== WebSocket.OPEN) { closeSocket(upstream); return; }
          client.send(JSON.stringify({ type: "ready", provider: "deepgram-flux-tts" }));
          heartbeat = setInterval(() => { if (upstream?.readyState === WebSocket.OPEN) { try { upstream.ping(); } catch {} } }, 15_000);
          sessionLimit = setTimeout(() => {
            try { client.send(JSON.stringify({ type: "error", code: "VOICE_SESSION_LIMIT", message: "This voice session has reached its time limit. Start a new session to continue." })); } catch {}
            closeSocket(client, 4008, "Voice session time limit reached"); cleanup();
          }, 30 * 60 * 1000);
        });
        upstream.on("message", (data, isBinary) => {
          if (client.readyState === WebSocket.OPEN) { try { client.send(data, { binary: isBinary }); } catch { cleanup(); } }
        });
        upstream.once("error", (error) => {
          console.warn("[live-ai-tts] Deepgram output error:", String(error?.message || error).slice(0, 160));
          if (client.readyState === WebSocket.OPEN) {
            try { client.send(JSON.stringify({ type: "error", code: "DEEPGRAM_TTS_FAILED", message: "Could not connect to live speech output. Please try again." })); } catch {}
          }
          closeSocket(client, 1011, "Speech output failed"); cleanup();
        });
        upstream.once("close", (code, reason) => {
          console.info(`[live-ai-tts] upstream closed code=${code} reason=${String(reason || "").slice(0, 80)}`);
          if (client.readyState === WebSocket.OPEN) {
            try { client.send(JSON.stringify({ type: "provider_closed", code })); } catch {}
            closeSocket(client, 1011, "Speech output disconnected");
          }
          cleanup();
        });
        client.on("message", (data, isBinary) => {
          if (!upstream || upstream.readyState !== WebSocket.OPEN || isBinary) return;
          try {
            const control = JSON.parse(data.toString());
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
          } catch { /* Ignore malformed TTS controls. */ }
        });
      } catch (error: any) {
        console.warn("[live-ai-tts] Session setup failed:", String(error?.message || error).slice(0, 160));
        if (client.readyState === WebSocket.OPEN) {
          try { client.send(JSON.stringify({ type: "error", code: "VOICE_SESSION_SETUP_FAILED", message: "Could not start live speech output. Please try again." })); } catch {}
        }
        closeSocket(client, 1011, "Speech output setup failed"); cleanup();
      }
    })();
  });
  wss.on("close", () => { for (const socket of activeByUser.values()) closeSocket(socket); activeByUser.clear(); });
  return wss;
}
