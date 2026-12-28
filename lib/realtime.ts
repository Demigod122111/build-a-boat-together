import {
  isPlayerSurvival,
  isPlayerAvatar,
  isPlayerSkinTone,
  isRoomResumeToken,
  isRoomState,
  migrateLegacyPlayerProfile,
  normalizePlayerName,
  type RoomPlayer,
  type PlayerProfile,
  type RoomState,
} from "./room-profile";
import { isIslandLocationId } from "./island-locations";
import { MAX_PLAYERS_PER_ROOM } from "./room-config";

export interface RoomMessage<T = unknown> {
  roomId: string;
  clientId: string;
  data: T;
}

export interface RealtimeRoom<T> {
  readonly roomId: string;
  readonly clientId: string;
  readonly playerCount: number;
  readonly state: RoomState;
  readonly socket: WebSocket;
  send(data: T): void;
  onMessage(listener: (message: RoomMessage<T>) => void): () => void;
  onPlayerCount(listener: (playerCount: number) => void): () => void;
  onState(listener: (state: RoomState) => void): () => void;
  close(code?: number, reason?: string): void;
}

interface ReadyMessage extends RoomState {
  type: "ready";
  roomId: string;
  clientId: string;
  playerCount: number;
}

interface StateMessage extends RoomState {
  type: "state";
  roomId: string;
  playerCount: number;
}

interface ServerMessage<T> {
  type: "message";
  roomId: string;
  clientId: string;
  data: T;
}

const ROOM_CODE_PATTERN = /^[A-Za-z0-9]{6}$/;
const MAX_MESSAGE_BYTES = 16 * 1024;
const ROOM_HANDSHAKE_TIMEOUT_MS = 10_000;

/**
 * Opens a WebSocket connection to a room. `endpoint` is the Worker base URL,
 * such as `https://your-worker.your-subdomain.workers.dev`.
 */
