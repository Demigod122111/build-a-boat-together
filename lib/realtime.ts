export interface RoomMessage<T = unknown> {
  roomId: string;
  clientId: string;
  data: T;
}

export interface RealtimeRoom<T = unknown> {
  readonly roomId: string;
  readonly clientId: string;
  readonly socket: WebSocket;
  send(data: T): void;
  onMessage(listener: (message: RoomMessage<T>) => void): () => void;
  close(code?: number, reason?: string): void;
}

interface ReadyMessage {
  type: "ready";
  roomId: string;
  clientId: string;
}

interface ServerMessage<T> {
  type: "message";
  roomId: string;
  clientId: string;
  data: T;
}

const ROOM_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_MESSAGE_BYTES = 16 * 1024;

/**
 * Opens a WebSocket connection to a room. `endpoint` is the Worker base URL,
 * such as `https://your-worker.your-subdomain.workers.dev`.
 */
export function connectToRoom<T = unknown>(
  endpoint: string,
  roomId: string,
): Promise<RealtimeRoom<T>> {
  if (!ROOM_ID_PATTERN.test(roomId)) {
    return Promise.reject(
      new Error("Room IDs must be 1-64 letters, numbers, underscores, or hyphens."),
    );
  }

  const url = new URL(endpoint);
  if (url.protocol === "https:") {
    url.protocol = "wss:";
  } else if (url.protocol === "http:") {
    url.protocol = "ws:";
  } else if (url.protocol !== "ws:" && url.protocol !== "wss:") {
    return Promise.reject(new Error("The Worker endpoint must use HTTP or WebSocket."));
  }
  url.pathname = `/rooms/${encodeURIComponent(roomId)}`;
  url.search = "";
  url.hash = "";

  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const listeners = new Set<(message: RoomMessage<T>) => void>();
    let connected = false;

    socket.addEventListener("message", (event: MessageEvent<unknown>) => {
      if (typeof event.data !== "string") {
        socket.close(1003, "Text messages are required");
        if (!connected) reject(new Error("Worker sent a non-text message."));
        return;
      }

      let payload: unknown;
      try {
        payload = JSON.parse(event.data);
      } catch {
        socket.close(1002, "Worker sent invalid JSON");
        if (!connected) reject(new Error("Worker sent invalid JSON."));
        return;
      }

      if (isReadyMessage(payload)) {
        if (!connected) {
          connected = true;
          resolve(createRoom(socket, payload, listeners));
        }
        return;
      }

      if (isServerMessage<T>(payload)) {
        for (const listener of listeners) {
          listener(payload);
        }
      }
    });

    socket.addEventListener("error", () => {
      if (!connected) reject(new Error("Could not connect to the Worker room."));
    });

    socket.addEventListener("close", (event) => {
      if (!connected) {
        reject(
          new Error(
            `Worker closed the connection before joining (code ${event.code}).`,
          ),
        );
      }
    });
  });
}

function createRoom<T>(
  socket: WebSocket,
  ready: ReadyMessage,
  listeners: Set<(message: RoomMessage<T>) => void>,
): RealtimeRoom<T> {
  return {
    roomId: ready.roomId,
    clientId: ready.clientId,
    socket,
    send(data: T): void {
      if (socket.readyState !== WebSocket.OPEN) {
        throw new Error("The room connection is not open.");
      }

      const encodedData = JSON.stringify(data);
      if (encodedData === undefined) {
        throw new TypeError("Room messages must be JSON-serializable.");
      }
      const payload = `{"type":"message","data":${encodedData}}`;
      if (new TextEncoder().encode(payload).byteLength > MAX_MESSAGE_BYTES) {
        throw new RangeError("Room messages must not exceed 16 KiB.");
      }
      socket.send(payload);
    },
    onMessage(listener): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close(code = 1000, reason = "Client closed the connection"): void {
      socket.close(code, reason);
    },
  };
}

function isReadyMessage(value: unknown): value is ReadyMessage {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    value.type === "ready" &&
    "roomId" in value &&
    typeof value.roomId === "string" &&
    "clientId" in value &&
    typeof value.clientId === "string"
  );
}

function isServerMessage<T>(value: unknown): value is ServerMessage<T> {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    value.type === "message" &&
    "roomId" in value &&
    typeof value.roomId === "string" &&
    "clientId" in value &&
    typeof value.clientId === "string" &&
    "data" in value
  );
}
