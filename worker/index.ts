import { DurableObject } from "cloudflare:workers";
import {
  DEFAULT_PLAYER_NAME,
  DEFAULT_PLAYER_AVATAR,
  DEFAULT_PLAYER_SKIN_TONE,
  ACTION_COOLDOWN_DURATIONS_MS,
  isGameProgress,
  isLaunchResult,
  isChatMessage,
  isCrewObjectivesState,
  isCrewProjectState,
  isScavengeChallenge,
  isWorldEventProgress,
  MAX_CHAT_HISTORY_MESSAGES,
  MAX_CHAT_MESSAGE_LENGTH,
  isPlayerAvatar,
  isPlayerProfile,
  isPlayerSkinTone,
  isRoomResumeToken,
  normalizePlayerName,
  type CooldownAction,
  type PlayerActionCooldowns,
  type PlayerProfile,
  type RoomPlayer,
  type GamePhase,
  type GameProgress,
  type CrewProjectState,
  type CrewObjectivesState,
  type CrewObjectiveProgress,
  type WorldEventProgress,
  type ScavengeChallenge,
  type ScavengeChallengeKind,
  type WorldEvent,
  type ChatMessage,
  type LaunchResult,
  type RoomState,
  type VoteKickState,
} from "../lib/room-profile";
import {
  BOAT_COMPONENT_RECIPES,
  BOAT_COMPONENT_CATEGORIES,
  calculateBoatAssessment,
  createInitialBoatState,
  isBoatComponentCategory,
  isBoatComponentRecipeId,
  isBoatState,
  refundBoatComponentMaterials,
  type BoatComponentCategory,
  type BoatComponentRecipeId,
  type BoatState,
} from "../lib/boat";
import {
  INVENTORY_ITEMS,
  INVENTORY_RECIPES,
  MAX_DEATH_LOCATION_DROPS,
  MAX_LOCATION_DROPS,
  INVENTORY_STACK_LIMIT,
  INVENTORY_SLOT_COUNT,
  addInventoryItems,
  countInventoryItem,
  consumeInventoryItems,
  isInventoryItemId,
  isInventoryRecipeId,
  isLocationItemDrop,
  createInitialPlayerInventory,
  createStartingPlayerInventory,
  isPlayerInventory,
  moveInventorySlots,
  removeInventorySlotQuantity,
  type InventoryStateMessage,
  type InventoryItemId,
  type PlayerInventory,
  type InventoryRecipeId,
  type LocationItemDrop,
} from "../lib/inventory";
import {
  CREW_OBJECTIVE_DEFINITIONS,
  MAX_PLAYERS_PER_ROOM,
  MIN_PLAYERS_TO_START,
  GAMEPLAY_CONFIG,
  SURVIVAL_CONFIG,
  EXHAUSTION_STAMINA_THRESHOLD,
  getScavengeStaminaCost,
  isSurvivalFood,
  type CrewObjectiveId,
} from "../lib/room-config";
import {
  areIslandLocationsAdjacent,
  DEFAULT_ISLAND_LOCATION_ID,
  getIslandLocation,
  ISLAND_LOCATIONS,
  isIslandLocationId,
  type IslandLocationId,
} from "../lib/island-locations";

interface Env {
  ROOMS: DurableObjectNamespace<Room>;
  ROOM_CREATE_LIMITER: RateLimit;
  ROOM_JOIN_LIMITER: RateLimit;
  DEV_TOOLS_ENABLED?: string;
}

interface ClientMessage {
  type: "message";
  data: unknown;
}

interface ConnectionAttachment {
  clientId: string;
  roomId: string;
  resumeToken?: string;
  name?: string;
  avatar?: string;
  skinTone?: string;
}

interface IncomingPlayerProfile {
  name: string;
  avatar: string;
  skinTone?: string;
}

interface RoomStatus {
  roomCode: string;
  playerCount: number;
  maxPlayers: number;
  started: boolean;
  canReconnect: boolean;
  banned: boolean;
}

interface StoredGameSession {
  started: boolean;
  players: StoredGamePlayer[];
  phase?: GamePhase;
  seed?: number;
  rngState?: number;
  progress?: GameProgress;
  launchVotes?: string[];
  launchResult?: LaunchResult | null;
  startedAt?: number;
  activeChallenges?: ScavengeChallenge[];
  crewProject?: CrewProjectState;
  crewObjectives?: CrewObjectivesState;
  worldEventProgress?: WorldEventProgress | null;
  completedWorldEventIds?: string[];
  mermaidSecret?:
    | StoredMermaidSecret
    | StoredMermaidSecretBeforeDiscoveryOdds
    | LegacyStoredMermaidSecret;
}

interface StoredMermaidSecret {
  locationId: IslandLocationId;
  recipeId: MermaidBargainRecipeId;
  contributions: Partial<Record<InventoryItemId, number>>;
  discovered: boolean;
  dealMade: boolean;
  perfectSearchChancePercent: number;
  almostPerfectSearchChancePercent: number;
}

interface StoredMermaidSecretBeforeDiscoveryOdds {
  locationId: IslandLocationId;
  recipeId: MermaidBargainRecipeId;
  contributions: Partial<Record<InventoryItemId, number>>;
  discovered: boolean;
  dealMade: boolean;
}

interface LegacyStoredMermaidSecret {
  locationId: IslandLocationId;
  offerItemId: InventoryItemId;
  discovered: boolean;
  dealMade: boolean;
}

const MERMAID_BARGAIN_RECIPES = [
  { id: "coconut", requirements: { coconut: 1 } },
  { id: "shoreline-knot", requirements: { driftwood: 2, shell: 1 } },
  { id: "woven-talisman", requirements: { rope: 2, shell_charm: 1 } },
  { id: "sailmaker-offering", requirements: { plank: 3, rope: 2, tar: 1 } },
  { id: "tideward", requirements: { shell: 2, sailcloth: 2, resin: 2 } },
  { id: "storm-gift", requirements: { tideglass: 2, shell: 2, rope: 3 } },
] as const satisfies readonly {
  id: string;
  requirements: Partial<Record<InventoryItemId, number>>;
}[];

type MermaidBargainRecipeId =
  (typeof MERMAID_BARGAIN_RECIPES)[number]["id"];

interface NormalizedGameSession extends Omit<
  StoredGameSession,
  | "players"
  | "activeChallenges"
  | "crewProject"
  | "crewObjectives"
  | "worldEventProgress"
  | "completedWorldEventIds"
  | "mermaidSecret"
  | "startedAt"
> {
  players: NormalizedGamePlayer[];
  phase: GamePhase;
  seed: number;
  rngState: number;
  progress: GameProgress;
  launchVotes: string[];
  launchResult: LaunchResult | null;
  startedAt: number;
  activeChallenges: ScavengeChallenge[];
  crewProject: CrewProjectState;
  crewObjectives: CrewObjectivesState;
  worldEventProgress: WorldEventProgress | null;
  completedWorldEventIds: string[];
  mermaidSecret: StoredMermaidSecret;
}

interface StoredGamePlayer extends PlayerProfile {
  clientId: string;
  resumeToken?: string;
  locationId?: IslandLocationId;
  health?: number;
  stamina?: number;
  nextHealthLossAt?: number | null;
  respawnAt?: number | null;
}

interface NormalizedGamePlayer extends StoredGamePlayer {
  health: number;
  stamina: number;
  nextHealthLossAt: number | null;
  respawnAt: number | null;
}

interface StoredVoteKick {
  eligibleVoterClientIds: string[];
  voterClientIds: string[];
}

const ROOM_CODE_PATTERN = /^[A-Z0-9]{6}$/;
const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const ROOM_CODE_LENGTH = 6;
const ROOM_IDLE_TTL_MS = 60 * 60 * 1000;
const MAX_MESSAGE_BYTES = 16 * 1024;
const LOCATION_DROPS_STORAGE_KEY = "locationDrops";
const BOAT_STORAGE_KEY = "boatState";
const CHAT_STORAGE_KEY = "chatMessages";
const CHAT_RATE_LIMIT = 5;
const CHAT_RATE_WINDOW_MS = 10_000;
const VOTE_KICKS_STORAGE_KEY = "voteKickVotes";
const ROOM_BANS_STORAGE_KEY = "roomBans";
const MAX_ROOM_BANS = 100;
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Room-Resume-Token",
  "Access-Control-Max-Age": "86400",
};

const worker = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (url.pathname === "/health" && request.method === "GET") {
      return jsonResponse({ status: "ok" });
    }

    if (url.pathname === "/api/rooms" && request.method === "POST") {
      const { success } = await env.ROOM_CREATE_LIMITER.limit({
        key: getRateLimitKey(request),
      });
      if (!success) {
        return jsonResponse(
          { error: "Too many rooms created. Try again in a minute." },
          429,
          { "Retry-After": "60" },
        );
      }

      for (let attempt = 0; attempt < 5; attempt += 1) {
        const roomCode = generateRoomCode();
        const room = env.ROOMS.get(env.ROOMS.idFromName(roomCode));
        const response = await room.fetch(
          new Request(`https://room/internal/rooms/${roomCode}/create`, {
            method: "POST",
          }),
        );

        if (response.status === 409) {
          continue;
        }

        if (response.status !== 201) {
          return jsonResponse(
            { error: "The room could not be created. Try again." },
            503,
          );
        }

        return jsonResponse({ roomCode }, 201);
      }

      return jsonResponse(
        { error: "A unique room code could not be generated. Try again." },
        503,
      );
    }

    const statusMatch = /^\/api\/rooms\/([A-Za-z0-9]{6})$/.exec(url.pathname);
    if (statusMatch) {
      if (request.method !== "GET") {
        return jsonResponse({ error: "Method not allowed" }, 405);
      }

      const { success } = await env.ROOM_JOIN_LIMITER.limit({
        key: getRateLimitKey(request),
      });
      if (!success) {
        return jsonResponse(
          { error: "Too many join attempts. Try again in a minute." },
          429,
          { "Retry-After": "60" },
        );
      }

      const roomCode = statusMatch[1]?.toUpperCase();
      if (!roomCode) {
        return jsonResponse({ error: "Invalid room code" }, 400);
      }

      const room = env.ROOMS.get(env.ROOMS.idFromName(roomCode));
      const response = await room.fetch(
        new Request(`https://room/internal/rooms/${roomCode}/status`, {
          headers: {
            "X-Room-Resume-Token":
              request.headers.get("X-Room-Resume-Token") ?? "",
          },
        }),
      );
      return withCors(response);
    }

    const match = /^\/rooms\/([A-Za-z0-9]{6})$/.exec(url.pathname);
    if (!match) {
      return jsonResponse({ error: "Not found" }, 404);
    }

    if (request.method !== "GET") {
      return jsonResponse({ error: "Method not allowed" }, 405);
    }

    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return jsonResponse(
        { error: "This endpoint requires a WebSocket upgrade" },
        426,
      );
    }

    const roomCode = match[1]?.toUpperCase();
    if (!roomCode) {
      return jsonResponse({ error: "Invalid room code" }, 400);
    }

    const { success } = await env.ROOM_JOIN_LIMITER.limit({
      key: getRateLimitKey(request),
    });
    if (!success) {
      return jsonResponse(
        { error: "Too many join attempts. Try again in a minute." },
        429,
        { "Retry-After": "60" },
      );
    }

    const room = env.ROOMS.get(env.ROOMS.idFromName(roomCode));
    return room.fetch(request);
  },
};

export default worker;

export class Room extends DurableObject<Env> {
  private webSocketMessageQueue: Promise<void> = Promise.resolve();

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const createMatch = /^\/internal\/rooms\/([A-Z0-9]{6})\/create$/.exec(
      url.pathname,
    );
    if (createMatch && request.method === "POST") {
      return this.createRoom(createMatch[1] ?? "");
    }

    const statusMatch = /^\/internal\/rooms\/([A-Z0-9]{6})\/status$/.exec(
      url.pathname,
    );
    if (statusMatch && request.method === "GET") {
      return this.getRoomStatus(
        statusMatch[1] ?? "",
        request.headers.get("X-Room-Resume-Token"),
      );
    }

