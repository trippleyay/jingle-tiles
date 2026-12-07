import { getWebSockets, onShutdown, upgradeWebSocket, type Config } from "@netlify/server";
import { SOCKET_PATH } from "../../shared/protocol.ts";
import { Lobby } from "./rooms.ts";

const lobby = new Lobby();

export default async (req: Request): Promise<Response> => {
  const { pathname } = new URL(req.url);

  if (pathname === "/api/health") return Response.json({ ok: true, rooms: lobby.size });

  if (pathname === SOCKET_PATH && req.headers.get("upgrade")?.toLowerCase() === "websocket") {
    const { socket, response } = upgradeWebSocket(req, { idleTimeout: 20 });
    socket.onmessage = (event) => lobby.handle(socket, event.data);
    socket.onclose = () => lobby.disconnect(socket);
    return response;
  }

  return new Response("Not found", { status: 404 });
};

// 1012 tells clients the server is restarting so they reconnect straight away.
onShutdown(() => {
  for (const socket of getWebSockets()) socket.close(1012, "Server restarting");
});

export const config: Config = { path: "/api/*" };
