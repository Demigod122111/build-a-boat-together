import { DurableObject } from "cloudflare:workers";

interface Env {
  ROOMS: DurableObjectNamespace<Room>;
}

interface ClientMessage {
  type: "message";
  data: unknown;
}

interface ConnectionAttachment {
  clientId: string;
  roomId: string;
}

const ROOM_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_MESSAGE_BYTES = 16 * 1024;

const worker = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/health" && request.method === "GET") {
      return Response.json({ status: "ok" });
    }

    const match = /^\/rooms\/([A-Za-z0-9_-]{1,64})$/.exec(url.pathname);
    if (!match) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }

    if (request.method !== "GET") {
      return Response.json({ error: "Method not allowed" }, { status: 405 });
    }

    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return Response.json(
        { error: "This endpoint requires a WebSocket upgrade" },
        { status: 426 },
      );
    }

    const roomId = match[1];
    if (!roomId) {
      return Response.json({ error: "Invalid room ID" }, { status: 400 });
    }

    const room = env.ROOMS.get(env.ROOMS.idFromName(roomId));
    return room.fetch(request);
  },
};

export default worker;

export class Room extends DurableObject<Env> {
  async fetch(request: Request): Promise<Response> {
    const roomId = new URL(request.url).pathname.split("/")[2];
    if (!roomId || !ROOM_ID_PATTERN.test(roomId)) {
      return Response.json({ error: "Invalid room ID" }, { status: 400 });
    }

    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return Response.json(
        { error: "This endpoint requires a WebSocket upgrade" },
        { status: 426 },
      );
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const clientId = crypto.randomUUID();

    server.serializeAttachment({ clientId, roomId } satisfies ConnectionAttachment);
    this.ctx.acceptWebSocket(server);
    server.send(JSON.stringify({ type: "ready", roomId, clientId }));

    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): void {
    if (typeof message !== "string") {
      socket.close(1003, "Text messages are required");
      return;
    }

    if (new TextEncoder().encode(message).byteLength > MAX_MESSAGE_BYTES) {
      socket.close(1009, "Message is too large");
      return;
    }

    let payload: unknown;
    try {
      payload = JSON.parse(message);
    } catch {
      socket.close(1007, "Message must be valid JSON");
      return;
    }

    if (!isClientMessage(payload)) {
      socket.close(1008, 'Expected {"type":"message","data":...}');
      return;
    }

    const attachment: unknown = socket.deserializeAttachment();
    if (!isConnectionAttachment(attachment)) {
      socket.close(1011, "Connection state is unavailable");
      return;
    }

    const outgoing = JSON.stringify({
      type: "message",
      roomId: attachment.roomId,
      clientId: attachment.clientId,
      data: payload.data,
    });

    for (const peer of this.ctx.getWebSockets()) {
      if (peer.readyState === WebSocket.OPEN) {
        peer.send(outgoing);
      }
    }
  }

  webSocketClose(
    socket: WebSocket,
    code: number,
    reason: string,
  ): void {
    if (
      code >= 1000 &&
      code < 5000 &&
      ![1004, 1005, 1006, 1015].includes(code)
    ) {
      socket.close(code, reason);
    } else {
      socket.close();
    }
  }

  webSocketError(socket: WebSocket): void {
    socket.close(1011, "WebSocket error");
  }
}

function isClientMessage(value: unknown): value is ClientMessage {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    value.type === "message" &&
    "data" in value
  );
}

function isConnectionAttachment(
  value: unknown,
): value is ConnectionAttachment {
  return (
    typeof value === "object" &&
    value !== null &&
    "clientId" in value &&
    typeof value.clientId === "string" &&
    "roomId" in value &&
    typeof value.roomId === "string"
  );
}