    const roomMatch = /^\/rooms\/([A-Z0-9]{6})$/.exec(url.pathname);
    const roomCode = roomMatch?.[1];
    if (!roomCode) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }

    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return Response.json(
        { error: "This endpoint requires a WebSocket upgrade" },
        { status: 426 },
      );
    }

    if (!(await this.isRoomActive())) {
      return Response.json(
        { error: "Room not found or expired" },
        { status: 404 },
      );
    }

    const profile = getConnectionProfile(url);
    if (!profile) {
      return Response.json(
        { error: "Enter a valid player name, character, and skin tone." },
        { status: 400 },
      );
    }

    const resumeToken = url.searchParams.get("resumeToken");
    if (
      isRoomResumeToken(resumeToken) &&
      (await this.isResumeTokenBanned(resumeToken))
    ) {
      return Response.json(
        { error: "You are banned from this room." },
        { status: 403 },
      );
    }

    let session = await this.getGameSession();
    let startedPlayer = isRoomResumeToken(resumeToken)
      ? session.players.find((player) => player.resumeToken === resumeToken)
      : undefined;
    let isStartedPlayer = session.started && startedPlayer !== undefined;
    if (session.started && !isStartedPlayer) {
      return Response.json(
        {
          error:
            "This crew has already started. Rejoin from the browser that joined before the game began.",
        },
        { status: 409 },
      );
    }

    let existingSocket = isRoomResumeToken(resumeToken)
      ? this.getSocketForResumeToken(resumeToken)
      : null;
    if (
      this.getPlayerCount() >= MAX_PLAYERS_PER_ROOM &&
      !existingSocket &&
      !isStartedPlayer
    ) {
      return Response.json({ error: "Room is full" }, { status: 409 });
    }

    await this.touchRoom();
    session = await this.getGameSession();
    startedPlayer = isRoomResumeToken(resumeToken)
      ? session.players.find((player) => player.resumeToken === resumeToken)
      : undefined;
    isStartedPlayer = session.started && startedPlayer !== undefined;
    if (session.started && !isStartedPlayer) {
      return Response.json(
        {
          error:
            "This crew has already started. Rejoin from the browser that joined before the game began.",
        },
        { status: 409 },
      );
    }

    existingSocket = isRoomResumeToken(resumeToken)
      ? this.getSocketForResumeToken(resumeToken)
      : null;
    if (
      this.getPlayerCount() >= MAX_PLAYERS_PER_ROOM &&
      !existingSocket &&
      !isStartedPlayer
    ) {
      return Response.json({ error: "Room is full" }, { status: 409 });
    }

    existingSocket?.close(1000, "Player reconnected");
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const clientId =
      session.started && isStartedPlayer && startedPlayer
        ? startedPlayer.clientId
        : crypto.randomUUID();

    server.serializeAttachment({
      clientId,
      roomId: roomCode,
      ...(isRoomResumeToken(resumeToken) ? { resumeToken } : {}),
      ...profile,
    } satisfies ConnectionAttachment);
    this.ctx.acceptWebSocket(server);
    const state = await this.getRoomState();
    const playerLocationId =
      state.players.find((player) => player.clientId === clientId)?.locationId ??
      DEFAULT_ISLAND_LOCATION_ID;
    server.send(
      JSON.stringify({
        type: "ready",
        roomId: roomCode,
        clientId,
        playerCount: this.getPlayerCount(),
        ...state,
        actionCooldowns: await this.getActionCooldowns(
          clientId,
          playerLocationId,
        ),
      }),
    );
    await this.broadcastRoomState(server);

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(
    socket: WebSocket,
    message: string | ArrayBuffer,
  ): Promise<void> {
    const operation = this.webSocketMessageQueue.then(() =>
      this.processWebSocketMessage(socket, message),
    );
    this.webSocketMessageQueue = operation.catch((error: unknown) => {
      console.error("Room WebSocket message processing failed.", error);
    });
    await operation;
  }

  private async processWebSocketMessage(
    socket: WebSocket,
    message: string | ArrayBuffer,
  ): Promise<void> {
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

    if (isStartCommand(payload.data)) {
      await this.startGame(socket, attachment);
      return;
    }

    if (hasMessageType(payload.data, "launch_vote")) {
      if (!isLaunchVoteCommand(payload.data)) {
        this.sendRoomError(socket, attachment, "Confirm the crew's launch vote.");
        return;
      }
      await this.toggleLaunchVote(socket, attachment);
      return;
    }

    if (hasMessageType(payload.data, "rematch")) {
      if (!isRematchCommand(payload.data)) {
        this.sendRoomError(socket, attachment, "Start a valid rematch.");
        return;
      }
      await this.startRematch(socket, attachment);
      return;
    }

    if (isProfileCommand(payload.data)) {
      await this.updateProfile(socket, attachment, payload.data.profile);
      return;
    }

    if (hasMessageType(payload.data, "travel")) {
      await this.touchRoom();
      if (!isTravelCommand(payload.data)) {
        this.sendRoomError(socket, attachment, "Choose a valid island location.");
        return;
      }
      await this.travelPlayer(socket, attachment, payload.data.locationId);
      return;
    }

    if (isInventoryRequest(payload.data)) {
      await this.touchRoom();
      await this.sendPlayerInventory(socket, attachment);
      return;
    }

    if (hasMessageType(payload.data, "inventory_move")) {
      await this.touchRoom();
      if (!isInventoryMoveCommand(payload.data)) {
        this.sendRoomError(socket, attachment, "Choose two valid inventory slots.");
        return;
      }
      await this.movePlayerInventory(socket, attachment, payload.data);
      return;
    }

    if (hasMessageType(payload.data, "inventory_drop")) {
      await this.touchRoom();
      if (!isInventoryDropCommand(payload.data)) {
        this.sendRoomError(socket, attachment, "Choose a valid item and quantity to drop.");
        return;
      }
      await this.dropPlayerInventoryItem(socket, attachment, payload.data);
      return;
    }

    if (hasMessageType(payload.data, "inventory_give")) {
      await this.touchRoom();
      if (!isInventoryGiveCommand(payload.data)) {
        this.sendRoomError(socket, attachment, "Choose a nearby crew member and valid item quantity.");
        return;
      }
      await this.givePlayerInventoryItem(socket, attachment, payload.data);
      return;
    }

    if (hasMessageType(payload.data, "inventory_consume")) {
      await this.touchRoom();
      if (!isInventoryConsumeCommand(payload.data)) {
        this.sendRoomError(socket, attachment, "Choose a valid food item to eat.");
        return;
      }
      await this.consumeInventoryFood(
        socket,
        attachment,
        payload.data.slotIndex,
      );
      return;
    }

    if (hasMessageType(payload.data, "location_pickup")) {
      await this.touchRoom();
      if (!isLocationPickupCommand(payload.data)) {
        this.sendRoomError(socket, attachment, "Choose a valid item to pick up.");
        return;
      }
      await this.pickUpLocationItem(socket, attachment, payload.data.dropId);
      return;
    }

    if (hasMessageType(payload.data, "location_search")) {
      await this.touchRoom();
      await this.searchLocation(socket, attachment);
      return;
    }

    if (hasMessageType(payload.data, "location_challenge_resolve")) {
      await this.touchRoom();
      if (!isLocationChallengeResolveCommand(payload.data)) {
        this.sendRoomError(socket, attachment, "That scavenging attempt is no longer available.");
        return;
      }
      await this.resolveScavengeChallenge(
        socket,
        attachment,
        payload.data.challengeId,
      );
      return;
    }

    if (hasMessageType(payload.data, "location_fish")) {
      await this.touchRoom();
      await this.fishAtLocation(socket, attachment);
      return;
    }

    if (hasMessageType(payload.data, "crew_project_contribute")) {
      await this.touchRoom();
      if (!isCrewProjectContributionCommand(payload.data)) {
        this.sendRoomError(socket, attachment, "Choose a project material to contribute.");
        return;
      }
      await this.contributeToCrewProject(
        socket,
        attachment,
        payload.data.itemId,
      );
      return;
    }

    if (hasMessageType(payload.data, "crew_objective_contribute")) {
      await this.touchRoom();
      if (!isCrewObjectiveContributionCommand(payload.data)) {
        this.sendRoomError(socket, attachment, "Choose a valid objective and material.");
        return;
      }
      await this.contributeToCrewObjective(
        socket,
        attachment,
        payload.data.objectiveId,
        payload.data.itemId,
      );
      return;
    }

    if (hasMessageType(payload.data, "world_event_contribute")) {
      await this.touchRoom();
      if (!isWorldEventContributionCommand(payload.data)) {
        this.sendRoomError(socket, attachment, "Choose a valid event supply.");
        return;
      }
      await this.contributeToWorldEvent(
        socket,
        attachment,
        payload.data.itemId,
      );
      return;
    }

    if (hasMessageType(payload.data, "mermaid_contribute")) {
      await this.touchRoom();
      if (!isMermaidContributionCommand(payload.data)) {
        this.sendRoomError(
          socket,
          attachment,
          "Choose a requested mermaid offering and a valid quantity.",
        );
        return;
      }
      await this.contributeToMermaidBargain(
        socket,
        attachment,
        payload.data.itemId,
        payload.data.quantity,
      );
      return;
    }

    if (hasMessageType(payload.data, "dev_spawn_mermaid")) {
      if (this.env.DEV_TOOLS_ENABLED !== "true") {
        this.sendRoomError(socket, attachment, "Developer tools are disabled on this server.");
        return;
      }
      await this.revealMermaidForTesting(socket, attachment);
      return;
    }

    if (hasMessageType(payload.data, "dev_give_item")) {
      if (this.env.DEV_TOOLS_ENABLED !== "true") {
        this.sendRoomError(socket, attachment, "Developer tools are disabled on this server.");
        return;
      }
      if (!isDevGiveItemCommand(payload.data)) {
        this.sendRoomError(socket, attachment, "Choose a player, item, and valid amount.");
        return;
      }
      await this.giveItemForTesting(socket, attachment, payload.data);
      return;
    }

    if (hasMessageType(payload.data, "inventory_craft")) {
      await this.touchRoom();
      if (!isInventoryCraftCommand(payload.data)) {
        this.sendRoomError(socket, attachment, "Choose a valid recipe to craft.");
        return;
      }
      await this.craftInventoryRecipe(
        socket,
        attachment,
        payload.data.recipeId,
      );
      return;
    }

    if (hasMessageType(payload.data, "boat_install")) {
      await this.touchRoom();
      if (!isBoatInstallCommand(payload.data)) {
        this.sendRoomError(
          socket,
          attachment,
          "Choose a valid boat component to install.",
        );
        return;
      }
      await this.installBoatComponent(
        socket,
        attachment,
        payload.data.recipeId,
      );
      return;
    }

    if (hasMessageType(payload.data, "boat_remove")) {
      await this.touchRoom();
      if (!isBoatRemoveCommand(payload.data)) {
        this.sendRoomError(
          socket,
          attachment,
          "Choose an installed boat component to remove.",
        );
        return;
      }
      await this.removeBoatComponent(
        socket,
        attachment,
        payload.data.category,
      );
      return;
    }

    if (hasMessageType(payload.data, "chat_send")) {
      await this.touchRoom();
      if (!isChatSendCommand(payload.data)) {
        this.sendRoomError(
          socket,
          attachment,
          "Chat message or reply target is invalid.",
        );
        return;
      }
      await this.sendChatMessage(
        socket,
        attachment,
        payload.data.message,
        payload.data.replyToId,
      );
      return;
    }

    if (hasMessageType(payload.data, "vote_kick")) {
      await this.touchRoom();
      if (!isVoteKickCommand(payload.data)) {
        this.sendRoomError(socket, attachment, "Choose a valid crew member to vote against.");
        return;
      }
      await this.voteKick(
        socket,
        attachment,
        payload.data.targetClientId,
      );
      return;
    }

    if (hasMessageType(payload.data, "host_kick")) {
      await this.touchRoom();
      if (!isHostKickCommand(payload.data)) {
        this.sendRoomError(socket, attachment, "Choose a valid crew member to remove.");
        return;
      }
      await this.hostRemovePlayer(
        socket,
        attachment,
        payload.data.targetClientId,
        false,
      );
      return;
    }

    if (hasMessageType(payload.data, "host_ban")) {
      await this.touchRoom();
      if (!isHostBanCommand(payload.data)) {
        this.sendRoomError(socket, attachment, "Choose a valid crew member to ban.");
        return;
      }
      await this.hostRemovePlayer(
        socket,
        attachment,
        payload.data.targetClientId,
        true,
      );
      return;
    }

    if (
      hasMessageType(payload.data, "inventory_state") ||
      hasMessageType(payload.data, "room_error") ||
      hasMessageType(payload.data, "game_action_result")
    ) {
      this.sendRoomError(
        socket,
        attachment,
        "That message type is reserved by the room service.",
      );
      return;
    }

    await this.touchRoom();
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

  async webSocketClose(
    socket: WebSocket,
    code: number,
    reason: string,
  ): Promise<void> {
    if (
      code >= 1000 &&
      code < 5000 &&
      ![1004, 1005, 1006, 1015].includes(code)
    ) {
      socket.close(code, reason);
    } else {
      socket.close();
    }

    await this.touchRoom();
    await this.broadcastRoomState(socket);
  }

  webSocketError(socket: WebSocket): void {
    socket.close(1011, "WebSocket error");
  }

  async alarm(): Promise<void> {
    let expiresAt = await this.ctx.storage.get<number>("expiresAt");
    if (expiresAt === undefined) {
      return;
    }

    const now = Date.now();
    if (expiresAt <= now) {
      if (this.getPlayerCount() === 0) {
        await this.ctx.storage.deleteAll();
        await this.ctx.storage.deleteAlarm();
        return;
      }
      expiresAt = now + ROOM_IDLE_TTL_MS;
      await this.ctx.storage.put("expiresAt", expiresAt);
    }

    const session = await this.getGameSession();
    const worldEventChanged =
      session.started &&
      session.phase === "active" &&
      getActiveWorldEvent(session.seed, session.startedAt, now - 1)?.id !==
        getActiveWorldEvent(session.seed, session.startedAt, now)?.id;
    await this.processSurvivalDeadlines(now);
    if (worldEventChanged) {
      await this.broadcastRoomState();
    }
    await this.scheduleNextAlarm(expiresAt);
  }

  private async createRoom(roomCode: string): Promise<Response> {
    if (!ROOM_CODE_PATTERN.test(roomCode)) {
      return Response.json({ error: "Invalid room code" }, { status: 400 });
    }

    if (await this.isRoomActive()) {
      return Response.json({ error: "Room code already exists" }, { status: 409 });
    }

    await this.ctx.storage.deleteAll();
    await this.ctx.storage.deleteAlarm();
    await this.touchRoom();
    return Response.json({ roomCode }, { status: 201 });
  }

  private async getRoomStatus(
    roomCode: string,
    resumeToken: string | null,
  ): Promise<Response> {
    if (!ROOM_CODE_PATTERN.test(roomCode) || !(await this.isRoomActive())) {
      return Response.json(
        { error: "Room not found or expired" },
        { status: 404 },
      );
    }

    const banned =
      isRoomResumeToken(resumeToken) &&
      (await this.isResumeTokenBanned(resumeToken));
    const state = await this.getRoomState();
    const session = await this.getGameSession();
    const canReconnect =
      !banned &&
      isRoomResumeToken(resumeToken) &&
      (session.started
        ? session.players.some((player) => player.resumeToken === resumeToken)
        : this.getSocketForResumeToken(resumeToken) !== null);
    const status: RoomStatus = {
      roomCode,
      playerCount: this.getPlayerCount(),
      maxPlayers: MAX_PLAYERS_PER_ROOM,
      started: state.started,
      canReconnect,
      banned,
    };
    return Response.json(status, {
      headers: { "Cache-Control": "no-store" },
    });
  }

  private async startGame(
    socket: WebSocket,
    attachment: ConnectionAttachment,
  ): Promise<void> {
    const state = await this.getRoomState();
    if (state.started) {
      return;
    }

    if (state.hostClientId !== attachment.clientId) {
      this.sendRoomError(socket, attachment, "Only the host can start the game.");
      return;
    }

    if (state.players.length < MIN_PLAYERS_TO_START) {
      this.sendRoomError(
        socket,
        attachment,
        `At least ${MIN_PLAYERS_TO_START} players must be connected before the host can start.`,
      );
      return;
    }

    const previousMermaidSecret = (await this.getGameSession()).mermaidSecret;
    const seed = generateSessionSeed();
    const players = state.players.flatMap((player) => {
      const peer = this.getSocketForClient(player.clientId);
      if (!peer) {
        return [];
      }
      const peerAttachment: unknown = peer.deserializeAttachment();
      return isConnectionAttachment(peerAttachment)
        ? [
            {
              clientId: player.clientId,
              name: player.name,
              avatar: player.avatar,
              skinTone: player.skinTone,
              locationId: DEFAULT_ISLAND_LOCATION_ID,
              health: SURVIVAL_CONFIG.maxHealth,
              stamina: SURVIVAL_CONFIG.maxStamina,
              nextHealthLossAt: null,
              respawnAt: null,
              ...(isRoomResumeToken(peerAttachment.resumeToken)
                ? { resumeToken: peerAttachment.resumeToken }
                : {}),
            },
          ]
        : [];
    });
    const session = {
      started: true,
      phase: "active",
      seed,
      rngState: seed,
      progress: createInitialGameProgress(),
      launchVotes: [],
      launchResult: null,
      startedAt: Date.now(),
      activeChallenges: [],
      crewProject: createInitialCrewProject(),
      crewObjectives: createInitialCrewObjectives(seed),
      worldEventProgress: null,
      completedWorldEventIds: [],
      mermaidSecret: createMermaidSecret(previousMermaidSecret),
      players,
    } satisfies StoredGameSession;
    const startingInventories = new Map<string, PlayerInventory>();
    for (const player of players) {
      startingInventories.set(
        player.clientId,
        createStartingPlayerInventory(),
      );
    }
    await this.ctx.storage.transaction(async (transaction) => {
      await transaction.put("gameSession", session);
      await transaction.put(BOAT_STORAGE_KEY, createInitialBoatState());
      for (const [clientId, inventory] of startingInventories) {
        await transaction.put(this.getInventoryStorageKey(clientId), inventory);
      }
    });
    for (const player of players) {
      const peer = this.getSocketForClient(player.clientId);
      if (!peer) {
        continue;
      }
      const peerAttachment: unknown = peer.deserializeAttachment();
      if (!isConnectionAttachment(peerAttachment)) {
        throw new Error("A connected crew member has invalid connection state.");
      }
      const inventory = startingInventories.get(player.clientId);
      if (!inventory) {
        throw new Error("A starting inventory was not created for a crew member.");
      }
      this.sendInventoryState(peer, peerAttachment, inventory);
    }
    await this.touchRoom();
    await this.broadcastRoomState();
  }

  private async toggleLaunchVote(
    socket: WebSocket,
    attachment: ConnectionAttachment,
  ): Promise<void> {
    const session = await this.getGameSession();
    if (!session.started || session.phase !== "active") {
      this.sendRoomError(socket, attachment, "This crew is not preparing to launch.");
      return;
    }

    const voter = session.players.find(
      (player) => player.clientId === attachment.clientId,
    );
    if (!voter) {
      this.sendRoomError(socket, attachment, "Your crew member is not in this game.");
      return;
    }

    const boat = await this.getBoatState();
    if (!boat.components.hull) {
      this.sendRoomError(socket, attachment, "Build a hull before the crew can launch.");
      return;
    }

    const voting = !session.launchVotes.includes(attachment.clientId);
    const launchVotes = voting
      ? [...session.launchVotes, attachment.clientId]
      : session.launchVotes.filter((clientId) => clientId !== attachment.clientId);
    const nextSession: NormalizedGameSession = { ...session, launchVotes };
    const connectedPlayers = session.players.filter(
      (player) => this.getSocketForClient(player.clientId) !== null,
    );
    const allConnectedPlayersReady =
      connectedPlayers.length > 0 &&
      connectedPlayers.every((player) => launchVotes.includes(player.clientId));
    const readyCount = connectedPlayers.filter((player) =>
      launchVotes.includes(player.clientId),
    ).length;
    const voteMessage = voting
      ? `${voter.name} voted to launch (${readyCount}/${connectedPlayers.length}).`
      : `${voter.name} withdrew their launch vote (${readyCount}/${connectedPlayers.length}).`;

    if (allConnectedPlayersReady) {
      this.broadcastGameActionResult(
        attachment.roomId,
        `${voteMessage} The crew is setting sail.`,
      );
      await this.resolveLaunch(socket, attachment, nextSession, boat);
      return;
    }

    await this.ctx.storage.put("gameSession", nextSession);
    await this.touchRoom();
    await this.broadcastRoomState();
    this.broadcastGameActionResult(attachment.roomId, voteMessage);
  }

  private async resolveLaunch(
    socket: WebSocket,
    attachment: ConnectionAttachment,
    session: NormalizedGameSession,
    boat: BoatState,
  ): Promise<void> {
    const readiness = await this.getLaunchReadiness(session, boat);
    const random = createSessionRandom(session.rngState);
    const roll = Math.floor(random.next() * 100);
    const outcome =
      roll >= readiness.escapeChance
        ? "failed_escape"
        : roll < readiness.escapeChance * 0.6
          ? "safe_escape"
          : "costly_escape";
    const outcomeSummary =
      outcome === "safe_escape"
        ? "Your boat clears the reef and carries the whole crew into calm open water."
        : outcome === "costly_escape"
          ? "The boat makes it offshore, battered but afloat. Your crew escapes together."
          : "The boat cannot hold its course through the swell. The crew washes back ashore together.";
    const summary = readiness.mermaidBonus
      ? `${outcomeSummary} The mermaid's protection added ${readiness.mermaidBonus} percentage points to the escape chance.`
      : outcomeSummary;
    const result: LaunchResult = {
      outcome,
      seed: session.seed,
      roll,
      escapeChance: readiness.escapeChance,
      seaworthiness: calculateBoatAssessment(boat).seaworthiness,
      supplyBonus: readiness.supplyBonus,
      complicationPenalty: readiness.complicationPenalty,
      ...(readiness.mermaidBonus
        ? { mermaidBonus: readiness.mermaidBonus }
        : {}),
      crew: session.players.map((player) => player.name),
      installedComponents: BOAT_COMPONENT_CATEGORIES.flatMap((category) => {
        const component = boat.components[category];
        return component
          ? [`${category}: ${BOAT_COMPONENT_RECIPES[component.recipeId].name}`]
          : [];
      }),
      progress: session.progress,
      summary,
    };

    await this.ctx.storage.put("gameSession", {
      ...session,
      phase: "finished",
      rngState: random.state,
      launchResult: result,
    } satisfies StoredGameSession);
    await this.touchRoom();
    await this.broadcastRoomState();
    this.sendGameActionResult(socket, attachment, summary);
  }

  private async startRematch(
    socket: WebSocket,
    attachment: ConnectionAttachment,
  ): Promise<void> {
    const state = await this.getRoomState();
    if (state.hostClientId !== attachment.clientId) {
      this.sendRoomError(socket, attachment, "Only the host can start a rematch.");
      return;
    }

    const session = await this.getGameSession();
    if (!session.started || session.phase !== "finished") {
      this.sendRoomError(socket, attachment, "Finish this launch before starting a rematch.");
      return;
    }

    if (
      state.players.filter((player) => player.connected).length <
      MIN_PLAYERS_TO_START
    ) {
      await this.ctx.storage.put("gameSession", {
        ...session,
        started: false,
        phase: "lobby",
        launchVotes: [],
        launchResult: null,
        activeChallenges: [],
      } satisfies StoredGameSession);
      await this.touchRoom();
      await this.broadcastRoomState();
      this.sendGameActionResult(
        socket,
        attachment,
        "Not enough players remain for a new island. Your crew has returned to the lobby.",
      );
      return;
    }

    const seed = generateNextSessionSeed(session.seed);
    const nextSession: NormalizedGameSession = {
      ...session,
      phase: "active",
      seed,
      rngState: seed,
      progress: createInitialGameProgress(),
      launchVotes: [],
      launchResult: null,
      startedAt: Date.now(),
      activeChallenges: [],
      crewProject: createInitialCrewProject(),
      crewObjectives: createInitialCrewObjectives(seed),
      worldEventProgress: null,
      completedWorldEventIds: [],
      mermaidSecret: createMermaidSecret(session.mermaidSecret),
      players: session.players.map((player) => ({
        ...player,
        locationId: DEFAULT_ISLAND_LOCATION_ID,
        health: SURVIVAL_CONFIG.maxHealth,
        stamina: SURVIVAL_CONFIG.maxStamina,
        nextHealthLossAt: null,
        respawnAt: null,
      })),
    };
    const cooldowns = await this.ctx.storage.list({ prefix: "cooldown:" });
    await this.ctx.storage.transaction(async (transaction) => {
      await transaction.put("gameSession", nextSession);
      await transaction.put(BOAT_STORAGE_KEY, createInitialBoatState());
      await transaction.put(LOCATION_DROPS_STORAGE_KEY, []);
      if (cooldowns.size > 0) {
        await transaction.delete(Array.from(cooldowns.keys()));
      }
      for (const player of nextSession.players) {
        await transaction.put(
          this.getInventoryStorageKey(player.clientId),
          createStartingPlayerInventory(),
        );
      }
    });

    for (const player of nextSession.players) {
      const peer = this.getSocketForClient(player.clientId);
      if (!peer) {
        continue;
      }
      const peerAttachment: unknown = peer.deserializeAttachment();
      if (!isConnectionAttachment(peerAttachment)) {
        throw new Error("A connected crew member has invalid connection state.");
      }
      this.sendInventoryState(
        peer,
        peerAttachment,
        createStartingPlayerInventory(),
      );
    }
    await this.touchRoom();
    await this.broadcastRoomState();
    this.sendGameActionResult(socket, attachment, "A fresh island, a fresh start. Your crew is back at the wreck shore.");
  }

  private async updateProfile(
    socket: WebSocket,
    attachment: ConnectionAttachment,
    profile: IncomingPlayerProfile,
  ): Promise<void> {
    const name = normalizePlayerName(profile.name);
    const avatar = profile.avatar;
    const skinTone = profile.skinTone ?? DEFAULT_PLAYER_SKIN_TONE;
    if (
      !name ||
      !isPlayerAvatar(avatar) ||
      !isPlayerSkinTone(skinTone)
    ) {
      this.sendRoomError(
        socket,
        attachment,
        "Enter a valid player name, character, and skin tone.",
      );
      return;
    }

    socket.serializeAttachment({
      ...attachment,
      name,
      avatar,
      skinTone,
    } satisfies ConnectionAttachment);
    const session = await this.getGameSession();
    if (session.started) {
      await this.ctx.storage.put("gameSession", {
        ...session,
        players: session.players.map((player) =>
          player.clientId === attachment.clientId
            ? { ...player, name, avatar, skinTone }
            : player,
        ),
      } satisfies StoredGameSession);
    }
    await this.touchRoom();
    await this.broadcastRoomState();
  }

  private async sendPlayerInventory(
    socket: WebSocket,
    attachment: ConnectionAttachment,
  ): Promise<void> {
    if (!(await this.isRoomStarted())) {
      this.sendRoomError(
        socket,
        attachment,
        "Your pack is available once the game starts.",
      );
      return;
    }

    const inventory = await this.getPlayerInventory(attachment.clientId);
    this.sendInventoryState(socket, attachment, inventory);
  }

  private async consumeInventoryFood(
    socket: WebSocket,
    attachment: ConnectionAttachment,
    slotIndex: number,
  ): Promise<void> {
    const player = await this.getAliveStartedPlayer(socket, attachment);
    if (!player) {
      return;
    }

    const inventory = await this.getPlayerInventory(player.clientId);
    const slot = inventory.slots[slotIndex];
    if (!slot || !isSurvivalFood(slot.itemId)) {
      this.sendRoomError(socket, attachment, "Only coconuts and cooked fish can be eaten.");
      return;
    }

    const effects = SURVIVAL_CONFIG.food[slot.itemId];
    const health = Math.min(
      SURVIVAL_CONFIG.maxHealth,
      player.health + effects.health,
    );
    const stamina = Math.min(
      SURVIVAL_CONFIG.maxStamina,
      player.stamina + effects.stamina,
    );
    if (health === player.health && stamina === player.stamina) {
      this.sendRoomError(socket, attachment, "Your health and stamina are already full.");
      return;
    }

    const consumedInventory = removeInventorySlotQuantity(
      inventory,
      slotIndex,
      1,
    );
    if (!consumedInventory) {
      this.sendRoomError(socket, attachment, "That food is no longer in your pack.");
      return;
    }

    const session = await this.getGameSession();
    const players = session.players.map((entry) =>
      entry.clientId === player.clientId
        ? {
            ...entry,
            health,
            stamina,
            nextHealthLossAt:
              stamina >= EXHAUSTION_STAMINA_THRESHOLD
                ? null
                : entry.nextHealthLossAt ??
                  Date.now() + SURVIVAL_CONFIG.exhaustionDamageIntervalMs,
          }
        : entry,
    );
    await this.ctx.storage.transaction(async (transaction) => {
      await transaction.put(
        this.getInventoryStorageKey(player.clientId),
        consumedInventory,
      );
      await transaction.put("gameSession", {
        ...session,
        players,
      } satisfies StoredGameSession);
    });
    await this.touchRoom();
    this.sendInventoryState(socket, attachment, consumedInventory);
    await this.broadcastRoomState();
    this.sendGameActionResult(
      socket,
      attachment,
      `Ate ${INVENTORY_ITEMS[slot.itemId].name}.`,
    );
  }

  private async travelPlayer(
    socket: WebSocket,
    attachment: ConnectionAttachment,
    locationId: IslandLocationId,
  ): Promise<void> {
    await this.processSurvivalDeadlines(Date.now());
    const session = await this.getGameSession();
    if (!session.started || session.phase !== "active") {
      this.sendRoomError(
        socket,
        attachment,
        "You can travel while the crew is exploring the island.",
      );
      return;
    }

    const movingPlayer = session.players.find(
      (player) => player.clientId === attachment.clientId,
    );
    if (!movingPlayer) {
      this.sendRoomError(socket, attachment, "Your crew member is not in this game.");
      return;
    }
    if (movingPlayer.health <= 0 || movingPlayer.respawnAt !== null) {
      this.sendRoomError(socket, attachment, "You are downed and cannot travel yet.");
      return;
    }
    const currentLocationId =
      movingPlayer.locationId ?? DEFAULT_ISLAND_LOCATION_ID;
    if (currentLocationId === locationId) {
      return;
    }
    if (!areIslandLocationsAdjacent(currentLocationId, locationId)) {
      this.sendRoomError(
        socket,
        attachment,
        "You can only travel to a directly connected nearby location.",
      );
      return;
    }
    if (movingPlayer.stamina < SURVIVAL_CONFIG.travelStaminaCost) {
      this.sendRoomError(
        socket,
        attachment,
        `Travel requires ${SURVIVAL_CONFIG.travelStaminaCost} stamina.`,
      );
      return;
    }

    const now = Date.now();
    const stamina = movingPlayer.stamina - SURVIVAL_CONFIG.travelStaminaCost;
    const players = session.players.map((player) =>
      player.clientId === attachment.clientId
        ? {
            ...player,
            locationId,
            stamina,
            nextHealthLossAt:
              stamina < EXHAUSTION_STAMINA_THRESHOLD
                ? now + SURVIVAL_CONFIG.exhaustionDamageIntervalMs
                : null,
          }
        : player,
    );

    await this.ctx.storage.put("gameSession", {
      ...session,
      players,
      activeChallenges: session.activeChallenges.filter(
        (challenge) => challenge.clientId !== attachment.clientId,
      ),
      progress: recordGameAction(session.progress, locationId),
    } satisfies StoredGameSession);
    await this.touchRoom();
    await this.broadcastRoomState();
  }

  private async movePlayerInventory(
    socket: WebSocket,
    attachment: ConnectionAttachment,
    command: { type: "inventory_move"; fromSlot: number; toSlot: number },
  ): Promise<void> {
    await this.processSurvivalDeadlines(Date.now());
    const session = await this.getGameSession();
    if (!session.started || session.phase !== "active") {
      this.sendRoomError(
        socket,
        attachment,
        session.phase === "finished"
          ? "Your pack is locked after launch. Start a rematch to play again."
          : "Your pack is available once the game starts.",
      );
      return;
    }
    const player = session.players.find(
      (entry) => entry.clientId === attachment.clientId,
    );
    if (!player || player.health <= 0 || player.respawnAt !== null) {
      this.sendRoomError(socket, attachment, "You are downed and cannot manage your pack yet.");
      return;
    }

    const inventory = await this.getPlayerInventory(attachment.clientId);
    const movedInventory = moveInventorySlots(
      inventory,
      command.fromSlot,
      command.toSlot,
    );
    if (movedInventory !== inventory) {
      await this.ctx.storage.put(
        this.getInventoryStorageKey(attachment.clientId),
        movedInventory,
      );
    }
    this.sendInventoryState(socket, attachment, movedInventory);
  }

  private async dropPlayerInventoryItem(
    socket: WebSocket,
    attachment: ConnectionAttachment,
    command: { type: "inventory_drop"; slotIndex: number; quantity: number },
  ): Promise<void> {
    const player = await this.getAliveStartedPlayer(socket, attachment);
    if (!player) {
      return;
    }

    const session = await this.getGameSession();
    const inventory = await this.getPlayerInventory(player.clientId);
    const droppedInventory = removeInventorySlotQuantity(
      inventory,
      command.slotIndex,
      command.quantity,
    );
    if (!droppedInventory) {
      this.sendRoomError(socket, attachment, "That item is no longer in your pack.");
      return;
    }

    const locationId = player.locationId ?? DEFAULT_ISLAND_LOCATION_ID;
    const slot = inventory.slots[command.slotIndex];
    if (!slot) {
      this.sendRoomError(socket, attachment, "That item is no longer in your pack.");
      return;
    }

    const locationDrops = await this.getLocationDrops();
    const nextDrops = addLocationDrops(locationDrops, {
      locationId,
      itemId: slot.itemId,
      quantity: command.quantity,
      droppedBy: player.name,
    });
    if (!nextDrops) {
      this.sendRoomError(
        socket,
        attachment,
        "There is no space to leave more items at this location.",
      );
      return;
    }

    await this.ctx.storage.transaction(async (transaction) => {
      await transaction.put(
        this.getInventoryStorageKey(player.clientId),
        droppedInventory,
      );
      await transaction.put(LOCATION_DROPS_STORAGE_KEY, nextDrops);
      await transaction.put("gameSession", {
        ...session,
        progress: recordGameAction(
          session.progress,
          player.locationId ?? DEFAULT_ISLAND_LOCATION_ID,
        ),
      } satisfies StoredGameSession);
    });
    await this.touchRoom();
    this.sendInventoryState(socket, attachment, droppedInventory);
    await this.broadcastRoomState();
    this.sendGameActionResult(
      socket,
      attachment,
      `Left ${command.quantity} × ${INVENTORY_ITEMS[slot.itemId].name} here for the crew.`,
    );
  }

  private async givePlayerInventoryItem(
    socket: WebSocket,
    attachment: ConnectionAttachment,
    command: {
      type: "inventory_give";
      slotIndex: number;
      quantity: number;
      targetClientId: string;
    },
  ): Promise<void> {
    const player = await this.getAliveStartedPlayer(socket, attachment);
    if (!player) {
      return;
    }
    if (command.targetClientId === player.clientId) {
      this.sendRoomError(socket, attachment, "Choose another crew member.");
      return;
    }

    const session = await this.getGameSession();
    const target = session.players.find(
      (entry) => entry.clientId === command.targetClientId,
    );
    const targetSocket = target
      ? this.getSocketForClient(target.clientId)
      : null;
    if (
      !target ||
      !targetSocket ||
      targetSocket.readyState !== WebSocket.OPEN ||
      target.health <= 0 ||
      target.respawnAt !== null
    ) {
      this.sendRoomError(socket, attachment, "That crew member is not available to receive items.");
      return;
    }
    if (
      (target.locationId ?? DEFAULT_ISLAND_LOCATION_ID) !==
      (player.locationId ?? DEFAULT_ISLAND_LOCATION_ID)
    ) {
      this.sendRoomError(socket, attachment, "You must be together to hand off items.");
      return;
    }

    const targetAttachmentValue: unknown = targetSocket.deserializeAttachment();
    if (!isConnectionAttachment(targetAttachmentValue)) {
      this.sendRoomError(socket, attachment, "That crew member's connection is not ready.");
      return;
    }

    const sourceInventory = await this.getPlayerInventory(player.clientId);
    const sourceSlot = sourceInventory.slots[command.slotIndex];
    if (!sourceSlot || sourceSlot.quantity < command.quantity) {
      this.sendRoomError(socket, attachment, "That item is no longer in your pack.");
      return;
    }
    const nextSource = removeInventorySlotQuantity(
      sourceInventory,
      command.slotIndex,
      command.quantity,
    );
    if (!nextSource) {
      this.sendRoomError(socket, attachment, "Choose a valid item quantity.");
      return;
    }

    const targetInventory = await this.getPlayerInventory(target.clientId);
    const addition = addInventoryItems(
      targetInventory,
      sourceSlot.itemId,
      command.quantity,
    );
    if (addition.remaining > 0) {
      this.sendRoomError(
        socket,
        attachment,
        `${target.name}'s pack does not have enough room for that handoff.`,
      );
      return;
    }

    const locationId = player.locationId ?? DEFAULT_ISLAND_LOCATION_ID;
    await this.ctx.storage.transaction(async (transaction) => {
      await transaction.put(
        this.getInventoryStorageKey(player.clientId),
        nextSource,
      );
      await transaction.put(
        this.getInventoryStorageKey(target.clientId),
        addition.inventory,
      );
      await transaction.put("gameSession", {
        ...session,
        progress: recordGameAction(session.progress, locationId),
      } satisfies StoredGameSession);
    });
    await this.touchRoom();
    this.sendInventoryState(socket, attachment, nextSource);
    this.sendInventoryState(
      targetSocket,
      targetAttachmentValue,
      addition.inventory,
    );
    await this.broadcastRoomState();
    this.sendGameActionResult(
      socket,
      attachment,
      `Handed ${command.quantity} × ${INVENTORY_ITEMS[sourceSlot.itemId].name} to ${target.name}.`,
    );
    this.sendGameActionResult(
      targetSocket,
      targetAttachmentValue,
      `You received ${command.quantity} × ${INVENTORY_ITEMS[sourceSlot.itemId].name} from ${player.name}.`,
    );
  }

  private async pickUpLocationItem(
    socket: WebSocket,
    attachment: ConnectionAttachment,
    dropId: string,
  ): Promise<void> {
    const player = await this.getAliveStartedPlayer(socket, attachment);
    if (!player) {
      return;
    }

    const locationId = player.locationId ?? DEFAULT_ISLAND_LOCATION_ID;
    const locationDrops = await this.getLocationDrops();
    const drop = locationDrops.find(
      (entry) => entry.dropId === dropId && entry.locationId === locationId,
    );
    if (!drop) {
      this.sendRoomError(
        socket,
        attachment,
        "That item is no longer at your current location.",
      );
      return;
    }

    const inventory = await this.getPlayerInventory(player.clientId);
    const addition = addInventoryItems(
      inventory,
      drop.itemId,
      drop.quantity,
    );
    if (addition.added === 0) {
      this.sendRoomError(socket, attachment, "Your pack is full.");
      return;
    }

    const nextDrops =
      addition.remaining > 0
        ? locationDrops.map((entry) =>
            entry.dropId === dropId
              ? { ...entry, quantity: addition.remaining }
              : entry,
          )
        : locationDrops.filter((entry) => entry.dropId !== dropId);
    const session = await this.getGameSession();
    await this.ctx.storage.transaction(async (transaction) => {
      await transaction.put(
        this.getInventoryStorageKey(player.clientId),
        addition.inventory,
      );
      await transaction.put(LOCATION_DROPS_STORAGE_KEY, nextDrops);
      await transaction.put("gameSession", {
        ...session,
        progress: recordGameAction(session.progress, locationId),
      } satisfies StoredGameSession);
    });
    await this.touchRoom();
    this.sendInventoryState(socket, attachment, addition.inventory);
    await this.broadcastRoomState();
    this.sendGameActionResult(
      socket,
      attachment,
      `Picked up ${addition.added} × ${INVENTORY_ITEMS[drop.itemId].name}.`,
    );
  }

  private async searchLocation(
    socket: WebSocket,
    attachment: ConnectionAttachment,
  ): Promise<void> {
    const player = await this.getAliveStartedPlayer(socket, attachment);
    if (!player) {
      return;
    }

    const locationId = player.locationId ?? DEFAULT_ISLAND_LOCATION_ID;
    if (player.stamina < SURVIVAL_CONFIG.searchStaminaCost) {
      this.sendRoomError(
        socket,
        attachment,
        `Searching requires ${SURVIVAL_CONFIG.searchStaminaCost} stamina.`,
      );
      return;
    }
    if (
      !(await this.checkActionCooldown(
        socket,
        attachment,
        "search",
        locationId,
      ))
    ) {
      return;
    }

    const session = await this.getGameSession();
    const now = Date.now();
    const activeChallenges = session.activeChallenges.filter(
      (challenge) => challenge.expiresAt >= now,
    );
    if (activeChallenges.some((challenge) => challenge.clientId === player.clientId)) {
      this.sendRoomError(
        socket,
        attachment,
        "Finish your current scavenging attempt before searching again.",
      );
      return;
    }

    const random = createSessionRandom(session.rngState);
    const targetAt =
      now +
      GAMEPLAY_CONFIG.scavenging.challengeTargetMinOffsetMs +
      Math.floor(
        random.next() * GAMEPLAY_CONFIG.scavenging.challengeTargetRangeMs,
      );
    const challenge: ScavengeChallenge = {
      challengeId: crypto.randomUUID(),
      clientId: player.clientId,
      locationId,
      kind: getScavengeChallengeKind(locationId),
      startedAt: now,
      targetAt,
      expiresAt:
        now + GAMEPLAY_CONFIG.scavenging.challengeDurationMs,
      windowMs: GAMEPLAY_CONFIG.scavenging.challengeWindowMs,
    };
    const stamina = player.stamina - SURVIVAL_CONFIG.searchStaminaCost;
    const players = session.players.map((entry) =>
      entry.clientId === player.clientId
        ? {
            ...entry,
            stamina,
            nextHealthLossAt:
              stamina < EXHAUSTION_STAMINA_THRESHOLD
                ? now + SURVIVAL_CONFIG.exhaustionDamageIntervalMs
                : null,
          }
        : entry,
    );
    await this.ctx.storage.transaction(async (transaction) => {
      await transaction.put("gameSession", {
        ...session,
        players,
        activeChallenges: [...activeChallenges, challenge],
        rngState: random.state,
      } satisfies StoredGameSession);
      await transaction.put(
        this.getActionCooldownKey(player.clientId, "search", locationId),
        now + ACTION_COOLDOWN_DURATIONS_MS.search,
      );
    });
    await this.touchRoom();
    await this.broadcastRoomState();
    this.sendGameActionResult(
      socket,
      attachment,
      "A supply is in reach. Time your grab when the marker crosses the bright band.",
    );
  }

  private async resolveScavengeChallenge(
    socket: WebSocket,
    attachment: ConnectionAttachment,
    challengeId: string,
  ): Promise<void> {
    const player = await this.getAliveStartedPlayer(socket, attachment);
    if (!player) {
      return;
    }
    const session = await this.getGameSession();
    const challenge = session.activeChallenges.find(
      (entry) =>
        entry.clientId === player.clientId &&
        entry.challengeId === challengeId,
    );
    if (!challenge) {
      this.sendRoomError(socket, attachment, "That scavenging attempt has expired.");
      return;
    }

    const now = Date.now();
    const challengeConfig = GAMEPLAY_CONFIG.scavenging;
    const loops =
      challenge.expiresAt - challenge.startedAt ===
      challengeConfig.challengeDurationMs
        ? challengeConfig.challengeLoopCount
        : 1;
    const nearestLoop = Math.round(
      (now - challenge.targetAt) / challengeConfig.challengeLoopDurationMs,
    );
    const targetLoopIsValid = nearestLoop >= 0 && nearestLoop < loops;
    const nearestTargetAt =
      challenge.targetAt +
      Math.max(0, Math.min(loops - 1, nearestLoop)) *
        challengeConfig.challengeLoopDurationMs;
    const timingDifference = targetLoopIsValid
      ? Math.abs(now - nearestTargetAt)
      : Number.POSITIVE_INFINITY;
    const success =
      now <= challenge.expiresAt &&
      timingDifference <= challenge.windowMs / 2;
    const activeChallenges = session.activeChallenges.filter(
      (entry) => entry.challengeId !== challenge.challengeId,
    );
    const locationId = challenge.locationId;
    if (!success) {
      const searchStaminaCost = getScavengeStaminaCost("miss");
      await this.ctx.storage.put("gameSession", {
        ...session,
        activeChallenges,
        progress: recordGameAction(session.progress, locationId, {
          searches: 1,
        }),
      } satisfies StoredGameSession);
      await this.broadcastRoomState();
      this.sendGameActionResult(
        socket,
        attachment,
        `The opening passed; no loot. ${searchStaminaCost} stamina spent. The next search will take a fresh look.`,
      );
      return;
    }

    const perfect =
      timingDifference <=
      GAMEPLAY_CONFIG.scavenging.challengePerfectWindowMs / 2;
    const bonus =
      timingDifference <=
      GAMEPLAY_CONFIG.scavenging.challengeBonusWindowMs / 2;
    const searchStaminaCost = getScavengeStaminaCost(
      perfect ? "perfect" : bonus ? "bonus" : "normal",
    );
    const staminaRefund =
      SURVIVAL_CONFIG.searchStaminaCost - searchStaminaCost;
    const players = staminaRefund > 0
      ? session.players.map((entry) => {
          if (entry.clientId !== player.clientId) {
            return entry;
          }
          const stamina = Math.min(
            SURVIVAL_CONFIG.maxStamina,
            player.stamina + staminaRefund,
          );
          return {
            ...entry,
            stamina,
            nextHealthLossAt:
              stamina >= EXHAUSTION_STAMINA_THRESHOLD
                ? null
                : entry.nextHealthLossAt,
          };
        })
      : session.players;
    const random = createSessionRandom(session.rngState);
    const found = rollSearchLoot(locationId, random.next);
    const mermaidSearchDiscoveryChancePercent =
      locationId !== session.mermaidSecret.locationId
        ? 0
        : perfect
          ? session.mermaidSecret.perfectSearchChancePercent
          : bonus
            ? session.mermaidSecret.almostPerfectSearchChancePercent
            : 0;
    const extraQuantity = perfect
      ? GAMEPLAY_CONFIG.scavenging.challengePerfectQuantity
      : bonus
        ? GAMEPLAY_CONFIG.scavenging.challengeBonusQuantity
        : 0;
    const worldEvent = getActiveWorldEvent(
      session.seed,
      session.startedAt,
      now,
    );
    const crewObjectives: CrewObjectivesState = {
      objectives: session.crewObjectives.objectives.map((objective) => {
        const definition = CREW_OBJECTIVE_DEFINITIONS[objective.id];
        if (
          definition.locationId !== locationId ||
          objective.scoutedBy.includes(player.clientId)
        ) {
          return objective;
        }
        const scoutedBy = [...objective.scoutedBy, player.clientId];
        const materialsCompleted = Object.entries(
          definition.requirements,
        ).every(
          ([itemId, quantity]) =>
            objective.contributions[itemId as InventoryItemId] === quantity,
        );
        return {
          ...objective,
          scoutedBy,
          completed: materialsCompleted,
        };
      }),
    };
    const activeEventProgress =
      worldEvent?.locationId === locationId
        ? session.worldEventProgress?.eventId === worldEvent.id
          ? session.worldEventProgress
          : createInitialWorldEventProgress(worldEvent.id)
        : null;
    const worldEventProgress =
      worldEvent && activeEventProgress
        ? {
            ...activeEventProgress,
            scoutedBy: activeEventProgress.scoutedBy.includes(player.clientId)
              ? activeEventProgress.scoutedBy
              : [...activeEventProgress.scoutedBy, player.clientId],
            completed: activeEventProgress.suppliedBy.length > 0,
          }
        : session.worldEventProgress;
    const eventTaskCompleted =
      worldEvent?.locationId === locationId &&
      worldEventProgress?.eventId === worldEvent.id &&
      worldEventProgress.completed;
    const completedCrewObjectives = crewObjectives.objectives.filter(
      (objective) =>
        objective.completed &&
        !session.crewObjectives.objectives.some(
          (previous) =>
            previous.id === objective.id && previous.completed,
        ),
    );
    const completedWorldEventTask =
      eventTaskCompleted &&
      !activeEventProgress?.completed &&
      worldEvent
        ? worldEvent
        : null;
    const mermaidDiscovered =
      !session.mermaidSecret.discovered &&
      mermaidSearchDiscoveryChancePercent > 0 &&
      random.next() * 100 < mermaidSearchDiscoveryChancePercent;
    const mermaidSecret = mermaidDiscovered
      ? { ...session.mermaidSecret, discovered: true }
      : session.mermaidSecret;
    const sharedQuestAnnouncements = [
      ...completedCrewObjectives.map((objective) => {
        const definition = CREW_OBJECTIVE_DEFINITIONS[objective.id];
        return `${player.name} completed ${definition.title}. The crew gains +${GAMEPLAY_CONFIG.crewObjectives.escapeBonus}% escape chance.`;
      }),
      ...(completedWorldEventTask
        ? [
            `${player.name} completed ${completedWorldEventTask.title}. The crew gains +${GAMEPLAY_CONFIG.worldEvents.taskEscapeBonus}% escape chance.`,
          ]
        : []),
      ...(mermaidDiscovered
        ? [
            `A mermaid has been found at ${getIslandLocation(locationId).name}! She asks the entire crew to bring her the offerings she seeks.`,
          ]
        : []),
    ];
    const completedWorldEventIds =
      eventTaskCompleted &&
      worldEvent &&
      !session.completedWorldEventIds.includes(worldEvent.id)
        ? [...session.completedWorldEventIds, worldEvent.id]
        : session.completedWorldEventIds;
    const rewards = [
      {
        itemId: found.itemId,
        quantity: found.quantity + extraQuantity,
      },
      ...(worldEvent?.locationId === locationId
        ? [{ itemId: worldEvent.bonusItemId, quantity: 1 }]
        : []),
    ];
    const complication = perfect ? null : rollSearchComplication(random.next);
    const inventory = await this.getPlayerInventory(player.clientId);
    let updatedInventory = inventory;
    let nextDrops = await this.getLocationDrops();
    let packedQuantity = 0;
    let spilledQuantity = 0;
    let totalQuantity = 0;
    for (const reward of rewards) {
      const addition = addInventoryItems(
        updatedInventory,
        reward.itemId,
        reward.quantity,
      );
      updatedInventory = addition.inventory;
      packedQuantity += addition.added;
      spilledQuantity += addition.remaining;
      totalQuantity += reward.quantity;
      if (addition.remaining > 0) {
        const updatedDrops = addLocationDrops(nextDrops, {
            locationId,
            itemId: reward.itemId,
            quantity: addition.remaining,
            droppedBy: player.name,
          });
        if (!updatedDrops) {
          this.sendRoomError(
            socket,
            attachment,
            "The shared pile here is full. Pick up some items before scavenging again.",
          );
          return;
        }
        nextDrops = updatedDrops;
      }
    }

    await this.ctx.storage.transaction(async (transaction) => {
      if (updatedInventory !== inventory) {
        await transaction.put(
          this.getInventoryStorageKey(player.clientId),
          updatedInventory,
        );
      }
      if (spilledQuantity > 0) {
        await transaction.put(LOCATION_DROPS_STORAGE_KEY, nextDrops);
      }
      await transaction.put("gameSession", {
        ...session,
        players,
        activeChallenges,
        rngState: random.state,
        crewObjectives,
        worldEventProgress,
        completedWorldEventIds,
        mermaidSecret,
        progress: recordGameAction(session.progress, locationId, {
          searches: 1,
          itemsFound: totalQuantity,
          complication: complication !== null,
        }),
      } satisfies StoredGameSession);
    });
    await this.touchRoom();
    this.sendInventoryState(socket, attachment, updatedInventory);
    await this.broadcastRoomState();
    const sharedQuestAnnouncement = sharedQuestAnnouncements.join(" ");
    if (sharedQuestAnnouncement) {
      this.broadcastGameActionResult(
        attachment.roomId,
        sharedQuestAnnouncement,
      );
    }
    const packed = packedQuantity
      ? `Added ${packedQuantity} to your pack.`
      : "Your pack was full, so it was left here for the crew.";
    const spilled = spilledQuantity
      ? ` ${spilledQuantity} more are in the shared pile.`
      : "";
    const rewardSummary = rewards
      .map(
        (reward) =>
          `${reward.quantity} × ${INVENTORY_ITEMS[reward.itemId].name}`,
      )
      .join(" and ");
    const resultLabel = perfect
      ? "Perfect salvage"
      : bonus
        ? "Great find"
        : "Good find";
    this.sendGameActionResult(
      socket,
      attachment,
      `${resultLabel} (${searchStaminaCost} stamina spent): ${rewardSummary}. ${packed}${spilled}${worldEvent?.locationId === locationId ? ` ${worldEvent.title} supplied an extra item.` : ""}${complication ? ` ${complication}` : ""}${sharedQuestAnnouncement ? ` ${sharedQuestAnnouncement}` : ""}`,
    );
  }

  private async contributeToCrewProject(
    socket: WebSocket,
    attachment: ConnectionAttachment,
    itemId: InventoryItemId,
  ): Promise<void> {
    const player = await this.getAliveStartedPlayer(socket, attachment);
    if (!player) {
      return;
    }
    const session = await this.getGameSession();
    const requirements = GAMEPLAY_CONFIG.crewProject.requirements;
    if (!Object.prototype.hasOwnProperty.call(requirements, itemId)) {
      this.sendRoomError(socket, attachment, "That item is not needed for the crew project.");
      return;
    }
    if (session.crewProject.completed) {
      this.sendRoomError(socket, attachment, "The crew project is already complete.");
      return;
    }

    const required = requirements[itemId as keyof typeof requirements];
    const alreadyContributed = session.crewProject.contributions[itemId] ?? 0;
    const remaining = required - alreadyContributed;
    const inventory = await this.getPlayerInventory(player.clientId);
    const quantity = Math.min(remaining, countInventoryItem(inventory, itemId));
    if (quantity <= 0) {
      this.sendRoomError(
        socket,
        attachment,
        `You need ${INVENTORY_ITEMS[itemId].name} to contribute.`,
      );
      return;
    }

    const nextInventory = consumeInventoryItems(inventory, [
      { itemId, quantity },
    ]);
    if (!nextInventory) {
      this.sendRoomError(socket, attachment, "Those materials are no longer in your pack.");
      return;
    }
    const contributions = {
      ...session.crewProject.contributions,
      [itemId]: alreadyContributed + quantity,
    };
    const completed = Object.entries(requirements).every(
      ([requiredItemId, requiredQuantity]) =>
        contributions[requiredItemId as InventoryItemId] === requiredQuantity,
    );
    const crewProject: CrewProjectState = {
      contributions,
      contributors: session.crewProject.contributors.includes(player.clientId)
        ? session.crewProject.contributors
        : [...session.crewProject.contributors, player.clientId],
      completed,
    };
    const locationId = player.locationId ?? DEFAULT_ISLAND_LOCATION_ID;

    await this.ctx.storage.transaction(async (transaction) => {
      await transaction.put(
        this.getInventoryStorageKey(player.clientId),
        nextInventory,
      );
      await transaction.put("gameSession", {
        ...session,
        crewProject,
        progress: recordGameAction(session.progress, locationId),
      } satisfies StoredGameSession);
    });
    await this.touchRoom();
    this.sendInventoryState(socket, attachment, nextInventory);
    await this.broadcastRoomState();
    if (completed) {
      this.broadcastGameActionResult(
        attachment.roomId,
        `${player.name} completed the rescue beacon! The crew gains +${GAMEPLAY_CONFIG.crewProject.escapeBonus}% escape chance.`,
      );
    } else {
      this.sendGameActionResult(
        socket,
        attachment,
        `Contributed ${quantity} × ${INVENTORY_ITEMS[itemId].name} to the rescue beacon.`,
      );
    }
  }

  private async contributeToCrewObjective(
    socket: WebSocket,
    attachment: ConnectionAttachment,
    objectiveId: CrewObjectiveId,
    itemId: InventoryItemId,
  ): Promise<void> {
    const player = await this.getAliveStartedPlayer(socket, attachment);
    if (!player) {
      return;
    }

    const session = await this.getGameSession();
    const objective = session.crewObjectives.objectives.find(
      (entry) => entry.id === objectiveId,
    );
    if (!objective) {
      this.sendRoomError(socket, attachment, "That crew objective is unavailable.");
      return;
    }
    if (objective.completed) {
      this.sendRoomError(socket, attachment, "That crew objective is already complete.");
      return;
    }

    const requirements = CREW_OBJECTIVE_DEFINITIONS[objectiveId].requirements;
    const required = Object.entries(requirements).find(
      ([requiredItemId]) => requiredItemId === itemId,
    )?.[1];
    if (required === undefined) {
      this.sendRoomError(socket, attachment, "That material is not needed for this objective.");
      return;
    }
    const alreadyContributed = objective.contributions[itemId] ?? 0;
    const remaining = required - alreadyContributed;
    const inventory = await this.getPlayerInventory(player.clientId);
    const quantity = Math.min(remaining, countInventoryItem(inventory, itemId));
    if (quantity <= 0) {
      this.sendRoomError(
        socket,
        attachment,
        `You need ${INVENTORY_ITEMS[itemId].name} to contribute.`,
      );
      return;
    }

    const nextInventory = consumeInventoryItems(inventory, [
      { itemId, quantity },
    ]);
    if (!nextInventory) {
      this.sendRoomError(socket, attachment, "Those materials are no longer in your pack.");
      return;
    }

    const contributions = {
      ...objective.contributions,
      [itemId]: alreadyContributed + quantity,
    };
    const scoutCompleted = objective.scoutedBy.length > 0;
    const materialsCompleted = Object.entries(requirements).every(
      ([requiredItemId, requiredQuantity]) =>
        contributions[requiredItemId as InventoryItemId] === requiredQuantity,
    );
    const updatedObjective: CrewObjectiveProgress = {
      ...objective,
      contributions,
      contributors: objective.contributors.includes(player.clientId)
        ? objective.contributors
        : [...objective.contributors, player.clientId],
      completed: scoutCompleted && materialsCompleted,
    };
    const crewObjectives: CrewObjectivesState = {
      objectives: session.crewObjectives.objectives.map((entry) =>
        entry.id === objectiveId ? updatedObjective : entry,
      ),
    };

    await this.ctx.storage.transaction(async (transaction) => {
      await transaction.put(
        this.getInventoryStorageKey(player.clientId),
        nextInventory,
      );
      await transaction.put("gameSession", {
        ...session,
        crewObjectives,
        progress: recordGameAction(
          session.progress,
          player.locationId ?? DEFAULT_ISLAND_LOCATION_ID,
        ),
      } satisfies StoredGameSession);
    });
    await this.touchRoom();
    this.sendInventoryState(socket, attachment, nextInventory);
    await this.broadcastRoomState();
    if (updatedObjective.completed) {
      this.broadcastGameActionResult(
        attachment.roomId,
        `${player.name} completed ${CREW_OBJECTIVE_DEFINITIONS[objectiveId].title}! The crew gains +${GAMEPLAY_CONFIG.crewObjectives.escapeBonus}% escape chance.`,
      );
    } else {
      this.sendGameActionResult(
        socket,
        attachment,
        `Contributed ${quantity} × ${INVENTORY_ITEMS[itemId].name} to ${CREW_OBJECTIVE_DEFINITIONS[objectiveId].title}.`,
      );
    }
  }

  private async contributeToWorldEvent(
    socket: WebSocket,
    attachment: ConnectionAttachment,
    itemId: InventoryItemId,
  ): Promise<void> {
    const player = await this.getAliveStartedPlayer(socket, attachment);
    if (!player) {
      return;
    }

    const session = await this.getGameSession();
    const now = Date.now();
    const event = getActiveWorldEvent(session.seed, session.startedAt, now);
    if (!event) {
      this.sendRoomError(socket, attachment, "That island event has ended.");
      return;
    }
    if (
      (player.locationId ?? DEFAULT_ISLAND_LOCATION_ID) !== event.locationId
    ) {
      this.sendRoomError(
        socket,
        attachment,
        `Bring event supplies to ${getIslandLocation(event.locationId).name}.`,
      );
      return;
    }
    if (itemId !== event.supportItemId) {
      this.sendRoomError(
        socket,
        attachment,
        `This event needs ${INVENTORY_ITEMS[event.supportItemId].name}.`,
      );
      return;
    }

    const eventProgress =
      session.worldEventProgress?.eventId === event.id
        ? session.worldEventProgress
        : createInitialWorldEventProgress(event.id);
    if (eventProgress.suppliedBy.length > 0) {
      this.sendRoomError(socket, attachment, "The crew has already supplied this event.");
      return;
    }

    const inventory = await this.getPlayerInventory(player.clientId);
    const nextInventory = consumeInventoryItems(inventory, [
      { itemId, quantity: 1 },
    ]);
    if (!nextInventory) {
      this.sendRoomError(
        socket,
        attachment,
        `You need ${INVENTORY_ITEMS[itemId].name} to contribute.`,
      );
      return;
    }

    const suppliedBy = [player.clientId];
    const completed = eventProgress.scoutedBy.length > 0;
    const nextEventProgress: WorldEventProgress = {
      ...eventProgress,
      suppliedBy,
      completed,
    };
    const completedWorldEventIds =
      completed && !session.completedWorldEventIds.includes(event.id)
        ? [...session.completedWorldEventIds, event.id]
        : session.completedWorldEventIds;
    await this.ctx.storage.transaction(async (transaction) => {
      await transaction.put(
        this.getInventoryStorageKey(player.clientId),
        nextInventory,
      );
      await transaction.put("gameSession", {
        ...session,
        worldEventProgress: nextEventProgress,
        completedWorldEventIds,
        progress: recordGameAction(
          session.progress,
          player.locationId ?? DEFAULT_ISLAND_LOCATION_ID,
        ),
      } satisfies StoredGameSession);
    });
    await this.touchRoom();
    this.sendInventoryState(socket, attachment, nextInventory);
    await this.broadcastRoomState();
    if (completed) {
      this.broadcastGameActionResult(
        attachment.roomId,
        `${player.name} completed ${event.title}! The crew gains +${GAMEPLAY_CONFIG.worldEvents.taskEscapeBonus}% escape chance.`,
      );
    } else {
      this.sendGameActionResult(
        socket,
        attachment,
        `Supplied ${event.title}. Scout the site with a successful search to finish the crew task.`,
      );
    }
  }

  private async contributeToMermaidBargain(
    socket: WebSocket,
    attachment: ConnectionAttachment,
    itemId: InventoryItemId,
    quantity: number,
  ): Promise<void> {
    const player = await this.getAliveStartedPlayer(socket, attachment);
    if (!player) {
      return;
    }

    const session = await this.getGameSession();
    const secret = session.mermaidSecret;
    if (!secret.discovered || secret.dealMade) {
      this.sendRoomError(socket, attachment, "The mermaid's bargain is unavailable.");
      return;
    }
    const recipe = getMermaidBargainRecipe(secret.recipeId);
    const requiredQuantity = recipe.requirements[itemId] ?? 0;
    const contributedQuantity = secret.contributions[itemId] ?? 0;
    const remainingQuantity = requiredQuantity - contributedQuantity;
    if (requiredQuantity === 0 || quantity > remainingQuantity) {
      this.sendRoomError(
        socket,
        attachment,
        "That item or quantity is not part of the mermaid's remaining request.",
      );
      return;
    }
    if ((player.locationId ?? DEFAULT_ISLAND_LOCATION_ID) !== secret.locationId) {
      this.sendRoomError(
        socket,
        attachment,
        `Return to ${getIslandLocation(secret.locationId).name} to contribute the offerings.`,
      );
      return;
    }

    const inventoryKey = this.getInventoryStorageKey(player.clientId);
    const contribution = await this.ctx.storage.transaction(
      async (transaction) => {
        const storedSession = await transaction.get<unknown>("gameSession");
        const storedInventory = await transaction.get<unknown>(inventoryKey);
        if (!isStoredGameSession(storedSession)) {
          throw new Error("Stored game session state is invalid.");
        }
        if (!isPlayerInventory(storedInventory)) {
          throw new Error("Stored player inventory is invalid.");
        }

        const currentSecret = storedSession.mermaidSecret;
        if (!isStoredMermaidSecret(currentSecret)) {
          throw new Error("Stored mermaid bargain state is invalid.");
        }
        if (
          !storedSession.started ||
          (storedSession.phase !== undefined &&
            storedSession.phase !== "active") ||
          !currentSecret.discovered ||
          currentSecret.dealMade ||
          currentSecret.locationId !== secret.locationId ||
          currentSecret.recipeId !== secret.recipeId
        ) {
          return null;
        }

        const storedPlayer = storedSession.players.find(
          (entry) => entry.clientId === player.clientId,
        );
        if (
          !storedPlayer ||
          (storedPlayer.locationId ?? DEFAULT_ISLAND_LOCATION_ID) !==
            secret.locationId ||
          (storedPlayer.health ?? SURVIVAL_CONFIG.maxHealth) <= 0
        ) {
          return null;
        }

        const currentRecipe = getMermaidBargainRecipe(currentSecret.recipeId);
        const currentRequired = currentRecipe.requirements[itemId] ?? 0;
        const currentContributed = currentSecret.contributions[itemId] ?? 0;
        if (
          currentRequired === 0 ||
          quantity > currentRequired - currentContributed
        ) {
          return null;
        }

        const nextInventory = consumeInventoryItems(storedInventory, [
          { itemId, quantity },
        ]);
        if (!nextInventory) {
          return null;
        }

        const contributions = {
          ...currentSecret.contributions,
          [itemId]: currentContributed + quantity,
        };
        const dealMade = isMermaidBargainComplete(
          currentRecipe.requirements,
          contributions,
        );
        const mermaidSecret = { ...currentSecret, contributions, dealMade };
        await transaction.put(inventoryKey, nextInventory);
        await transaction.put("gameSession", {
          ...storedSession,
          mermaidSecret,
          progress: recordGameAction(
            storedSession.progress ?? createInitialGameProgress(),
            player.locationId ?? DEFAULT_ISLAND_LOCATION_ID,
          ),
        } satisfies StoredGameSession);
        return { inventory: nextInventory, mermaidSecret };
      },
    );

    if (!contribution) {
      this.sendRoomError(
        socket,
        attachment,
        "The bargain changed or your materials are no longer available. Review its shared progress and try again.",
      );
      return;
    }

    await this.touchRoom();
    this.sendInventoryState(socket, attachment, contribution.inventory);
    await this.broadcastRoomState();
    if (contribution.mermaidSecret.dealMade) {
      const bonus = calculateMermaidEscapeBonus(recipe.requirements);
      this.broadcastGameActionResult(
        attachment.roomId,
        `The crew completed the mermaid's request. Her protection adds ${bonus} percentage points to escape chance.`,
      );
      return;
    }

    this.broadcastGameActionResult(
      attachment.roomId,
      `${player.name} contributed ${quantity} × ${INVENTORY_ITEMS[itemId].name}. Mermaid's request: ${formatMermaidBargainProgress(contribution.mermaidSecret)}.`,
    );
  }

  private async revealMermaidForTesting(
    socket: WebSocket,
    attachment: ConnectionAttachment,
  ): Promise<void> {
    const player = await this.getAliveStartedPlayer(socket, attachment);
    if (!player) {
      return;
    }

    const session = await this.getGameSession();
    const currentSecret = session.mermaidSecret;
    if (currentSecret.discovered && !currentSecret.dealMade) {
      this.sendGameActionResult(
        socket,
        attachment,
        "The mermaid is already revealed. Follow her map pin to make the bargain.",
      );
      return;
    }

    const secret = currentSecret.dealMade
      ? createMermaidSecret(currentSecret)
      : currentSecret;
    const mermaidSecret = { ...secret, discovered: true };
    await this.ctx.storage.put("gameSession", {
      ...session,
      mermaidSecret,
    } satisfies StoredGameSession);
    await this.touchRoom();
    await this.broadcastRoomState();
    const recipe = getMermaidBargainRecipe(mermaidSecret.recipeId);
    this.broadcastGameActionResult(
      attachment.roomId,
      `DEV: ${player.name} revealed the mermaid at ${getIslandLocation(mermaidSecret.locationId).name}. Request: ${formatMermaidBargainProgress(mermaidSecret)}. Reward: +${calculateMermaidEscapeBonus(recipe.requirements)} percentage points.`,
    );
  }

  private async giveItemForTesting(
    socket: WebSocket,
    attachment: ConnectionAttachment,
    command: {
      targetClientId: string;
      itemId: InventoryItemId;
      quantity: number;
    },
  ): Promise<void> {
    const player = await this.getStartedPlayer(socket, attachment);
    if (!player) {
      return;
    }

    const inventoryKey = this.getInventoryStorageKey(command.targetClientId);
    const result = await this.ctx.storage.transaction(async (transaction) => {
      const storedSession = await transaction.get<unknown>("gameSession");
      if (!isStoredGameSession(storedSession)) {
        throw new Error("Stored game session state is invalid.");
      }

      const target = storedSession.players.find(
        (entry) => entry.clientId === command.targetClientId,
      );
      if (
        !storedSession.started ||
        (storedSession.phase !== undefined &&
          storedSession.phase !== "active") ||
        !target
      ) {
        return { status: "target_unavailable" as const };
      }

      const storedInventory = await transaction.get<unknown>(inventoryKey);
      if (!isPlayerInventory(storedInventory)) {
        throw new Error("Stored player inventory is invalid.");
      }

      const addition = addInventoryItems(
        storedInventory,
        command.itemId,
        command.quantity,
      );
      if (addition.remaining > 0) {
        return { status: "inventory_full" as const, target };
      }
      await transaction.put(inventoryKey, addition.inventory);
      return {
        status: "added" as const,
        inventory: addition.inventory,
        target,
      };
    });

    if (result.status === "target_unavailable") {
      this.sendRoomError(socket, attachment, "That player is no longer in this game.");
      return;
    }
    if (result.status === "inventory_full") {
      this.sendRoomError(
        socket,
        attachment,
        `${result.target.name}'s inventory does not have enough room for that amount.`,
      );
      return;
    }

    const targetSocket = this.getSocketForClient(result.target.clientId);
    if (targetSocket) {
      const targetAttachment: unknown = targetSocket.deserializeAttachment();
      if (!isConnectionAttachment(targetAttachment)) {
        throw new Error("The target player's connection state is invalid.");
      }
      this.sendInventoryState(targetSocket, targetAttachment, result.inventory);
    }

    await this.touchRoom();
    this.broadcastGameActionResult(
      attachment.roomId,
      `DEV: ${player.name} gave ${command.quantity} × ${INVENTORY_ITEMS[command.itemId].name} to ${result.target.name}.`,
    );
  }

  private async fishAtLocation(
    socket: WebSocket,
    attachment: ConnectionAttachment,
  ): Promise<void> {
    const player = await this.getAliveStartedPlayer(socket, attachment);
    if (!player) {
      return;
    }

    const locationId = player.locationId ?? DEFAULT_ISLAND_LOCATION_ID;
    const features = getIslandLocation(locationId).features;
    if (
      !features.some(
        (feature) => feature === "water" || feature === "freshwater",
      )
    ) {
      this.sendRoomError(
        socket,
        attachment,
        "Fishing is only available at a water-side location.",
      );
      return;
    }

    const inventory = await this.getPlayerInventory(player.clientId);
    if (countInventoryItem(inventory, "fishing_rod") === 0) {
      this.sendRoomError(
        socket,
        attachment,
        "You need a fishing rod before you can fish here.",
      );
      return;
    }
    if (
      !(await this.checkActionCooldown(
        socket,
        attachment,
        "fish",
        locationId,
      ))
    ) {
      return;
    }

    const session = await this.getGameSession();
    const random = createSessionRandom(session.rngState);
    const found = rollFishingLoot(random.next);
    const complication = rollSearchComplication(random.next);
    const addition = addInventoryItems(inventory, found.itemId, found.quantity);
    const locationDrops = await this.getLocationDrops();
    const nextDrops =
      addition.remaining > 0
        ? addLocationDrops(locationDrops, {
            locationId,
            itemId: found.itemId,
            quantity: addition.remaining,
            droppedBy: player.name,
          })
        : locationDrops;
    if (!nextDrops) {
      this.sendRoomError(
        socket,
        attachment,
        "The shared pile here is full. Pick up some items before fishing again.",
      );
      return;
    }

    await this.ctx.storage.transaction(async (transaction) => {
      if (addition.added > 0) {
        await transaction.put(
          this.getInventoryStorageKey(player.clientId),
          addition.inventory,
        );
      }
      if (addition.remaining > 0) {
        await transaction.put(LOCATION_DROPS_STORAGE_KEY, nextDrops);
      }
      await transaction.put("gameSession", {
        ...session,
        rngState: random.state,
        progress: recordGameAction(session.progress, locationId, {
          fishingTrips: 1,
          itemsFound: found.quantity,
          complication: complication !== null,
        }),
      } satisfies StoredGameSession);
      await transaction.put(
        this.getActionCooldownKey(player.clientId, "fish", locationId),
        Date.now() + ACTION_COOLDOWN_DURATIONS_MS.fish,
      );
    });
    await this.touchRoom();
    this.sendInventoryState(socket, attachment, addition.inventory);
    await this.broadcastRoomState();
    const itemName = INVENTORY_ITEMS[found.itemId].name;
    const packed = addition.added
      ? `Added ${addition.added} to your pack.`
      : "Your pack was full, so it was left here for the crew.";
    this.sendGameActionResult(
      socket,
      attachment,
      `Caught ${found.quantity} × ${itemName}. ${packed}${complication ? ` ${complication}` : ""}`,
    );
  }

  private async craftInventoryRecipe(
    socket: WebSocket,
    attachment: ConnectionAttachment,
    recipeId: InventoryRecipeId,
  ): Promise<void> {
    const player = await this.getAliveStartedPlayer(socket, attachment);
    if (!player) {
      return;
    }

    const recipe = INVENTORY_RECIPES[recipeId];
    const session = await this.getGameSession();
    const inventory = await this.getPlayerInventory(player.clientId);
    const consumed = consumeInventoryItems(inventory, recipe.ingredients);
    if (!consumed) {
      this.sendRoomError(
        socket,
        attachment,
        "You do not have all the ingredients for that recipe.",
      );
      return;
    }

    const addition = addInventoryItems(
      consumed,
      recipe.result.itemId,
      recipe.result.quantity,
    );
    if (addition.remaining > 0) {
      this.sendRoomError(
        socket,
        attachment,
        "Make room in your pack before crafting that item.",
      );
      return;
    }

    await this.ctx.storage.transaction(async (transaction) => {
      await transaction.put(
        this.getInventoryStorageKey(player.clientId),
        addition.inventory,
      );
      await transaction.put("gameSession", {
        ...session,
        progress: recordGameAction(
          session.progress,
          player.locationId ?? DEFAULT_ISLAND_LOCATION_ID,
        ),
      } satisfies StoredGameSession);
    });
    await this.touchRoom();
    this.sendInventoryState(socket, attachment, addition.inventory);
    this.sendGameActionResult(
      socket,
      attachment,
      `Crafted ${recipe.result.quantity} × ${INVENTORY_ITEMS[recipe.result.itemId].name}.`,
    );
  }

  private async installBoatComponent(
    socket: WebSocket,
    attachment: ConnectionAttachment,
    recipeId: BoatComponentRecipeId,
  ): Promise<void> {
    const player = await this.getAliveStartedPlayer(socket, attachment);
    if (!player) {
      return;
    }

    const recipe = BOAT_COMPONENT_RECIPES[recipeId];
    const session = await this.getGameSession();
    const boat = await this.getBoatState();
    const installed = boat.components[recipe.category];
    if (installed) {
      if (installed.recipeId === recipeId) {
        this.sendRoomError(
          socket,
          attachment,
          "That boat component is already installed.",
        );
        return;
      }
    }

    const inventory = await this.getPlayerInventory(player.clientId);
    const refundedInventory = installed
      ? refundBoatComponentMaterials(inventory, installed.recipeId)
      : inventory;
    if (!refundedInventory) {
      this.sendRoomError(
        socket,
        attachment,
        "Make room in your pack before replacing this part so its materials can be returned.",
      );
      return;
    }

    const consumed = consumeInventoryItems(
      refundedInventory,
      recipe.ingredients,
    );
    if (!consumed) {
      this.sendRoomError(
        socket,
        attachment,
        "You do not have the materials needed for that boat component.",
      );
      return;
    }

    const nextBoat: BoatState = {
      revision: boat.revision + 1,
      components: {
        ...boat.components,
        [recipe.category]: {
          recipeId,
          installedBy: player.name,
        },
      },
    };
    await this.ctx.storage.transaction(async (transaction) => {
      await transaction.put(
        this.getInventoryStorageKey(player.clientId),
        consumed,
      );
      await transaction.put(BOAT_STORAGE_KEY, nextBoat);
      await transaction.put("gameSession", {
        ...session,
        progress: recordGameAction(
          session.progress,
          player.locationId ?? DEFAULT_ISLAND_LOCATION_ID,
        ),
      } satisfies StoredGameSession);
    });
    await this.touchRoom();
    this.sendInventoryState(socket, attachment, consumed);
    await this.broadcastRoomState();
    this.broadcastGameActionResult(
      attachment.roomId,
      installed
        ? `${player.name} replaced ${BOAT_COMPONENT_RECIPES[installed.recipeId].name} with ${recipe.name}; materials from the old part were returned.`
        : `${player.name} installed ${recipe.name} on the crew's boat.`,
    );
  }

  private async removeBoatComponent(
    socket: WebSocket,
    attachment: ConnectionAttachment,
    category: BoatComponentCategory,
  ): Promise<void> {
    const player = await this.getAliveStartedPlayer(socket, attachment);
    if (!player) {
      return;
    }

    const session = await this.getGameSession();
    const boat = await this.getBoatState();
    const installed = boat.components[category];
    if (!installed) {
      this.sendRoomError(
        socket,
        attachment,
        `There is no ${category} component installed to remove.`,
      );
      return;
    }

    const inventory = await this.getPlayerInventory(player.clientId);
    const refundedInventory = refundBoatComponentMaterials(
      inventory,
      installed.recipeId,
    );
    if (!refundedInventory) {
      this.sendRoomError(
        socket,
        attachment,
        "Make room in your pack before removing this part so all materials can be returned.",
      );
      return;
    }

    const components = { ...boat.components };
    delete components[category];
    const nextBoat: BoatState = {
      revision: boat.revision + 1,
      components,
    };
    await this.ctx.storage.transaction(async (transaction) => {
      await transaction.put(
        this.getInventoryStorageKey(player.clientId),
        refundedInventory,
      );
      await transaction.put(BOAT_STORAGE_KEY, nextBoat);
      await transaction.put("gameSession", {
        ...session,
        progress: recordGameAction(
          session.progress,
          player.locationId ?? DEFAULT_ISLAND_LOCATION_ID,
        ),
      } satisfies StoredGameSession);
    });
    await this.touchRoom();
    this.sendInventoryState(socket, attachment, refundedInventory);
    await this.broadcastRoomState();
    this.broadcastGameActionResult(
      attachment.roomId,
      `${player.name} removed the boat's ${category} part (${BOAT_COMPONENT_RECIPES[installed.recipeId].name}) and recovered its materials.`,
    );
  }

  private async sendChatMessage(
    socket: WebSocket,
    attachment: ConnectionAttachment,
    rawMessage: string,
    replyToId?: string,
  ): Promise<void> {
    const player = await this.getStartedPlayer(socket, attachment, true);
    if (!player) {
      return;
    }

    const message = rawMessage
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!message) {
      this.sendRoomError(socket, attachment, "Write a message before sending.");
      return;
    }

    const sentAt = Date.now();
    const rateLimitKey = `chatRate:${player.clientId}`;
    const sendResult = await this.ctx.storage.transaction(async (transaction) => {
      const savedRate = await transaction.get<unknown>(rateLimitKey);
      if (savedRate !== undefined && !isChatTimestampList(savedRate)) {
        throw new Error("Stored chat rate limit is invalid.");
      }
      const recentTimestamps = (savedRate ?? []).filter(
        (timestamp) => sentAt - timestamp < CHAT_RATE_WINDOW_MS,
      );
      if (recentTimestamps.length >= CHAT_RATE_LIMIT) {
        return { status: "rate_limited" } as const;
      }

      const savedHistory = await transaction.get<unknown>(CHAT_STORAGE_KEY);
      if (savedHistory !== undefined && !isChatMessageHistory(savedHistory)) {
        throw new Error("Stored room chat history is invalid.");
      }

      const history = savedHistory ?? [];
      const repliedMessage = replyToId
        ? history.find((entry) => entry.id === replyToId)
        : undefined;
      if (replyToId && !repliedMessage) {
        return { status: "reply_not_found" } as const;
      }

      const chatMessage: ChatMessage = {
        id: crypto.randomUUID(),
        clientId: player.clientId,
        playerName: player.name,
        message,
        sentAt,
        ...(repliedMessage
          ? {
              replyTo: {
                id: repliedMessage.id,
                playerName: repliedMessage.playerName,
                message: repliedMessage.message,
              },
            }
          : {}),
      };
      await transaction.put(CHAT_STORAGE_KEY, [
        ...history.slice(-(MAX_CHAT_HISTORY_MESSAGES - 1)),
        chatMessage,
      ]);
      await transaction.put(rateLimitKey, [...recentTimestamps, sentAt]);
      return { status: "sent", message: chatMessage } as const;
    });

    if (sendResult.status === "rate_limited") {
      this.sendRoomError(
        socket,
        attachment,
        "You're sending messages too quickly. Try again in a moment.",
      );
      return;
    }
    if (sendResult.status === "reply_not_found") {
      this.sendRoomError(
        socket,
        attachment,
        "That chat message is no longer available to reply to.",
      );
      return;
    }

    await this.broadcastRoomState();
  }

  private async voteKick(
    socket: WebSocket,
    attachment: ConnectionAttachment,
    targetClientId: string,
  ): Promise<void> {
    const state = await this.getRoomState();
    const voter = state.players.find(
      (player) =>
        player.clientId === attachment.clientId && player.connected,
    );
    const target = state.players.find(
      (player) => player.clientId === targetClientId && player.connected,
    );
    if (!voter || !target || target.clientId === voter.clientId) {
      this.sendRoomError(
        socket,
        attachment,
        "Choose another connected crew member to vote against.",
      );
      return;
    }
    if (target.clientId === state.hostClientId) {
      this.sendRoomError(
        socket,
        attachment,
        "The room host cannot be removed by a vote.",
      );
      return;
    }

    const eligibleVoterClientIds = state.players
      .filter(
        (player) => player.connected && player.clientId !== target.clientId,
      )
      .map((player) => player.clientId);
    const requiredVotes = Math.floor(eligibleVoterClientIds.length / 2) + 1;
    const voteResult = await this.ctx.storage.transaction(async (transaction) => {
      const saved = await transaction.get<unknown>(VOTE_KICKS_STORAGE_KEY);
      if (saved !== undefined && !isStoredVoteKickCollection(saved)) {
        throw new Error("Stored vote-kick state is invalid.");
      }

      const voteKicks = saved ?? {};
      const existing = voteKicks[target.clientId];
      const current =
        existing &&
        sameStringLists(
          existing.eligibleVoterClientIds,
          eligibleVoterClientIds,
        )
          ? existing
          : { eligibleVoterClientIds, voterClientIds: [] };
      if (current.voterClientIds.includes(voter.clientId)) {
        return { status: "duplicate" as const };
      }

      const voterClientIds = [...current.voterClientIds, voter.clientId];
      if (voterClientIds.length >= requiredVotes) {
        delete voteKicks[target.clientId];
        if (Object.keys(voteKicks).length === 0) {
          await transaction.delete(VOTE_KICKS_STORAGE_KEY);
        } else {
          await transaction.put(VOTE_KICKS_STORAGE_KEY, voteKicks);
        }
        return { status: "passed" as const };
      }

      voteKicks[target.clientId] = {
        eligibleVoterClientIds,
        voterClientIds,
      };
      await transaction.put(VOTE_KICKS_STORAGE_KEY, voteKicks);
      return {
        status: "pending" as const,
        voterCount: voterClientIds.length,
      };
    });

    if (voteResult.status === "duplicate") {
      this.sendRoomError(socket, attachment, "You have already voted against this player.");
      return;
    }

    if (voteResult.status === "passed") {
      const targetSocket = this.getSocketForClient(target.clientId);
      if (!targetSocket) {
        this.sendRoomError(
          socket,
          attachment,
          "That player disconnected before the vote passed.",
        );
        return;
      }
      const targetAttachment: unknown = targetSocket.deserializeAttachment();
      if (!isConnectionAttachment(targetAttachment)) {
        throw new Error("A connected crew member has invalid connection state.");
      }
      await this.removePlayerFromRoom(
        state,
        target,
        targetSocket,
        targetAttachment,
        "vote",
      );
      return;
    }

    await this.broadcastRoomState();
    this.broadcastGameActionResult(
      attachment.roomId,
      `${voter.name} voted to remove ${target.name} (${voteResult.voterCount}/${requiredVotes}).`,
    );
  }

  private async hostRemovePlayer(
    socket: WebSocket,
    attachment: ConnectionAttachment,
    targetClientId: string,
    ban: boolean,
  ): Promise<void> {
    const state = await this.getRoomState();
    if (state.hostClientId !== attachment.clientId) {
      this.sendRoomError(socket, attachment, "Only the host can remove or ban players.");
      return;
    }

    const target = state.players.find(
      (player) => player.clientId === targetClientId && player.connected,
    );
    if (!target || target.clientId === attachment.clientId) {
      this.sendRoomError(
        socket,
        attachment,
        "Choose another connected crew member.",
      );
      return;
    }

    const targetSocket = this.getSocketForClient(target.clientId);
    if (!targetSocket) {
      this.sendRoomError(socket, attachment, "That player is no longer connected.");
      return;
    }
    const targetAttachment: unknown = targetSocket.deserializeAttachment();
    if (!isConnectionAttachment(targetAttachment)) {
      throw new Error("A connected crew member has invalid connection state.");
    }

    let resumeTokenHash: string | undefined;
    if (ban) {
      if (!isRoomResumeToken(targetAttachment.resumeToken)) {
        this.sendRoomError(
          socket,
          attachment,
          "This player's reconnect token is unavailable, so they cannot be banned.",
        );
        return;
      }
      resumeTokenHash = await hashResumeToken(targetAttachment.resumeToken);
    }

    const result = await this.removePlayerFromRoom(
      state,
      target,
      targetSocket,
      targetAttachment,
      ban ? "ban" : "host",
      resumeTokenHash,
    );
    if (result === "already_banned") {
      this.sendRoomError(socket, attachment, "That player is already banned.");
    } else if (result === "ban_limit") {
      this.sendRoomError(socket, attachment, "This room has reached its ban limit.");
    }
  }

  private async removePlayerFromRoom(
    state: RoomState,
    target: RoomPlayer,
    targetSocket: WebSocket,
    targetAttachment: ConnectionAttachment,
    reason: "host" | "vote" | "ban",
    resumeTokenHash?: string,
  ): Promise<"removed" | "already_banned" | "ban_limit"> {
    const session = await this.getGameSession();
    const nextHostClientId =
      state.hostClientId === target.clientId
        ? getNextConnectedPlayerId(state.players, target.clientId)
        : state.hostClientId;

    const result = await this.ctx.storage.transaction(async (transaction) => {
      if (resumeTokenHash) {
        const savedBans = await transaction.get<unknown>(
          ROOM_BANS_STORAGE_KEY,
        );
        if (savedBans !== undefined && !isStoredRoomBanList(savedBans)) {
          throw new Error("Stored room bans are invalid.");
        }
        const bans = savedBans ?? [];
        if (bans.includes(resumeTokenHash)) {
          return "already_banned" as const;
        }
        if (bans.length >= MAX_ROOM_BANS) {
          return "ban_limit" as const;
        }
        await transaction.put(ROOM_BANS_STORAGE_KEY, [...bans, resumeTokenHash]);
      }

      if (session.started) {
        await transaction.put("gameSession", {
          ...session,
          players: session.players.filter(
            (player) => player.clientId !== target.clientId,
          ),
          launchVotes: session.launchVotes.filter(
            (clientId) => clientId !== target.clientId,
          ),
        } satisfies StoredGameSession);
      }
      await transaction.delete(this.getInventoryStorageKey(target.clientId));
      if (nextHostClientId) {
        await transaction.put("hostClientId", nextHostClientId);
      } else {
        await transaction.delete("hostClientId");
      }

      const savedVoteKicks = await transaction.get<unknown>(
        VOTE_KICKS_STORAGE_KEY,
      );
      if (
        savedVoteKicks !== undefined &&
        !isStoredVoteKickCollection(savedVoteKicks)
      ) {
        throw new Error("Stored vote-kick state is invalid.");
      }
      const remainingVoteKicks: Record<string, StoredVoteKick> = {};
      for (const [voteTargetId, vote] of Object.entries(savedVoteKicks ?? {})) {
        if (
          voteTargetId !== target.clientId &&
          !vote.eligibleVoterClientIds.includes(target.clientId)
        ) {
          remainingVoteKicks[voteTargetId] = vote;
        }
      }
      if (Object.keys(remainingVoteKicks).length === 0) {
        await transaction.delete(VOTE_KICKS_STORAGE_KEY);
      } else {
        await transaction.put(VOTE_KICKS_STORAGE_KEY, remainingVoteKicks);
      }
      return "removed" as const;
    });

    if (result !== "removed") {
      return result;
    }

    const reasonMessage =
      reason === "ban"
        ? "You were banned from this room."
        : reason === "vote"
          ? "Your crew voted to remove you from this room."
          : "The host removed you from this room.";
    this.sendRoomError(targetSocket, targetAttachment, reasonMessage);
    targetSocket.close(4001, reasonMessage);
    await this.broadcastRoomState();
    this.broadcastGameActionResult(
      targetAttachment.roomId,
      reason === "ban"
        ? `${target.name} was banned from the room.`
        : reason === "vote"
          ? `${target.name} was removed by a crew vote.`
          : `${target.name} was removed by the host.`,
    );
    return "removed";
  }

  private broadcastGameActionResult(
    roomId: string,
    message: string,
  ): void {
    const outgoing = JSON.stringify({
      type: "message",
      roomId,
      clientId: "server",
      data: { type: "game_action_result", message },
    });
    for (const peer of this.ctx.getWebSockets()) {
      if (peer.readyState !== WebSocket.OPEN) {
        continue;
      }
      const peerAttachment: unknown = peer.deserializeAttachment();
      if (
        isConnectionAttachment(peerAttachment) &&
        peerAttachment.roomId === roomId
      ) {
        peer.send(outgoing);
      }
    }
  }

  private async getStartedPlayer(
    socket: WebSocket,
    attachment: ConnectionAttachment,
    allowFinished = false,
  ): Promise<NormalizedGamePlayer | null> {
    await this.processSurvivalDeadlines(Date.now());
    const session = await this.getGameSession();
    if (
      !session.started ||
      (session.phase !== "active" &&
        !(allowFinished && session.phase === "finished"))
    ) {
      this.sendRoomError(
        socket,
        attachment,
        session.phase === "finished"
          ? "The crew's launch is complete. Start a rematch to play again."
          : "These actions are available once the game starts.",
      );
      return null;
    }

    const player = session.players.find(
      (entry) => entry.clientId === attachment.clientId,
    );
    if (!player) {
      this.sendRoomError(socket, attachment, "Your crew member is not in this game.");
      return null;
    }
    return player;
  }

  private async getAliveStartedPlayer(
    socket: WebSocket,
    attachment: ConnectionAttachment,
  ): Promise<NormalizedGamePlayer | null> {
    const player = await this.getStartedPlayer(socket, attachment);
    if (!player) {
      return null;
    }
    if (player.health <= 0 || player.respawnAt !== null) {
      this.sendRoomError(socket, attachment, "You are downed. Wait to recover before taking action.");
      return null;
    }
    return player;
  }

  private async checkActionCooldown(
    socket: WebSocket,
    attachment: ConnectionAttachment,
    action: CooldownAction,
    locationId: IslandLocationId,
  ): Promise<boolean> {
    const key = this.getActionCooldownKey(
      attachment.clientId,
      action,
      locationId,
    );
    const readyAt = await this.ctx.storage.get<number>(key);
    const remaining = getRemainingCooldown(
      readyAt,
      ACTION_COOLDOWN_DURATIONS_MS[action],
    );
    if (remaining > 0) {
      await this.broadcastRoomState();
      this.sendRoomError(
        socket,
        attachment,
        `Wait ${Math.ceil(remaining / 1000)} seconds before doing that here again.`,
      );
      return false;
    }
    return true;
  }

  private getActionCooldownKey(
    clientId: string,
    action: CooldownAction,
    locationId: IslandLocationId,
  ): string {
    return `cooldown:${clientId}:${locationId}:${action}`;
  }

  private async getActionCooldowns(
    clientId: string,
    locationId: IslandLocationId,
  ): Promise<PlayerActionCooldowns> {
    const [searchReadyAt, fishReadyAt] = await Promise.all([
      this.ctx.storage.get<number>(
        this.getActionCooldownKey(clientId, "search", locationId),
      ),
      this.ctx.storage.get<number>(
        this.getActionCooldownKey(clientId, "fish", locationId),
      ),
    ]);

    return {
      locationId,
      searchRemainingMs: getRemainingCooldown(
        searchReadyAt,
        ACTION_COOLDOWN_DURATIONS_MS.search,
      ),
      fishRemainingMs: getRemainingCooldown(
        fishReadyAt,
        ACTION_COOLDOWN_DURATIONS_MS.fish,
      ),
    };
  }

  private async getLocationDrops(): Promise<LocationItemDrop[]> {
    const stored = await this.ctx.storage.get<unknown>(
      LOCATION_DROPS_STORAGE_KEY,
    );
    if (stored === undefined) {
      return [];
    }
    if (
      !Array.isArray(stored) ||
      stored.length > MAX_DEATH_LOCATION_DROPS ||
      !stored.every(isLocationItemDrop)
    ) {
      throw new Error("Stored location item drops are invalid.");
    }
    return stored;
  }

  private async getPlayerInventory(
    clientId: string,
  ): Promise<PlayerInventory> {
    const storageKey = this.getInventoryStorageKey(clientId);
    const stored = await this.ctx.storage.get<unknown>(storageKey);
    if (stored === undefined) {
      const inventory = createStartingPlayerInventory();
      await this.ctx.storage.put(storageKey, inventory);
      return inventory;
    }
    if (!isPlayerInventory(stored)) {
      throw new Error("Stored player inventory is invalid.");
    }
    return stored;
  }

  private async getBoatState(): Promise<BoatState> {
    const stored = await this.ctx.storage.get<unknown>(BOAT_STORAGE_KEY);
    if (stored === undefined) {
      return createInitialBoatState();
    }
    if (!isBoatState(stored)) {
      throw new Error("Stored boat state is invalid.");
    }
    return stored;
  }

  private async getChatMessages(): Promise<ChatMessage[]> {
    const stored = await this.ctx.storage.get<unknown>(CHAT_STORAGE_KEY);
    if (stored === undefined) {
      return [];
    }
    if (!isChatMessageHistory(stored)) {
      throw new Error("Stored room chat history is invalid.");
    }
    return stored;
  }

  private async getVoteKickStates(players: RoomPlayer[]): Promise<VoteKickState[]> {
    const stored = await this.ctx.storage.get<unknown>(VOTE_KICKS_STORAGE_KEY);
    if (stored === undefined) {
      return [];
    }
    if (!isStoredVoteKickCollection(stored)) {
      throw new Error("Stored vote-kick state is invalid.");
    }

    const connectedPlayers = players.filter((player) => player.connected);
    const activeVotes: Record<string, StoredVoteKick> = {};
    const voteStates: VoteKickState[] = [];
    let hasStaleVotes = false;
    for (const [targetClientId, vote] of Object.entries(stored)) {
      const targetIsConnected = connectedPlayers.some(
        (player) => player.clientId === targetClientId,
      );
      const eligibleVoterClientIds = connectedPlayers
        .filter((player) => player.clientId !== targetClientId)
        .map((player) => player.clientId);
      const requiredVotes = Math.floor(eligibleVoterClientIds.length / 2) + 1;
      if (
        !targetIsConnected ||
        !sameStringLists(vote.eligibleVoterClientIds, eligibleVoterClientIds) ||
        vote.voterClientIds.length >= requiredVotes
      ) {
        hasStaleVotes = true;
        continue;
      }

      activeVotes[targetClientId] = vote;
      voteStates.push({
        targetClientId,
        voterClientIds: vote.voterClientIds,
        requiredVotes,
      });
    }

    if (hasStaleVotes) {
      if (Object.keys(activeVotes).length === 0) {
        await this.ctx.storage.delete(VOTE_KICKS_STORAGE_KEY);
      } else {
        await this.ctx.storage.put(VOTE_KICKS_STORAGE_KEY, activeVotes);
      }
    }
    return voteStates;
  }

  private async getRoomBans(): Promise<string[]> {
    const stored = await this.ctx.storage.get<unknown>(ROOM_BANS_STORAGE_KEY);
    if (stored === undefined) {
      return [];
    }
    if (!isStoredRoomBanList(stored)) {
      throw new Error("Stored room bans are invalid.");
    }
    return stored;
  }

  private async isResumeTokenBanned(resumeToken: string): Promise<boolean> {
    const hash = await hashResumeToken(resumeToken);
    return (await this.getRoomBans()).includes(hash);
  }

  private getInventoryStorageKey(clientId: string): string {
    return `inventory:${clientId}`;
  }

  private sendInventoryState(
    socket: WebSocket,
    attachment: ConnectionAttachment,
    inventory: PlayerInventory,
  ): void {
    const data: InventoryStateMessage = {
      type: "inventory_state",
      inventory,
    };
    socket.send(
      JSON.stringify({
        type: "message",
        roomId: attachment.roomId,
        clientId: "server",
        data,
      }),
    );
  }

  private sendGameActionResult(
    socket: WebSocket,
    attachment: ConnectionAttachment,
    message: string,
  ): void {
    socket.send(
      JSON.stringify({
        type: "message",
        roomId: attachment.roomId,
        clientId: "server",
        data: { type: "game_action_result", message },
      }),
    );
  }

  private sendRoomError(
    socket: WebSocket,
    attachment: ConnectionAttachment,
    message: string,
  ): void {
    socket.send(
      JSON.stringify({
        type: "message",
        roomId: attachment.roomId,
        clientId: "server",
        data: { type: "room_error", message },
      }),
    );
  }

  private async isRoomActive(): Promise<boolean> {
    const expiresAt = await this.ctx.storage.get<number>("expiresAt");
    if (expiresAt === undefined) {
      return false;
    }

    if (expiresAt <= Date.now() && this.getPlayerCount() === 0) {
      await this.ctx.storage.deleteAll();
      await this.ctx.storage.deleteAlarm();
      return false;
    }

    return true;
  }

  private async getGameSession(): Promise<NormalizedGameSession> {
    const stored = await this.ctx.storage.get<unknown>("gameSession");
    if (stored === undefined) {
      const started = (await this.ctx.storage.get<boolean>("started")) === true;
      return {
        started,
        players: [],
        phase: started ? "active" : "lobby",
        seed: 0,
        rngState: 0,
        progress: createInitialGameProgress(),
        launchVotes: [],
        launchResult: null,
        startedAt: started ? Date.now() : 0,
        activeChallenges: [],
        crewProject: createInitialCrewProject(),
        crewObjectives: createInitialCrewObjectives(0),
        worldEventProgress: null,
        completedWorldEventIds: [],
        mermaidSecret: createMermaidSecret(),
      };
    }
    if (!isStoredGameSession(stored)) {
      throw new Error("Stored game session state is invalid.");
    }
    const seed = stored.seed ?? (stored.started ? generateSessionSeed() : 0);
    const now = Date.now();
    const players = stored.players.map((player): NormalizedGamePlayer => {
      const health = player.health ?? SURVIVAL_CONFIG.maxHealth;
      const stamina = player.stamina ?? SURVIVAL_CONFIG.maxStamina;
      const respawnAt =
        health > 0
          ? null
          : player.respawnAt ?? now + SURVIVAL_CONFIG.respawnDelayMs;
      const nextHealthLossAt =
        health > 0 && stamina < EXHAUSTION_STAMINA_THRESHOLD
          ? player.nextHealthLossAt ??
            now + SURVIVAL_CONFIG.exhaustionDamageIntervalMs
          : null;
      return {
        ...player,
        health,
        stamina,
        respawnAt,
        nextHealthLossAt,
      };
    });
    const normalized: NormalizedGameSession = {
      ...stored,
      players,
      phase:
        stored.phase ??
        (stored.launchResult ? "finished" : stored.started ? "active" : "lobby"),
      seed,
      rngState: stored.rngState ?? seed,
      progress: stored.progress ?? createInitialGameProgress(),
      launchVotes: stored.launchVotes ?? [],
      launchResult: stored.launchResult ?? null,
      startedAt: stored.startedAt ?? (stored.started ? now : 0),
      activeChallenges: stored.activeChallenges ?? [],
      crewProject: stored.crewProject ?? createInitialCrewProject(),
      crewObjectives:
        stored.crewObjectives ?? createInitialCrewObjectives(seed),
      worldEventProgress: stored.worldEventProgress ?? null,
      completedWorldEventIds: stored.completedWorldEventIds ?? [],
      mermaidSecret: normalizeMermaidSecret(stored.mermaidSecret),
    };
    const playerSurvivalWasNormalized = stored.players.some(
      (player, index) =>
        player.health !== players[index].health ||
        player.stamina !== players[index].stamina ||
        player.respawnAt !== players[index].respawnAt ||
        player.nextHealthLossAt !== players[index].nextHealthLossAt,
    );
    if (
      stored.phase === undefined ||
      stored.seed === undefined ||
      stored.rngState === undefined ||
      stored.progress === undefined ||
      stored.launchVotes === undefined ||
      stored.launchResult === undefined ||
      stored.startedAt === undefined ||
      stored.activeChallenges === undefined ||
      stored.crewProject === undefined ||
      stored.crewObjectives === undefined ||
      stored.worldEventProgress === undefined ||
      stored.completedWorldEventIds === undefined ||
      !isStoredMermaidSecret(stored.mermaidSecret) ||
      playerSurvivalWasNormalized
    ) {
      await this.ctx.storage.put("gameSession", normalized);
    }
    return normalized;
  }

  private async isRoomStarted(): Promise<boolean> {
    return (await this.getGameSession()).started;
  }

  private async touchRoom(): Promise<void> {
    const expiresAt = Date.now() + ROOM_IDLE_TTL_MS;
    await this.ctx.storage.put("expiresAt", expiresAt);
    await this.scheduleNextAlarm(expiresAt);
  }

  private async scheduleNextAlarm(expiresAt: number): Promise<void> {
    const session = await this.getGameSession();
    const deadlines = session.started && session.phase === "active"
      ? [
          ...session.players.flatMap((player) => {
          if (player.health === 0 && player.respawnAt !== null) {
            return [player.respawnAt];
          }
          if (
            player.health > 0 &&
            player.stamina < EXHAUSTION_STAMINA_THRESHOLD &&
            player.nextHealthLossAt !== null
          ) {
            return [player.nextHealthLossAt];
          }
          return [];
          }),
          getNextWorldEventBoundary(session.startedAt, Date.now()),
        ]
      : [];
    await this.ctx.storage.setAlarm(Math.min(expiresAt, ...deadlines));
  }

  private async processSurvivalDeadlines(now: number): Promise<void> {
    const session = await this.getGameSession();
    if (!session.started || session.phase !== "active") {
      return;
    }

    const locationId = DEFAULT_ISLAND_LOCATION_ID;
    let locationDrops = await this.getLocationDrops();
    let dropsChanged = false;
    let playersChanged = false;
    const inventoriesToClear: Array<{
      clientId: string;
      inventory: PlayerInventory;
    }> = [];
    const messages: string[] = [];
    const players = session.players.map((player): NormalizedGamePlayer => {
      if (player.health === 0 && player.respawnAt !== null && player.respawnAt <= now) {
        playersChanged = true;
        messages.push(`${player.name} has recovered and is back on their feet.`);
        return {
          ...player,
          locationId,
          health: SURVIVAL_CONFIG.respawnHealth,
          stamina: SURVIVAL_CONFIG.maxStamina,
          nextHealthLossAt: null,
          respawnAt: null,
        };
      }

      if (
        player.health <= 0 ||
        player.stamina >= EXHAUSTION_STAMINA_THRESHOLD ||
        player.nextHealthLossAt === null ||
        player.nextHealthLossAt > now
      ) {
        return player;
      }

      const missedTicks =
        Math.floor(
          (now - player.nextHealthLossAt) /
            SURVIVAL_CONFIG.exhaustionDamageIntervalMs,
        ) + 1;
      const ticksToDeath = Math.ceil(
        player.health / SURVIVAL_CONFIG.exhaustionDamage,
      );
      const appliedTicks = Math.min(missedTicks, ticksToDeath);
      const health = Math.max(
        0,
        player.health - appliedTicks * SURVIVAL_CONFIG.exhaustionDamage,
      );
      playersChanged = true;
      if (health > 0) {
        return {
          ...player,
          health,
          nextHealthLossAt:
            player.nextHealthLossAt +
            appliedTicks * SURVIVAL_CONFIG.exhaustionDamageIntervalMs,
        };
      }

      const deathAt =
        player.nextHealthLossAt +
        (appliedTicks - 1) * SURVIVAL_CONFIG.exhaustionDamageIntervalMs;
      return {
        ...player,
        health: 0,
        nextHealthLossAt: null,
        respawnAt: deathAt + SURVIVAL_CONFIG.respawnDelayMs,
      };
    });

    for (let index = 0; index < session.players.length; index += 1) {
      const previous = session.players[index];
      const next = players[index];
      if (!previous || !next || previous.health === 0 || next.health !== 0) {
        continue;
      }

      const inventory = await this.getPlayerInventory(previous.clientId);
      let playerDrops = locationDrops;
      let canDropInventory = true;
      for (const slot of inventory.slots) {
        if (!slot) {
          continue;
        }
        const nextDrops = addLocationDrops(
          playerDrops,
          {
            locationId: previous.locationId ?? locationId,
            itemId: slot.itemId,
            quantity: slot.quantity,
            droppedBy: previous.name,
          },
          MAX_DEATH_LOCATION_DROPS,
        );
        if (!nextDrops) {
          canDropInventory = false;
          break;
        }
        playerDrops = nextDrops;
      }
      if (canDropInventory) {
        locationDrops = playerDrops;
        if (inventory.slots.some(Boolean)) {
          dropsChanged = true;
        }
        inventoriesToClear.push({
          clientId: previous.clientId,
          inventory: {
            revision: inventory.revision + 1,
            slots: createInitialPlayerInventory().slots,
          },
        });
        messages.push(`${previous.name} ran out of strength and dropped their pack.`);
      } else {
        messages.push(
          `${previous.name} recovered their pack because the shared item piles were full.`,
        );
      }
    }

    if (!playersChanged) {
      return;
    }

    await this.ctx.storage.transaction(async (transaction) => {
      await transaction.put("gameSession", {
        ...session,
        players,
      } satisfies StoredGameSession);
      if (dropsChanged) {
        await transaction.put(LOCATION_DROPS_STORAGE_KEY, locationDrops);
      }
      for (const entry of inventoriesToClear) {
        await transaction.put(
          this.getInventoryStorageKey(entry.clientId),
          entry.inventory,
        );
      }
    });

    for (const entry of inventoriesToClear) {
      const socket = this.getSocketForClient(entry.clientId);
      if (!socket) {
        continue;
      }
      const attachment: unknown = socket.deserializeAttachment();
      if (isConnectionAttachment(attachment)) {
        this.sendInventoryState(socket, attachment, entry.inventory);
      }
    }

    await this.broadcastRoomState();
    const connectedPeer = this.ctx
      .getWebSockets()
      .find((socket) => socket.readyState === WebSocket.OPEN);
    if (connectedPeer) {
      const attachment: unknown = connectedPeer.deserializeAttachment();
      if (isConnectionAttachment(attachment)) {
        for (const message of messages) {
          this.broadcastGameActionResult(attachment.roomId, message);
        }
      }
    }
  }

  private getPlayerCount(): number {
    return this.ctx
      .getWebSockets()
      .filter((socket) => socket.readyState === WebSocket.OPEN).length;
  }

  private getSocketForClient(clientId: string): WebSocket | null {
    return (
      this.ctx.getWebSockets().find((socket) => {
        if (socket.readyState !== WebSocket.OPEN) {
          return false;
        }
        const attachment: unknown = socket.deserializeAttachment();
        return (
          isConnectionAttachment(attachment) &&
          attachment.clientId === clientId
        );
      }) ?? null
    );
  }

  private getSocketForResumeToken(resumeToken: string): WebSocket | null {
    return (
      this.ctx.getWebSockets().find((socket) => {
        if (socket.readyState !== WebSocket.OPEN) {
          return false;
        }
        const attachment: unknown = socket.deserializeAttachment();
        return (
          isConnectionAttachment(attachment) &&
          attachment.resumeToken === resumeToken
        );
      }) ?? null
    );
  }

  private async getRoomState(): Promise<RoomState> {
    const connectedPlayers: RoomPlayer[] = [];
    for (const socket of this.ctx.getWebSockets()) {
      if (socket.readyState !== WebSocket.OPEN) {
        continue;
      }

      const attachment: unknown = socket.deserializeAttachment();
      if (!isConnectionAttachment(attachment)) {
        continue;
      }

      const normalizedName = normalizePlayerName(
        attachment.name ?? DEFAULT_PLAYER_NAME,
      );
      connectedPlayers.push({
        clientId: attachment.clientId,
        name: normalizedName || DEFAULT_PLAYER_NAME,
        avatar: isPlayerAvatar(attachment.avatar)
          ? attachment.avatar
          : DEFAULT_PLAYER_AVATAR,
        skinTone: isPlayerSkinTone(attachment.skinTone)
          ? attachment.skinTone
          : DEFAULT_PLAYER_SKIN_TONE,
        connected: true,
      });
    }

    const session = await this.getGameSession();
    const players =
      session.started && session.players.length > 0
        ? session.players.map((savedPlayer) => {
            const connectedPlayer = connectedPlayers.find(
              (player) => player.clientId === savedPlayer.clientId,
            );
            return {
              clientId: savedPlayer.clientId,
              name: connectedPlayer?.name ?? savedPlayer.name,
              avatar: connectedPlayer?.avatar ?? savedPlayer.avatar,
              skinTone: connectedPlayer?.skinTone ?? savedPlayer.skinTone,
              connected: connectedPlayer !== undefined,
              locationId: savedPlayer.locationId ?? DEFAULT_ISLAND_LOCATION_ID,
              survival: {
                health: savedPlayer.health,
                stamina: savedPlayer.stamina,
                respawnAt: savedPlayer.respawnAt,
              },
            };
          })
        : connectedPlayers;
    for (const connectedPlayer of connectedPlayers) {
      if (!players.some((player) => player.clientId === connectedPlayer.clientId)) {
        players.push(connectedPlayer);
      }
    }

    const previousHostId =
      await this.ctx.storage.get<string>("hostClientId");
    const previousHostIndex = players.findIndex(
      (player) => player.clientId === previousHostId,
    );
    const previousHost = players[previousHostIndex];
    const nextHostCandidates =
      previousHostIndex >= 0
        ? [
            ...players.slice(previousHostIndex + 1),
            ...players.slice(0, previousHostIndex),
          ]
        : players;
    const hostClientId = previousHost?.connected
      ? previousHost.clientId
      : nextHostCandidates.find((player) => player.connected)?.clientId ?? null;

    if (hostClientId !== previousHostId) {
      if (hostClientId) {
        await this.ctx.storage.put("hostClientId", hostClientId);
      } else {
        await this.ctx.storage.delete("hostClientId");
      }
    }

    const boat = await this.getBoatState();
    const now = Date.now();
    const worldEvent = session.started
      ? getActiveWorldEvent(session.seed, session.startedAt, now)
      : null;
    const worldEventProgress = worldEvent
      ? session.worldEventProgress?.eventId === worldEvent.id
        ? session.worldEventProgress
        : createInitialWorldEventProgress(worldEvent.id)
      : null;
    return {
      players,
      hostClientId,
      started: session.started,
      droppedItems: await this.getLocationDrops(),
      boat,
      chatMessages: await this.getChatMessages(),
      voteKicks: await this.getVoteKickStates(players),
      ...(session.started
        ? {
            game: {
              phase: session.phase,
              layoutSeed: session.seed,
              progress: session.progress,
              launchVotes: session.launchVotes,
              launchReadiness: await this.getLaunchReadiness(session, boat),
              activeChallenges: session.activeChallenges.filter(
                (challenge) => challenge.expiresAt >= now,
              ),
              worldEvent,
              worldEventProgress,
              ...(session.mermaidSecret.discovered &&
              !session.mermaidSecret.dealMade
                ? {
                    mermaidEncounter: createPublicMermaidEncounter(
                      session.mermaidSecret,
                    ),
                  }
                : {}),
              crewProject: session.crewProject,
              crewObjectives: session.crewObjectives,
              ...(session.launchResult
                ? { launchResult: session.launchResult }
                : {}),
            },
          }
        : {}),
    };
  }

  private async getLaunchReadiness(
    session: NormalizedGameSession,
    boat: BoatState,
  ) {
    let spareSupplies = 0;
    for (const player of session.players) {
      const inventory = await this.getPlayerInventory(player.clientId);
      spareSupplies += Math.min(3, countInventoryItem(inventory, "rope"));
      spareSupplies += Math.min(
        4,
        Math.floor(countInventoryItem(inventory, "plank") / 2),
      );
      spareSupplies += Math.min(2, countInventoryItem(inventory, "tar")) * 2;
    }

    const baseEscapeChance = calculateBoatAssessment(boat).escapeChance;
    const completedObjectives = session.crewObjectives.objectives.filter(
      (objective) => objective.completed,
    ).length;
    const completedEventBonus = Math.min(
      GAMEPLAY_CONFIG.worldEvents.maxTaskBonuses,
      session.completedWorldEventIds.length *
        GAMEPLAY_CONFIG.worldEvents.taskEscapeBonus,
    );
    const cooperativeBonus = Math.min(
      GAMEPLAY_CONFIG.crewObjectives.maxCooperativeEscapeBonus,
      completedObjectives *
        GAMEPLAY_CONFIG.crewObjectives.escapeBonus +
        completedEventBonus,
    );
    const supplyBonus =
      Math.min(10, spareSupplies) +
      (session.crewProject.completed
        ? GAMEPLAY_CONFIG.crewProject.escapeBonus
        : 0) +
      cooperativeBonus;
    const complicationPenalty = Math.min(
      12,
      session.progress.complications * 3,
    );
    const mermaidBonus = session.mermaidSecret.dealMade
      ? calculateMermaidEscapeBonus(
          getMermaidBargainRecipe(session.mermaidSecret.recipeId).requirements,
        )
      : 0;
    const escapeChance = Math.max(
      15,
      Math.min(
        100,
        baseEscapeChance + supplyBonus - complicationPenalty + mermaidBonus,
      ),
    );
    const connectedPlayerIds = new Set(
      session.players
        .filter((player) => this.getSocketForClient(player.clientId) !== null)
        .map((player) => player.clientId),
    );

    return {
      canLaunch: Boolean(boat.components.hull),
      baseEscapeChance,
      supplyBonus,
      complicationPenalty,
      ...(mermaidBonus > 0 ? { mermaidBonus } : {}),
      escapeChance,
      readyVotes: session.launchVotes.filter((clientId) =>
        connectedPlayerIds.has(clientId),
      ).length,
      requiredVotes: connectedPlayerIds.size,
    };
  }

  private async broadcastRoomState(
    exclude?: WebSocket,
  ): Promise<void> {
    const state = await this.getRoomState();
    for (const peer of this.ctx.getWebSockets()) {
      if (peer === exclude || peer.readyState !== WebSocket.OPEN) {
        continue;
      }

      const attachment: unknown = peer.deserializeAttachment();
      if (!isConnectionAttachment(attachment)) {
        continue;
      }
      const locationId =
        state.players.find(
          (player) => player.clientId === attachment.clientId,
        )?.locationId ?? DEFAULT_ISLAND_LOCATION_ID;

      peer.send(
        JSON.stringify({
          type: "state",
          roomId: attachment.roomId,
          playerCount: this.getPlayerCount(),
          ...state,
          actionCooldowns: await this.getActionCooldowns(
            attachment.clientId,
            locationId,
          ),
        }),
      );
    }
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

function isInventoryRequest(
  value: unknown,
): value is { type: "inventory_request" } {
  return hasMessageType(value, "inventory_request");
}

function isTravelCommand(
  value: unknown,
): value is { type: "travel"; locationId: IslandLocationId } {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    value.type === "travel" &&
    "locationId" in value &&
    isIslandLocationId(value.locationId)
  );
}