export function connectToRoom<T = unknown>(
  endpoint: string,
  roomCode: string,
  profile: PlayerProfile,
  resumeToken?: string | null,
): Promise<RealtimeRoom<T>> {
  const normalizedCode = roomCode.toUpperCase();
  const normalizedName = normalizePlayerName(profile.name);
  if (!ROOM_CODE_PATTERN.test(normalizedCode)) {
    return Promise.reject(
      new Error("Room codes must be six letters or numbers."),
    );
  }
  if (
    !normalizedName ||
    !isPlayerAvatar(profile.avatar) ||
    !isPlayerSkinTone(profile.skinTone)
  ) {
    return Promise.reject(
      new Error("Enter a valid player name, character, and skin tone."),
    );
  }
  if (resumeToken && !isRoomResumeToken(resumeToken)) {
    return Promise.reject(new Error("Room reconnect data is invalid."));
  }

  const url = new URL(endpoint);
  if (url.protocol === "https:") {
    url.protocol = "wss:";
  } else if (url.protocol === "http:") {
    url.protocol = "ws:";
  } else if (url.protocol !== "ws:" && url.protocol !== "wss:") {
    return Promise.reject(
      new Error("The Worker endpoint must use HTTP or WebSocket."),
    );
  }
  url.pathname = `/rooms/${normalizedCode}`;
  url.search = "";
  url.searchParams.set("name", normalizedName);
  url.searchParams.set("avatar", profile.avatar);
  url.searchParams.set("skinTone", profile.skinTone);
  if (resumeToken) {
    url.searchParams.set("resumeToken", resumeToken);
  }
  url.hash = "";

  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const listeners = new Set<(message: RoomMessage<T>) => void>();
    const playerCountListeners = new Set<(playerCount: number) => void>();
    const stateListeners = new Set<(state: RoomState) => void>();
    let connected = false;
    let settled = false;
    let playerCount = 0;
    let state: RoomState = {
      players: [],
      hostClientId: null,
      started: false,
    };
    const handshakeTimeout = setTimeout(() => {
      rejectBeforeReady(
        new Error("Timed out waiting for the Worker to join the room."),
      );
      socket.close(1000, "Room handshake timed out");
    }, ROOM_HANDSHAKE_TIMEOUT_MS);

    function rejectBeforeReady(error: Error): void {
      if (settled) {
        return;
      }

      settled = true;
      clearTimeout(handshakeTimeout);
      reject(error);
    }

    socket.addEventListener("message", (event: MessageEvent<unknown>) => {
      if (typeof event.data !== "string") {
        socket.close(1003, "Text messages are required");
        rejectBeforeReady(new Error("Worker sent a non-text message."));
        return;
      }

      let payload: unknown;
      try {
        payload = JSON.parse(event.data);
      } catch {
        socket.close(1002, "Worker sent invalid JSON");
        rejectBeforeReady(new Error("Worker sent invalid JSON."));
        return;
      }

      const roomPayload = normalizeRoomStatePayload(payload);
      if (isReadyMessage(roomPayload)) {
        if (!connected) {
          connected = true;
          settled = true;
          clearTimeout(handshakeTimeout);
          playerCount = roomPayload.playerCount;
          state = getRoomState(roomPayload);
          resolve(
            createRoom(
              socket,
              roomPayload,
              listeners,
              playerCountListeners,
              stateListeners,
              () => playerCount,
              () => state,
            ),
          );
        }
        return;
      }

      if (isStateMessage(roomPayload)) {
        if (connected) {
          playerCount = roomPayload.playerCount;
          state = getRoomState(roomPayload);
          for (const listener of playerCountListeners) {
            listener(playerCount);
          }
          for (const listener of stateListeners) {
            listener(state);
          }
        }
        return;
      }

      if (hasMessageType(roomPayload, "ready")) {
        socket.close(1002, "Worker sent an invalid ready message");
        rejectBeforeReady(new Error("Worker sent an invalid ready message."));
        return;
      }

      if (connected && hasMessageType(roomPayload, "state")) {
        socket.close(1002, "Worker sent an invalid state message");
        return;
      }

      if (isServerMessage<T>(roomPayload)) {
        for (const listener of listeners) {
          listener(roomPayload);
        }
      }
    });

    socket.addEventListener("error", () => {
      rejectBeforeReady(new Error("Could not connect to the Worker room."));
    });

    socket.addEventListener("close", (event) => {
      if (!connected) {
        rejectBeforeReady(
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
  playerCountListeners: Set<(playerCount: number) => void>,
  stateListeners: Set<(state: RoomState) => void>,
  getPlayerCount: () => number,
  getState: () => RoomState,
): RealtimeRoom<T> {
  return {
    roomId: ready.roomId,
    clientId: ready.clientId,
    get playerCount() {
      return getPlayerCount();
    },
    get state() {
      return getState();
    },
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
    onPlayerCount(listener): () => void {
      playerCountListeners.add(listener);
      listener(getPlayerCount());
      return () => playerCountListeners.delete(listener);
    },
    onState(listener): () => void {
      stateListeners.add(listener);
      listener(getState());
      return () => stateListeners.delete(listener);
    },
    close(code = 1000, reason = "Client closed the connection"): void {
      socket.close(code, reason);
    },
  };
}

function isReadyMessage(value: unknown): value is ReadyMessage {
  return (
    isRoomState(value) &&
    "type" in value &&
    value.type === "ready" &&
    "roomId" in value &&
    typeof value.roomId === "string" &&
    "clientId" in value &&
    typeof value.clientId === "string" &&
    "playerCount" in value &&
    isPlayerCount(value.playerCount) &&
    value.playerCount ===
      value.players.filter((player) => player.connected).length
  );
}

function isStateMessage(value: unknown): value is StateMessage {
  return (
    isRoomState(value) &&
    "type" in value &&
    value.type === "state" &&
    "roomId" in value &&
    typeof value.roomId === "string" &&
    "playerCount" in value &&
    isPlayerCount(value.playerCount) &&
    value.playerCount ===
      value.players.filter((player) => player.connected).length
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

function isPlayerCount(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= MAX_PLAYERS_PER_ROOM
  );
}

function getRoomState(message: RoomState): RoomState {
  return {
    players: message.players,
    hostClientId: message.hostClientId,
    started: message.started,
    ...(message.droppedItems ? { droppedItems: message.droppedItems } : {}),
    ...(message.boat ? { boat: message.boat } : {}),
    ...(message.actionCooldowns
      ? { actionCooldowns: message.actionCooldowns }
      : {}),
    ...(message.chatMessages ? { chatMessages: message.chatMessages } : {}),
    ...(message.voteKicks ? { voteKicks: message.voteKicks } : {}),
    ...(message.game ? { game: message.game } : {}),
  };
}

function normalizeRoomStatePayload(value: unknown): unknown {
  if (
    !hasMessageType(value, "ready") &&
    !hasMessageType(value, "state")
  ) {
    return value;
  }
  if (
    typeof value !== "object" ||
    value === null ||
    !("players" in value) ||
    !Array.isArray(value.players)
  ) {
    return value;
  }

  const players: RoomPlayer[] = [];
  for (const player of value.players) {
    if (
      typeof player !== "object" ||
      player === null ||
      !("clientId" in player) ||
      typeof player.clientId !== "string"
    ) {
      return value;
    }

    const profile = migrateLegacyPlayerProfile(player);
    if (
      !profile ||
      ("connected" in player && typeof player.connected !== "boolean")
    ) {
      return value;
    }
    const normalizedPlayer: RoomPlayer = {
      ...profile,
      clientId: player.clientId,
      connected: "connected" in player ? player.connected : true,
    };
    if ("locationId" in player) {
      if (!isIslandLocationId(player.locationId)) {
        return value;
      }
      normalizedPlayer.locationId = player.locationId;
    }
    if ("survival" in player) {
      if (!isPlayerSurvival(player.survival)) {
        return value;
      }
      normalizedPlayer.survival = player.survival;
    }
    players.push(normalizedPlayer);
  }

  return { ...value, players };
}

function hasMessageType(value: unknown, type: string): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    value.type === type
  );
}
