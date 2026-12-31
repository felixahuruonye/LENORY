import { WebSocket, WebSocketServer } from "ws";
import type { LiveAiTtsProxyOptions } from "./liveAiFlux";

export function buildFluxSttUrl(): string {
  const url = new URL("wss://api.deepgram.com/v2/listen");
  url.searchParams.set("model", process.env.DEEPGRAM_STT_MODEL || "flux-general-en-v1.5");
  url.searchParams.set("encoding", "linear16");
  url.searchParams.set("sample_rate", "16000");
  url.searchParams.set("eager_eot_threshold", "0.5");
  url.searchParams.set("eot_threshold", "0.7");
  url.searchParams.set("eot_timeout_ms", "5000");
  for (const term of ["LENORY", "JAMB", "WAEC", "NECO", "NABTEB"]) url.searchParams.append("keyterm", term);
  return url.toString();
}

/** Browser audio -> Deepgram Flux STT. The API key stays on the server. */
export function attachLiveAiSttProxy(options: LiveAiTtsProxyOptions): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024, perMessageDeflate: false });
  wss.on("connection", async (client, request) => {
    const url = new URL(request.url || "", "http://localhost");
    const identity = options.verifyTicket(url.searchParams.get("ticket") || "");
    const sessionId = url.searchParams.get("sessionId") || "";
    client.on("error", () => {});
    if (!identity?.userId || !sessionId) return client.close(4401, "Unauthorized");
    const allowed = await options.authorizeSession(identity.userId, sessionId).catch(() => false);
    const apiKey = process.env.DEEPGRAM_API_KEY;
    if (!allowed || !apiKey || client.readyState !== WebSocket.OPEN) return client.close(4403, "Voice session unavailable");
    const upstream = new WebSocket(buildFluxSttUrl(), { headers: { Authorization: `Token ${apiKey}` }, handshakeTimeout: 12000 });
    const limit = setTimeout(() => client.close(4008, "Time limit"), 30 * 60 * 1000);
    let bytes = 0;
    let peak = 0;
    const stats = () => `audio_bytes=${bytes} peak=${peak}`;
    const report = setInterval(() => console.info(`[live-ai-stt] ${stats()}`), 5000);
    upstream.on("open", () => { console.info("[live-ai-stt] upstream ready"); client.send(JSON.stringify({ type: "ready" })); });
    upstream.on("message", (data) => {
      try {
        const m = JSON.parse(data.toString());
        // Event names only, never the student's words.
        if (m.type !== "TurnInfo" || m.event !== "Update") console.info(`[live-ai-stt] ${m.type} ${m.event || m.code || ""}`);
      } catch {}
      if (client.readyState === WebSocket.OPEN) client.send(data.toString());
    });
    upstream.on("error", (e) => console.warn("[live-ai-stt]", e.message.slice(0, 160)));
    upstream.on("close", (code) => console.info(`[live-ai-stt] upstream closed code=${code} ${stats()}`));
    upstream.on("close", () => client.close(1011, "Speech recognition closed"));
    client.on("message", (data, isBinary) => {
      if (!isBinary || upstream.readyState !== WebSocket.OPEN) return;
      const frame = data as Buffer;
      bytes += frame.length;
      for (let i = 0; i + 1 < frame.length; i += 2) peak = Math.max(peak, Math.abs(frame.readInt16LE(i)));
      upstream.send(frame);
    });
    client.on("close", () => { clearTimeout(limit); clearInterval(report); upstream.close(); });
  });
  return wss;
}