function isInventoryMoveCommand(
  value: unknown,
): value is { type: "inventory_move"; fromSlot: number; toSlot: number } {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    value.type === "inventory_move" &&
    "fromSlot" in value &&
    typeof value.fromSlot === "number" &&
    Number.isInteger(value.fromSlot) &&
    value.fromSlot >= 0 &&
    value.fromSlot < INVENTORY_SLOT_COUNT &&
    "toSlot" in value &&
    typeof value.toSlot === "number" &&
    Number.isInteger(value.toSlot) &&
    value.toSlot >= 0 &&
    value.toSlot < INVENTORY_SLOT_COUNT
  );
}

function isInventoryDropCommand(
  value: unknown,
): value is { type: "inventory_drop"; slotIndex: number; quantity: number } {
  return (
    typeof value === "object" &&
    value !== null &&
    hasMessageType(value, "inventory_drop") &&
    "slotIndex" in value &&
    typeof value.slotIndex === "number" &&
    Number.isInteger(value.slotIndex) &&
    value.slotIndex >= 0 &&
    value.slotIndex < INVENTORY_SLOT_COUNT &&
    "quantity" in value &&
    typeof value.quantity === "number" &&
    Number.isInteger(value.quantity) &&
    value.quantity > 0 &&
    value.quantity <= 99
  );
}

