import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildDeepgramFluxUrl } from "./liveAiFlux";
import { createServer } from "node:http";
import { once } from "node:events";
import { WebSocket as ClientWebSocket, WebSocketServer } from "ws";
import { attachWebSocketUpgradeRouter } from "./webSocketUpgradeRouter";

describe("Phase 7 Live AI provider boundaries", () => {
  it("uses Deepgram Flux v2 with raw 16 kHz linear PCM", () => {
    const url = new URL(buildDeepgramFluxUrl());
    assert.equal(url.origin, "wss://api.deepgram.com");
    assert.equal(url.pathname, "/v2/listen");
    assert.equal(url.searchParams.get("model"), "flux-general-en");
    assert.deepEqual(url.searchParams.getAll("keyterm"), ["LENORY"]);
    assert.equal(url.searchParams.get("encoding"), "linear16");
    assert.equal(url.searchParams.get("sample_rate"), "16000");
    assert.equal(url.searchParams.get("eot_threshold"), "0.7");
    assert.equal(url.searchParams.get("eot_timeout_ms"), "1800");
  });

  it("supports a pinned Flux v1.5 model and repeated keyterms", () => {
    const url = new URL(buildDeepgramFluxUrl(1800, "flux-general-en-v1.5", ["LENORY", "Alvan", "JAMB"]));
    assert.equal(url.searchParams.get("model"), "flux-general-en-v1.5");
    assert.deepEqual(url.searchParams.getAll("keyterm"), ["LENORY", "Alvan", "JAMB"]);
  });

  it("rejects unsupported model identifiers and empty keyterms", () => {
    const url = new URL(buildDeepgramFluxUrl(1800, "flux-general-en-v9", ["", "   "]));
    assert.equal(url.searchParams.get("model"), "flux-general-en");
    assert.deepEqual(url.searchParams.getAll("keyterm"), []);
  });

  it("clamps invalid end-of-turn timeouts", () => {
    assert.equal(new URL(buildDeepgramFluxUrl(10)).searchParams.get("eot_timeout_ms"), "500");
    assert.equal(new URL(buildDeepgramFluxUrl(120000)).searchParams.get("eot_timeout_ms"), "60000");
    assert.equal(new URL(buildDeepgramFluxUrl(Number.NaN)).searchParams.get("eot_timeout_ms"), "1800");
  });

  it("routes shared HTTP upgrades to the exact Live AI WebSocket path", async () => {
    const server = createServer();
    const endpoints: Record<string, WebSocketServer> = {
      "/ws": new WebSocketServer({ noServer: true }),
      "/ws/gemini-live": new WebSocketServer({ noServer: true }),
      "/ws/live-ai-flux": new WebSocketServer({ noServer: true }),
    };
    for (const [path, endpoint] of Object.entries(endpoints)) {
      endpoint.on("connection", (socket) => socket.send(path));
    }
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
        const messagePromise = new Promise<string>((resolve, reject) => {
          client.once("message", (data) => resolve(data.toString()));
          client.once("error", reject);
        });
        assert.equal(await messagePromise, path);
        client.close();
        await once(client, "close");
      }
    } finally {
      await Promise.all(Object.values(endpoints).map((endpoint) =>
        new Promise<void>((resolve) => endpoint.close(() => resolve())),
      ));
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
    }
  });

});
