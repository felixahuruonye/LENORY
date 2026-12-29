import type { Server } from "node:http";
import type { WebSocketServer } from "ws";

/**
 * Routes HTTP upgrade requests to exactly one noServer WebSocketServer.
 * Unknown paths are left untouched so other development-time upgrade
 * handlers (for example Vite HMR) can still process their own endpoints.
 */
export function attachWebSocketUpgradeRouter(
  server: Server,
  routes: Record<string, WebSocketServer>,
): void {
  server.on("upgrade", (request, socket, head) => {
    let pathname: string;
    try {
      pathname = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`).pathname;
    } catch {
      socket.destroy();
      return;
    }

    const target = routes[pathname];
    if (!target) return;

    target.handleUpgrade(request, socket, head, (webSocket) => {
      target.emit("connection", webSocket, request);
    });
  });
}