function isInventoryGiveCommand(
  value: unknown,
): value is {
  type: "inventory_give";
  slotIndex: number;
  quantity: number;
  targetClientId: string;
} {
  return (
    typeof value === "object" &&
    value !== null &&
    hasMessageType(value, "inventory_give") &&
    "slotIndex" in value &&
    typeof value.slotIndex === "number" &&
    Number.isInteger(value.slotIndex) &&
    value.slotIndex >= 0 &&
    value.slotIndex < INVENTORY_SLOT_COUNT &&
    "quantity" in value &&
    typeof value.quantity === "number" &&
    Number.isInteger(value.quantity) &&
    value.quantity > 0 &&
    value.quantity <= 99 &&
    "targetClientId" in value &&
    typeof value.targetClientId === "string" &&
    value.targetClientId.length > 0 &&
    value.targetClientId.length <= 128
  );
}

function isInventoryConsumeCommand(
  value: unknown,
): value is { type: "inventory_consume"; slotIndex: number } {
  return (
    typeof value === "object" &&
    value !== null &&
    hasMessageType(value, "inventory_consume") &&
    "slotIndex" in value &&
    typeof value.slotIndex === "number" &&
    Number.isInteger(value.slotIndex) &&
    value.slotIndex >= 0 &&
    value.slotIndex < INVENTORY_SLOT_COUNT
  );
}

