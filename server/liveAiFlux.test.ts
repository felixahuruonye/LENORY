import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { WebSocket as ClientWebSocket, WebSocketServer } from "ws";
import { attachWebSocketUpgradeRouter } from "./webSocketUpgradeRouter";

describe("Live AI Deepgram TTS-only WebSocket boundary", () => {
  it("routes the TTS socket path without retaining a Deepgram STT route", async () => {
    const server = createServer();
    const endpoints: Record<string, WebSocketServer> = {
      "/ws": new WebSocketServer({ noServer: true }),
      "/ws/gemini-live": new WebSocketServer({ noServer: true }),
      "/ws/live-ai-tts": new WebSocketServer({ noServer: true }),
    };
    for (const [path, endpoint] of Object.entries(endpoints)) endpoint.on("connection", (socket) => socket.send(path));
    attachWebSocketUpgradeRouter(server, endpoints);
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    try {
      for (const path of Object.keys(endpoints)) {
        const client = new ClientWebSocket(`ws://127.0.0.1:${address.port}${path}?ticket=test`);
        const received = new Promise<string>((resolve, reject) => {
          client.once("message", (data) => resolve(data.toString()));
          client.once("error", reject);
        });
        assert.equal(await received, path);
        client.close();
        await once(client, "close");
      }
    } finally {
      await Promise.all(Object.values(endpoints).map((endpoint) => new Promise<void>((resolve) => endpoint.close(() => resolve()))));
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });
});