function isLocationPickupCommand(
  value: unknown,
): value is { type: "location_pickup"; dropId: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    hasMessageType(value, "location_pickup") &&
    "dropId" in value &&
    typeof value.dropId === "string" &&
    value.dropId.length > 0 &&
    value.dropId.length <= 128
  );
}

function isLocationChallengeResolveCommand(
  value: unknown,
): value is { type: "location_challenge_resolve"; challengeId: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    hasMessageType(value, "location_challenge_resolve") &&
    "challengeId" in value &&
    typeof value.challengeId === "string" &&
    value.challengeId.length > 0 &&
    value.challengeId.length <= 128
  );
}

function isCrewProjectContributionCommand(
  value: unknown,
): value is { type: "crew_project_contribute"; itemId: InventoryItemId } {
  return (
    typeof value === "object" &&
    value !== null &&
    hasMessageType(value, "crew_project_contribute") &&
    "itemId" in value &&
    isInventoryItemId(value.itemId)
  );
}

function isCrewObjectiveContributionCommand(
  value: unknown,
): value is {
  type: "crew_objective_contribute";
  objectiveId: CrewObjectiveId;
  itemId: InventoryItemId;
} {
  return (
    typeof value === "object" &&
    value !== null &&
    hasMessageType(value, "crew_objective_contribute") &&
    "objectiveId" in value &&
    typeof value.objectiveId === "string" &&
    Object.prototype.hasOwnProperty.call(
      CREW_OBJECTIVE_DEFINITIONS,
      value.objectiveId,
    ) &&
    "itemId" in value &&
    isInventoryItemId(value.itemId)
  );
}

function isWorldEventContributionCommand(
  value: unknown,
): value is { type: "world_event_contribute"; itemId: InventoryItemId } {
  return (
    typeof value === "object" &&
    value !== null &&
    hasMessageType(value, "world_event_contribute") &&
    "itemId" in value &&
    isInventoryItemId(value.itemId)
  );
}

function isMermaidContributionCommand(
  value: unknown,
): value is {
  type: "mermaid_contribute";
  itemId: InventoryItemId;
  quantity: number;
} {
  return (
    typeof value === "object" &&
    value !== null &&
    hasMessageType(value, "mermaid_contribute") &&
    "itemId" in value &&
    isInventoryItemId(value.itemId) &&
    "quantity" in value &&
    isUnsignedInteger(value.quantity) &&
    value.quantity > 0 &&
    value.quantity <= INVENTORY_STACK_LIMIT
  );
}

function isDevGiveItemCommand(
  value: unknown,
): value is {
  type: "dev_give_item";
  targetClientId: string;
  itemId: InventoryItemId;
  quantity: number;
} {
  return (
    typeof value === "object" &&
    value !== null &&
    hasMessageType(value, "dev_give_item") &&
    "targetClientId" in value &&
    typeof value.targetClientId === "string" &&
    value.targetClientId.length > 0 &&
    value.targetClientId.length <= 128 &&
    "itemId" in value &&
    isInventoryItemId(value.itemId) &&
    "quantity" in value &&
    isUnsignedInteger(value.quantity) &&
    value.quantity > 0 &&
    value.quantity <= INVENTORY_STACK_LIMIT * INVENTORY_SLOT_COUNT
  );
}

function isInventoryCraftCommand(
  value: unknown,
): value is { type: "inventory_craft"; recipeId: InventoryRecipeId } {
  return (
    typeof value === "object" &&
    value !== null &&
    hasMessageType(value, "inventory_craft") &&
    "recipeId" in value &&
    isInventoryRecipeId(value.recipeId)
  );
}

function isBoatInstallCommand(
  value: unknown,
): value is { type: "boat_install"; recipeId: BoatComponentRecipeId } {
  return (
    typeof value === "object" &&
    value !== null &&
    hasMessageType(value, "boat_install") &&
    "recipeId" in value &&
    isBoatComponentRecipeId(value.recipeId)
  );
}

function isBoatRemoveCommand(
  value: unknown,
): value is { type: "boat_remove"; category: BoatComponentCategory } {
  return (
    typeof value === "object" &&
    value !== null &&
    hasMessageType(value, "boat_remove") &&
    "category" in value &&
    isBoatComponentCategory(value.category)
  );
}

function isChatSendCommand(
  value: unknown,
): value is {
  type: "chat_send";
  message: string;
  replyToId?: string;
} {
  return (
    typeof value === "object" &&
    value !== null &&
    hasMessageType(value, "chat_send") &&
    "message" in value &&
    typeof value.message === "string" &&
    Array.from(value.message).length <= MAX_CHAT_MESSAGE_LENGTH &&
    (!("replyToId" in value) ||
      (typeof value.replyToId === "string" &&
        value.replyToId.length > 0 &&
        value.replyToId.length <= 128))
  );
}

function isVoteKickCommand(
  value: unknown,
): value is { type: "vote_kick"; targetClientId: string } {
  return hasTargetClientId(value, "vote_kick");
}

function isHostKickCommand(
  value: unknown,
): value is { type: "host_kick"; targetClientId: string } {
  return hasTargetClientId(value, "host_kick");
}

function isHostBanCommand(
  value: unknown,
): value is { type: "host_ban"; targetClientId: string } {
  return hasTargetClientId(value, "host_ban");
}

function hasTargetClientId(
  value: unknown,
  type: string,
): value is { type: string; targetClientId: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    hasMessageType(value, type) &&
    "targetClientId" in value &&
    typeof value.targetClientId === "string" &&
    value.targetClientId.length > 0 &&
    value.targetClientId.length <= 128
  );
}

function isStoredVoteKickCollection(
  value: unknown,
): value is Record<string, StoredVoteKick> {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value) ||
    Object.keys(value).length > MAX_PLAYERS_PER_ROOM
  ) {
    return false;
  }
  return Object.entries(value).every(
    ([targetClientId, vote]) =>
      targetClientId.length > 0 &&
      targetClientId.length <= 128 &&
      isStoredVoteKick(vote) &&
      vote.eligibleVoterClientIds.every(
        (voterClientId) => voterClientId !== targetClientId,
      ),
  );
}

function isStoredVoteKick(value: unknown): value is StoredVoteKick {
  if (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    "eligibleVoterClientIds" in value &&
    "voterClientIds" in value
  ) {
    const eligibleVoterClientIds = value.eligibleVoterClientIds;
    const voterClientIds = value.voterClientIds;
    return (
      isUniqueClientIdList(
        eligibleVoterClientIds,
        MAX_PLAYERS_PER_ROOM - 1,
      ) &&
      isUniqueClientIdList(voterClientIds, MAX_PLAYERS_PER_ROOM - 1) &&
      voterClientIds.every((clientId) =>
        eligibleVoterClientIds.includes(clientId),
      )
    );
  }
  return false;
}

function isUniqueClientIdList(
  value: unknown,
  maxLength: number,
): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= maxLength &&
    value.every(
      (clientId) =>
        typeof clientId === "string" &&
        clientId.length > 0 &&
        clientId.length <= 128,
    ) &&
    new Set(value).size === value.length
  );
}

function isStoredRoomBanList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_ROOM_BANS &&
    value.every(
      (hash) =>
        typeof hash === "string" && /^[a-f0-9]{64}$/.test(hash),
    )
  );
}

function isChatMessageHistory(value: unknown): value is ChatMessage[] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_CHAT_HISTORY_MESSAGES &&
    value.every(isChatMessage)
  );
}

function isChatTimestampList(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.every(
      (timestamp) =>
        typeof timestamp === "number" && Number.isSafeInteger(timestamp),
    )
  );
}

function hasMessageType(value: unknown, type: string): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    value.type === type
  );
}

function getRemainingCooldown(
  readyAt: number | undefined,
  durationMs: number,
): number {
  if (readyAt === undefined) {
    return 0;
  }
  if (!Number.isSafeInteger(readyAt)) {
    throw new Error("Stored action cooldown is invalid.");
  }
  return Math.max(0, Math.min(durationMs, readyAt - Date.now()));
}

interface WeightedLoot {
  itemId: InventoryItemId;
  weight: number;
}

const SEARCH_COMPLICATIONS = [
  "A sudden squall roughens the open water, lowering the crew's launch estimate.",
  "A steep scramble costs the crew time; conditions offshore grow less forgiving.",
  "The tide surges through the camp, making the next launch more difficult.",
  "A gust scatters the supply pile, and the crew's launch estimate drops.",
];

function createInitialGameProgress(): GameProgress {
  return {
    actionsTaken: 0,
    searches: 0,
    fishingTrips: 0,
    itemsFound: 0,
    complications: 0,
    visitedLocationIds: [DEFAULT_ISLAND_LOCATION_ID],
  };
}

function createInitialCrewProject(): CrewProjectState {
  return {
    contributions: {},
    contributors: [],
    completed: false,
  };
}

function createInitialCrewObjectives(seed: number): CrewObjectivesState {
  const random = createSessionRandom((seed ^ 0xa53c9e21) >>> 0);
  const availableIds = Object.keys(
    CREW_OBJECTIVE_DEFINITIONS,
  ) as CrewObjectiveId[];
  const objectives: CrewObjectiveProgress[] = [];
  while (
    objectives.length < GAMEPLAY_CONFIG.crewObjectives.countPerRound &&
    availableIds.length > 0
  ) {
    const index = Math.floor(random.next() * availableIds.length);
    const id = availableIds.splice(index, 1)[0];
    if (id) {
      objectives.push({
        id,
        scoutedBy: [],
        contributions: {},
        contributors: [],
        completed: false,
      });
    }
  }
  return { objectives };
}

function createInitialWorldEventProgress(eventId: string): WorldEventProgress {
  return {
    eventId,
    scoutedBy: [],
    suppliedBy: [],
    completed: false,
  };
}

function isWorldEventId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^island-event-\d+$/.test(value) &&
    value.length <= 64
  );
}

const WORLD_EVENT_DEFINITIONS: readonly Omit<
  WorldEvent,
  "id" | "endsAt"
>[] = [
  {
    locationId: "tide-caves",
    title: "Low-tide cache",
    description: "The retreating tide has uncovered a pocket of sea shells.",
    bonusItemId: "shell",
    taskDescription: "Scout the cache, then bring rope to pack it for the crew.",
    supportItemId: "rope",
  },
  {
    locationId: "palm-grove",
    title: "Palm windfall",
    description: "A gust has shaken loose useful straight branches.",
    bonusItemId: "stick",
    taskDescription: "Scout the grove, then bring driftwood to bundle the branches.",
    supportItemId: "driftwood",
  },
  {
    locationId: "freshwater-spring",
    title: "Spring bloom",
    description: "Fresh growth has drawn coconuts and foragers to the spring.",
    bonusItemId: "coconut",
    taskDescription: "Scout the spring, then bring a stick to mark the safe trail.",
    supportItemId: "stick",
  },
  {
    locationId: "driftwood-cove",
    title: "Driftwood run",
    description: "A new line of timber has washed up along the cove.",
    bonusItemId: "driftwood",
    taskDescription: "Scout the cove, then bring rope to lash the timber together.",
    supportItemId: "rope",
  },
];

function getActiveWorldEvent(
  seed: number,
  startedAt: number,
  now: number,
): WorldEvent | null {
  if (startedAt <= 0 || now < startedAt) {
    return null;
  }
  const elapsed = now - startedAt;
  const cycleIndex = Math.floor(
    elapsed / GAMEPLAY_CONFIG.worldEvents.cycleDurationMs,
  );
  const cycleElapsed =
    elapsed % GAMEPLAY_CONFIG.worldEvents.cycleDurationMs;
  if (cycleElapsed >= GAMEPLAY_CONFIG.worldEvents.activeDurationMs) {
    return null;
  }

  const random = createSessionRandom(
    (seed ^ Math.imul(cycleIndex + 1, 0x9e3779b9)) >>> 0,
  );
  const definition =
    WORLD_EVENT_DEFINITIONS[
      Math.floor(random.next() * WORLD_EVENT_DEFINITIONS.length)
    ];
  if (!definition) {
    return null;
  }
  return {
    ...definition,
    id: `island-event-${cycleIndex}`,
    endsAt:
      startedAt +
      cycleIndex * GAMEPLAY_CONFIG.worldEvents.cycleDurationMs +
      GAMEPLAY_CONFIG.worldEvents.activeDurationMs,
  };
}

function getNextWorldEventBoundary(startedAt: number, now: number): number {
  const elapsed = Math.max(0, now - startedAt);
  const cycleIndex = Math.floor(
    elapsed / GAMEPLAY_CONFIG.worldEvents.cycleDurationMs,
  );
  const cycleElapsed =
    elapsed % GAMEPLAY_CONFIG.worldEvents.cycleDurationMs;
  return cycleElapsed < GAMEPLAY_CONFIG.worldEvents.activeDurationMs
    ? startedAt +
        cycleIndex * GAMEPLAY_CONFIG.worldEvents.cycleDurationMs +
        GAMEPLAY_CONFIG.worldEvents.activeDurationMs
    : startedAt +
        (cycleIndex + 1) * GAMEPLAY_CONFIG.worldEvents.cycleDurationMs;
}

function getScavengeChallengeKind(
  locationId: IslandLocationId,
): ScavengeChallengeKind {
  const features: readonly string[] =
    getIslandLocation(locationId).features;
  const priority: ScavengeChallengeKind[] = [
    "cave",
    "freshwater",
    "forest",
    "rocky",
    "shore",
    "water",
  ];
  return priority.find((feature) => features.includes(feature)) ?? "shore";
}

function recordGameAction(
  progress: GameProgress,
  locationId: IslandLocationId,
  details: {
    searches?: number;
    fishingTrips?: number;
    itemsFound?: number;
    complication?: boolean;
  } = {},
): GameProgress {
  return {
    actionsTaken: progress.actionsTaken + 1,
    searches: progress.searches + (details.searches ?? 0),
    fishingTrips: progress.fishingTrips + (details.fishingTrips ?? 0),
    itemsFound: progress.itemsFound + (details.itemsFound ?? 0),
    complications:
      progress.complications + (details.complication ? 1 : 0),
    visitedLocationIds: progress.visitedLocationIds.includes(locationId)
      ? progress.visitedLocationIds
      : [...progress.visitedLocationIds, locationId],
  };
}

function generateSessionSeed(): number {
  const seed = crypto.getRandomValues(new Uint32Array(1))[0] ?? 1;
  return seed || 1;
}

function createMermaidDiscoveryChances(): Pick<
  StoredMermaidSecret,
  "perfectSearchChancePercent" | "almostPerfectSearchChancePercent"
> {
  const { perfect, almostPerfect } =
    GAMEPLAY_CONFIG.mermaid.discoveryChancePercent;
  return {
    perfectSearchChancePercent:
      perfect.min + randomArrayIndex(perfect.max - perfect.min + 1),
    almostPerfectSearchChancePercent:
      almostPerfect.min +
      randomArrayIndex(almostPerfect.max - almostPerfect.min + 1),
  };
}

function createMermaidSecret(
  previousSecret?: StoredMermaidSecret,
  locationOverride?: IslandLocationId,
): StoredMermaidSecret {
  const locations = ISLAND_LOCATIONS.filter(
    (location) =>
      location.id !== DEFAULT_ISLAND_LOCATION_ID &&
      location.features.some((feature) => feature === "water"),
  );
  if (locations.length === 0) {
    throw new Error("Mermaid encounter locations and offerings must be configured.");
  }

  const newLocations = locationOverride
    ? locations.filter((location) => location.id === locationOverride)
    : previousSecret
      ? locations.filter(
          (location) => location.id !== previousSecret.locationId,
        )
      : locations;
  if (locationOverride && newLocations.length === 0) {
    throw new Error("The legacy mermaid location is not configured.");
  }
  const newRecipes = previousSecret
    ? MERMAID_BARGAIN_RECIPES.filter(
        (recipe) => recipe.id !== previousSecret.recipeId,
      )
    : MERMAID_BARGAIN_RECIPES;
  const locationPool = locationOverride
    ? newLocations
    : newLocations.length > 0
      ? newLocations
      : locations;
  const recipePool =
    newRecipes.length > 0 ? newRecipes : MERMAID_BARGAIN_RECIPES;
  const location = locationPool[randomArrayIndex(locationPool.length)];
  const recipe = recipePool[randomArrayIndex(recipePool.length)];
  if (!location || !recipe) {
    throw new Error("A mermaid encounter could not be selected.");
  }

  return {
    locationId: location.id,
    recipeId: recipe.id,
    contributions: {},
    discovered: false,
    dealMade: false,
    ...createMermaidDiscoveryChances(),
  };
}

function normalizeMermaidSecret(
  value: unknown,
): StoredMermaidSecret {
  if (isStoredMermaidSecret(value)) {
    return value;
  }
  if (isStoredMermaidSecretBeforeDiscoveryOdds(value)) {
    return {
      ...value,
      ...createMermaidDiscoveryChances(),
    };
  }
  if (!isLegacyStoredMermaidSecret(value)) {
    return createMermaidSecret();
  }

  if (!value.dealMade) {
    return {
      ...createMermaidSecret(undefined, value.locationId),
      discovered: value.discovered,
    };
  }

  const completedRecipe = MERMAID_BARGAIN_RECIPES.find(
    (recipe) =>
      calculateMermaidEscapeBonus(recipe.requirements) ===
      GAMEPLAY_CONFIG.mermaid.maxEscapeBonus,
  );
  if (!completedRecipe) {
    throw new Error("A maximum-reward mermaid bargain must be configured.");
  }
  return {
    locationId: value.locationId,
    recipeId: completedRecipe.id,
    contributions: { ...completedRecipe.requirements },
    discovered: true,
    dealMade: true,
    ...createMermaidDiscoveryChances(),
  };
}

function createPublicMermaidEncounter(secret: StoredMermaidSecret) {
  const recipe = getMermaidBargainRecipe(secret.recipeId);
  return {
    locationId: secret.locationId,
    requirements: recipe.requirements,
    contributions: secret.contributions,
    escapeBonus: calculateMermaidEscapeBonus(recipe.requirements),
  };
}

function getMermaidBargainRecipe(
  recipeId: MermaidBargainRecipeId,
): {
  id: MermaidBargainRecipeId;
  requirements: Partial<Record<InventoryItemId, number>>;
} {
  const recipe = MERMAID_BARGAIN_RECIPES.find(
    (entry) => entry.id === recipeId,
  );
  if (!recipe) {
    throw new Error("The mermaid's bargain recipe is not configured.");
  }
  return recipe;
}

function calculateMermaidEscapeBonus(
  requirements: Partial<Record<InventoryItemId, number>>,
): number {
  const difficultyWeights = {
    common: 1,
    uncommon: 2,
    rare: 3,
    epic: 4,
    legendary: 5,
  } as const;
  const difficulty = Object.entries(requirements).reduce(
    (total, [itemId, quantity]) => {
      if (!isInventoryItemId(itemId) || typeof quantity !== "number") {
        throw new Error("The mermaid's bargain requirements are invalid.");
      }
      return total + difficultyWeights[INVENTORY_ITEMS[itemId].rarity] * quantity;
    },
    0,
  );
  if (difficulty < 1) {
    throw new Error("The mermaid's bargain needs at least one offering.");
  }

  const boundedDifficulty = Math.min(difficulty, 20);
  const difficultyProgress = (boundedDifficulty - 1) / 19;
  const bonusRange =
    GAMEPLAY_CONFIG.mermaid.maxEscapeBonus -
    GAMEPLAY_CONFIG.mermaid.minEscapeBonus;
  return Math.round(
    GAMEPLAY_CONFIG.mermaid.minEscapeBonus +
      difficultyProgress * bonusRange,
  );
}

function isMermaidBargainComplete(
  requirements: Partial<Record<InventoryItemId, number>>,
  contributions: Partial<Record<InventoryItemId, number>>,
): boolean {
  return Object.entries(requirements).every(
    ([itemId, quantity]) =>
      isInventoryItemId(itemId) &&
      contributions[itemId] === quantity,
  );
}

function formatMermaidBargainProgress(secret: StoredMermaidSecret): string {
  const recipe = getMermaidBargainRecipe(secret.recipeId);
  return Object.entries(recipe.requirements)
    .map(([itemId, quantity]) => {
      if (!isInventoryItemId(itemId)) {
        throw new Error("The mermaid's bargain contains an invalid material.");
      }
      return `${INVENTORY_ITEMS[itemId].name} ${secret.contributions[itemId] ?? 0}/${quantity}`;
    })
    .join(" · ");
}

function randomArrayIndex(length: number): number {
  const value = crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
  return value % length;
}

function generateNextSessionSeed(previousSeed: number): number {
  const seed = generateSessionSeed();
  if (seed !== previousSeed) {
    return seed;
  }
  return seed === 0xffff_ffff ? 1 : seed + 1;
}

function createSessionRandom(initialState: number): {
  next: () => number;
  readonly state: number;
} {
  let state = initialState >>> 0;
  return {
    next: () => {
      state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
      return state / 4_294_967_296;
    },
    get state() {
      return state;
    },
  };
}

function rollSearchComplication(random: () => number): string | null {
  if (random() >= 0.1) {
    return null;
  }
  const index = Math.floor(random() * SEARCH_COMPLICATIONS.length);
  return SEARCH_COMPLICATIONS[index] ?? SEARCH_COMPLICATIONS[0] ?? null;
}

const LOCATION_SEARCH_LOOT: Record<IslandLocationId, readonly WeightedLoot[]> = {
  "northwestern-lookout": [
    { itemId: "stone", weight: 3 },
    { itemId: "shell", weight: 2 },
    { itemId: "driftwood", weight: 1 },
    { itemId: "compass", weight: 0.08 },
  ],
  "fern-ridge": [
    { itemId: "stick", weight: 4 },
    { itemId: "vine", weight: 3 },
    { itemId: "stone", weight: 1 },
    { itemId: "bamboo", weight: 1 },
  ],
  "cloud-canopy": [
    { itemId: "stick", weight: 3 },
    { itemId: "vine", weight: 2 },
    { itemId: "coconut", weight: 1 },
    { itemId: "palm_frond", weight: 1 },
  ],
  "eagle-crag": [
    { itemId: "stone", weight: 5 },
    { itemId: "shell", weight: 2 },
    { itemId: "tideglass", weight: 0.2 },
    { itemId: "scrap_metal", weight: 0.1 },
  ],
  "misty-ridge": [
    { itemId: "vine", weight: 4 },
    { itemId: "stick", weight: 2 },
    { itemId: "stone", weight: 1 },
  ],
  westwood: [
    { itemId: "stick", weight: 5 },
    { itemId: "vine", weight: 3 },
    { itemId: "palm_wood", weight: 2 },
    { itemId: "resin", weight: 1 },
  ],
  "palm-grove": [
    { itemId: "coconut", weight: 4 },
    { itemId: "vine", weight: 2 },
    { itemId: "stick", weight: 1 },
    { itemId: "palm_frond", weight: 2 },
  ],
  "orchid-meadow": [
    { itemId: "vine", weight: 4 },
    { itemId: "stick", weight: 2 },
    { itemId: "resin", weight: 0.5 },
  ],
  "highland-lookout": [
    { itemId: "stone", weight: 5 },
    { itemId: "stick", weight: 1 },
    { itemId: "tideglass", weight: 0.15 },
    { itemId: "compass", weight: 0.1 },
  ],
  "sunstone-arch": [
    { itemId: "stone", weight: 5 },
    { itemId: "tideglass", weight: 0.35 },
    { itemId: "scrap_metal", weight: 0.1 },
  ],
  "eastern-grove": [
    { itemId: "vine", weight: 3 },
    { itemId: "stick", weight: 2 },
    { itemId: "coconut", weight: 2 },
    { itemId: "bamboo", weight: 1 },
  ],
  "western-tidepool": [
    { itemId: "shell", weight: 5 },
    { itemId: "fish", weight: 1 },
    { itemId: "driftwood", weight: 1 },
    { itemId: "sailcloth", weight: 0.2 },
  ],
  "river-crossing": [
    { itemId: "fish", weight: 3 },
    { itemId: "stone", weight: 3 },
    { itemId: "vine", weight: 1 },
  ],
  "freshwater-spring": [
    { itemId: "fish", weight: 4 },
    { itemId: "vine", weight: 1 },
    { itemId: "stone", weight: 1 },
  ],
  "jungle-clearing": [
    { itemId: "vine", weight: 4 },
    { itemId: "stick", weight: 3 },
    { itemId: "coconut", weight: 1 },
    { itemId: "bamboo", weight: 1 },
    { itemId: "resin", weight: 0.5 },
  ],
  "basalt-garden": [
    { itemId: "stone", weight: 6 },
    { itemId: "tideglass", weight: 0.5 },
  ],
  "tide-caves": [
    { itemId: "stone", weight: 4 },
    { itemId: "shell", weight: 2 },
    { itemId: "tideglass", weight: 1 },
    { itemId: "stormheart", weight: 0.08 },
    { itemId: "scrap_metal", weight: 0.3 },
    { itemId: "propeller", weight: 0.03 },
  ],
  "wreck-shore": [
    { itemId: "shell", weight: 4 },
    { itemId: "driftwood", weight: 4 },
    { itemId: "coconut", weight: 1 },
    { itemId: "plank", weight: 0.8 },
    { itemId: "sailcloth", weight: 0.5 },
    { itemId: "scrap_metal", weight: 0.3 },
    { itemId: "tar", weight: 0.2 },
    { itemId: "rudder", weight: 0.08 },
    { itemId: "keel", weight: 0.04 },
    { itemId: "motor", weight: 0.01 },
  ],
  "driftwood-cove": [
    { itemId: "driftwood", weight: 5 },
    { itemId: "shell", weight: 2 },
    { itemId: "coconut", weight: 1 },
    { itemId: "palm_wood", weight: 2 },
    { itemId: "plank", weight: 0.6 },
  ],
  "waterfall-foot": [
    { itemId: "fish", weight: 3 },
    { itemId: "vine", weight: 2 },
    { itemId: "stick", weight: 1 },
    { itemId: "stone", weight: 1 },
    { itemId: "bamboo", weight: 0.8 },
  ],
  shellstrand: [
    { itemId: "shell", weight: 6 },
    { itemId: "driftwood", weight: 2 },
    { itemId: "coconut", weight: 1 },
  ],
  "southern-cove": [
    { itemId: "shell", weight: 3 },
    { itemId: "driftwood", weight: 2 },
    { itemId: "fish", weight: 1 },
    { itemId: "coconut", weight: 1 },
    { itemId: "oar", weight: 0.25 },
    { itemId: "sailcloth", weight: 0.1 },
  ],
  "southwest-cliffs": [
    { itemId: "stone", weight: 4 },
    { itemId: "shell", weight: 2 },
    { itemId: "driftwood", weight: 1 },
    { itemId: "scrap_metal", weight: 0.1 },
  ],
  "southern-lagoon": [
    { itemId: "fish", weight: 4 },
    { itemId: "vine", weight: 1 },
    { itemId: "coconut", weight: 1 },
  ],
  "southeast-bluffs": [
    { itemId: "stone", weight: 4 },
    { itemId: "shell", weight: 1 },
    { itemId: "tideglass", weight: 0.15 },
    { itemId: "compass", weight: 0.08 },
  ],
};

function rollSearchLoot(
  locationId: IslandLocationId,
  random: () => number,
): { itemId: InventoryItemId; quantity: number } {
  const options = LOCATION_SEARCH_LOOT[locationId];
  if (options.length === 0) {
    throw new Error(`No search loot is configured for ${locationId}.`);
  }
  return rollWeightedLoot(options, 3, random);
}

function rollFishingLoot(
  random: () => number,
): { itemId: InventoryItemId; quantity: number } {
  return rollWeightedLoot(
    [
      { itemId: "fish", weight: 8 },
      { itemId: "shell", weight: 2 },
      { itemId: "driftwood", weight: 1 },
      { itemId: "tideglass", weight: 0.15 },
    ],
    2,
    random,
  );
}

function rollWeightedLoot(
  options: readonly WeightedLoot[],
  maxCommonQuantity: number,
  random: () => number,
): { itemId: InventoryItemId; quantity: number } {
  const totalWeight = options.reduce((total, option) => total + option.weight, 0);
  let choice = random() * totalWeight;
  let selected = options[options.length - 1];
  for (const option of options) {
    choice -= option.weight;
    if (choice < 0) {
      selected = option;
      break;
    }
  }
  if (!selected) {
    throw new Error("A loot table must contain at least one item.");
  }

  const quantity =
    INVENTORY_ITEMS[selected.itemId].rarity === "common"
      ? 1 + Math.floor(random() * maxCommonQuantity)
      : 1;
  return { itemId: selected.itemId, quantity };
}

function addLocationDrops(
  drops: readonly LocationItemDrop[],
  incoming: Omit<LocationItemDrop, "dropId">,
  maxDrops = MAX_LOCATION_DROPS,
): LocationItemDrop[] | null {
  const nextDrops = [...drops];
  let remaining = incoming.quantity;

  for (
    let index = 0;
    index < nextDrops.length && remaining > 0;
    index += 1
  ) {
    const drop = nextDrops[index];
    if (
      !drop ||
      drop.locationId !== incoming.locationId ||
      drop.itemId !== incoming.itemId ||
      drop.droppedBy !== incoming.droppedBy
    ) {
      continue;
    }

    const added = Math.min(99 - drop.quantity, remaining);
    if (added > 0) {
      nextDrops[index] = { ...drop, quantity: drop.quantity + added };
      remaining -= added;
    }
  }

  while (remaining > 0) {
    if (nextDrops.length >= maxDrops) {
      return null;
    }
    const quantity = Math.min(99, remaining);
    nextDrops.push({
      dropId: crypto.randomUUID(),
      ...incoming,
      quantity,
    });
    remaining -= quantity;
  }

  return nextDrops;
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
    typeof value.roomId === "string" &&
    (!("resumeToken" in value) || isRoomResumeToken(value.resumeToken)) &&
    (!("name" in value) || typeof value.name === "string") &&
    (!("avatar" in value) || typeof value.avatar === "string") &&
    (!("skinTone" in value) || typeof value.skinTone === "string")
  );
}

function getNextConnectedPlayerId(
  players: RoomPlayer[],
  currentClientId: string,
): string | null {
  const currentIndex = players.findIndex(
    (player) => player.clientId === currentClientId,
  );
  const candidates =
    currentIndex >= 0
      ? [
          ...players.slice(currentIndex + 1),
          ...players.slice(0, currentIndex),
        ]
      : players;
  return (
    candidates.find(
      (player) => player.connected && player.clientId !== currentClientId,
    )?.clientId ?? null
  );
}

function sameStringLists(left: string[], right: string[]): boolean {
  return (
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  );
}

async function hashResumeToken(resumeToken: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(resumeToken),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

function isStoredMermaidSecret(
  value: unknown,
): value is StoredMermaidSecret {
  const { perfect, almostPerfect } =
    GAMEPLAY_CONFIG.mermaid.discoveryChancePercent;
  if (
    !isStoredMermaidSecretBase(value) ||
    !("perfectSearchChancePercent" in value) ||
    !isMermaidSearchChancePercent(value.perfectSearchChancePercent, perfect) ||
    !("almostPerfectSearchChancePercent" in value) ||
    !isMermaidSearchChancePercent(
      value.almostPerfectSearchChancePercent,
      almostPerfect,
    )
  ) {
    return false;
  }
  return true;
}

function isStoredMermaidSecretBeforeDiscoveryOdds(
  value: unknown,
): value is StoredMermaidSecretBeforeDiscoveryOdds {
  return (
    isStoredMermaidSecretBase(value) &&
    !("perfectSearchChancePercent" in value) &&
    !("almostPerfectSearchChancePercent" in value)
  );
}

function isStoredMermaidSecretBase(
  value: unknown,
): value is StoredMermaidSecretBeforeDiscoveryOdds {
  if (
    typeof value !== "object" ||
    value === null ||
    !("locationId" in value) ||
    !isMermaidLocationId(value.locationId) ||
    !("recipeId" in value) ||
    !isMermaidBargainRecipeId(value.recipeId) ||
    !("contributions" in value) ||
    !isStoredMermaidContributions(
      value.contributions,
      getMermaidBargainRecipe(value.recipeId).requirements,
    ) ||
    !("discovered" in value) ||
    typeof value.discovered !== "boolean" ||
    !("dealMade" in value) ||
    typeof value.dealMade !== "boolean"
  ) {
    return false;
  }

  const recipe = getMermaidBargainRecipe(value.recipeId);
  return (
    (!value.dealMade || value.discovered) &&
    value.dealMade ===
      isMermaidBargainComplete(recipe.requirements, value.contributions)
  );
}

function isMermaidSearchChancePercent(
  value: unknown,
  range: { min: number; max: number },
): value is number {
  return (
    isUnsignedInteger(value) &&
    value >= range.min &&
    value <= range.max
  );
}

function isLegacyStoredMermaidSecret(
  value: unknown,
): value is LegacyStoredMermaidSecret {
  return (
    typeof value === "object" &&
    value !== null &&
    "locationId" in value &&
    isMermaidLocationId(value.locationId) &&
    "offerItemId" in value &&
    isInventoryItemId(value.offerItemId) &&
    "discovered" in value &&
    typeof value.discovered === "boolean" &&
    "dealMade" in value &&
    typeof value.dealMade === "boolean" &&
    (!value.dealMade || value.discovered)
  );
}

function isMermaidLocationId(value: unknown): value is IslandLocationId {
  return (
    isIslandLocationId(value) &&
    ISLAND_LOCATIONS.some(
      (location) =>
        location.id === value &&
        location.id !== DEFAULT_ISLAND_LOCATION_ID &&
        location.features.some((feature) => feature === "water"),
    )
  );
}

function isMermaidBargainRecipeId(
  value: unknown,
): value is MermaidBargainRecipeId {
  return MERMAID_BARGAIN_RECIPES.some((recipe) => recipe.id === value);
}

function isStoredMermaidContributions(
  value: unknown,
  requirements: Partial<Record<InventoryItemId, number>>,
): value is Partial<Record<InventoryItemId, number>> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).length <= Object.keys(requirements).length &&
    Object.entries(value).every(
      ([itemId, quantity]) =>
        isInventoryItemId(itemId) &&
        isUnsignedInteger(quantity) &&
        quantity > 0 &&
        quantity <= (requirements[itemId] ?? 0),
    )
  );
}

function isUnsignedInteger(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

function isStoredGameSession(value: unknown): value is StoredGameSession {
  if (
    typeof value !== "object" ||
    value === null ||
    !("started" in value) ||
    typeof value.started !== "boolean" ||
    !("players" in value) ||
    !Array.isArray(value.players) ||
    value.players.length > MAX_PLAYERS_PER_ROOM ||
    !value.players.every(isStoredGamePlayer)
  ) {
    return false;
  }

  if (
    ("phase" in value &&
      value.phase !== "lobby" &&
      value.phase !== "active" &&
      value.phase !== "finished") ||
    ("seed" in value &&
      (typeof value.seed !== "number" ||
        !Number.isSafeInteger(value.seed) ||
        value.seed < 0 ||
        value.seed > 0xffff_ffff)) ||
    ("rngState" in value &&
      (typeof value.rngState !== "number" ||
        !Number.isSafeInteger(value.rngState) ||
        value.rngState < 0 ||
        value.rngState > 0xffff_ffff)) ||
    ("progress" in value && !isGameProgress(value.progress)) ||
    ("launchVotes" in value &&
      (!Array.isArray(value.launchVotes) ||
        !value.launchVotes.every(
          (clientId) => typeof clientId === "string" && clientId.length > 0,
        ) ||
        new Set(value.launchVotes).size !== value.launchVotes.length)) ||
    ("launchResult" in value &&
      value.launchResult !== null &&
      !isLaunchResult(value.launchResult)) ||
    ("startedAt" in value &&
      (typeof value.startedAt !== "number" ||
        !Number.isSafeInteger(value.startedAt) ||
        value.startedAt < 0)) ||
    ("activeChallenges" in value &&
      (!Array.isArray(value.activeChallenges) ||
        value.activeChallenges.length > MAX_PLAYERS_PER_ROOM ||
        !value.activeChallenges.every(isScavengeChallenge))) ||
    ("crewProject" in value && !isCrewProjectState(value.crewProject)) ||
    ("crewObjectives" in value &&
      !isCrewObjectivesState(value.crewObjectives)) ||
    ("worldEventProgress" in value &&
      value.worldEventProgress !== null &&
      !isWorldEventProgress(value.worldEventProgress)) ||
    ("completedWorldEventIds" in value &&
      (!Array.isArray(value.completedWorldEventIds) ||
        value.completedWorldEventIds.length > 512 ||
        !value.completedWorldEventIds.every(isWorldEventId) ||
        new Set(value.completedWorldEventIds).size !==
          value.completedWorldEventIds.length)) ||
    ("mermaidSecret" in value &&
      !isStoredMermaidSecret(value.mermaidSecret) &&
      !isStoredMermaidSecretBeforeDiscoveryOdds(value.mermaidSecret) &&
      !isLegacyStoredMermaidSecret(value.mermaidSecret))
  ) {
    return false;
  }

  const playerIds = new Set(
    value.players.map((player) => player.clientId),
  );
  const launchVotes =
    "launchVotes" in value && Array.isArray(value.launchVotes)
      ? value.launchVotes
      : [];
  if (launchVotes.some((clientId) => !playerIds.has(clientId))) {
    return false;
  }
  const activeChallenges =
    "activeChallenges" in value && Array.isArray(value.activeChallenges)
      ? value.activeChallenges
      : [];
  if (
    activeChallenges.some(
      (challenge) => !playerIds.has(challenge.clientId),
    ) ||
    new Set(activeChallenges.map((challenge) => challenge.clientId)).size !==
      activeChallenges.length
  ) {
    return false;
  }

  if (
    "phase" in value &&
    ((value.phase === "finished" &&
      (!("launchResult" in value) ||
        value.launchResult === null ||
        value.launchResult === undefined)) ||
      (value.phase !== "finished" &&
        "launchResult" in value &&
        value.launchResult !== null &&
        value.launchResult !== undefined))
  ) {
    return false;
  }

  return (
    playerIds.size === value.players.length &&
    new Set(
      value.players.flatMap((player) =>
        player.resumeToken ? [player.resumeToken] : [],
      ),
    ).size === value.players.filter((player) => player.resumeToken).length
  );
}

function isStoredGamePlayer(value: unknown): value is StoredGamePlayer {
  return (
    isPlayerProfile(value) &&
    "clientId" in value &&
    typeof value.clientId === "string" &&
    value.clientId.length > 0 &&
    (!("resumeToken" in value) ||
      value.resumeToken === undefined ||
      isRoomResumeToken(value.resumeToken)) &&
    (!("locationId" in value) || isIslandLocationId(value.locationId)) &&
    (!("health" in value) ||
      value.health === undefined ||
      (typeof value.health === "number" &&
        Number.isInteger(value.health) &&
        value.health >= 0 &&
        value.health <= SURVIVAL_CONFIG.maxHealth)) &&
    (!("stamina" in value) ||
      value.stamina === undefined ||
      (typeof value.stamina === "number" &&
        Number.isInteger(value.stamina) &&
        value.stamina >= 0 &&
        value.stamina <= SURVIVAL_CONFIG.maxStamina)) &&
    (!("nextHealthLossAt" in value) ||
      value.nextHealthLossAt === undefined ||
      value.nextHealthLossAt === null ||
      (typeof value.nextHealthLossAt === "number" &&
        Number.isSafeInteger(value.nextHealthLossAt) &&
        value.nextHealthLossAt >= 0)) &&
    (!("respawnAt" in value) ||
      value.respawnAt === undefined ||
      value.respawnAt === null ||
      (typeof value.respawnAt === "number" &&
        Number.isSafeInteger(value.respawnAt) &&
        value.respawnAt >= 0))
  );
}

function isStartCommand(value: unknown): value is { type: "start" } {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    value.type === "start"
  );
}

function isLaunchVoteCommand(value: unknown): value is { type: "launch_vote" } {
  return hasMessageType(value, "launch_vote");
}

function isRematchCommand(value: unknown): value is { type: "rematch" } {
  return hasMessageType(value, "rematch");
}

function isProfileCommand(
  value: unknown,
): value is { type: "profile"; profile: IncomingPlayerProfile } {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    value.type === "profile" &&
    "profile" in value &&
    typeof value.profile === "object" &&
    value.profile !== null &&
    "name" in value.profile &&
    typeof value.profile.name === "string" &&
    "avatar" in value.profile &&
    typeof value.profile.avatar === "string" &&
    isPlayerAvatar(value.profile.avatar) &&
    (!("skinTone" in value.profile) ||
      (typeof value.profile.skinTone === "string" &&
        isPlayerSkinTone(value.profile.skinTone)))
  );
}

function getConnectionProfile(url: URL): PlayerProfile | null {
  const name = url.searchParams.get("name");
  const avatar = url.searchParams.get("avatar");
  const skinTone = url.searchParams.get("skinTone");
  if (name === null && avatar === null && skinTone === null) {
    return {
      name: DEFAULT_PLAYER_NAME,
      avatar: DEFAULT_PLAYER_AVATAR,
      skinTone: DEFAULT_PLAYER_SKIN_TONE,
    };
  }

  if (
    name === null ||
    !isPlayerAvatar(avatar) ||
    (skinTone !== null && !isPlayerSkinTone(skinTone))
  ) {
    return null;
  }

  const normalizedName = normalizePlayerName(name);
  return normalizedName
    ? {
        name: normalizedName,
        avatar,
        skinTone: skinTone ?? DEFAULT_PLAYER_SKIN_TONE,
      }
    : null;
}

function generateRoomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(ROOM_CODE_LENGTH));
  return Array.from(
    bytes,
    (byte) => ROOM_CODE_ALPHABET[byte % ROOM_CODE_ALPHABET.length],
  ).join("");
}

function getRateLimitKey(request: Request): string {
  return request.headers.get("CF-Connecting-IP") ?? "local";
}

function jsonResponse(
  body: Record<string, string>,
  status = 200,
  additionalHeaders: Record<string, string> = {},
): Response {
  return Response.json(body, {
    status,
    headers: {
      ...CORS_HEADERS,
      "Cache-Control": "no-store",
      ...additionalHeaders,
    },
  });
}

function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(CORS_HEADERS)) {
    headers.set(name, value);
  }
  headers.set("Cache-Control", "no-store");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
