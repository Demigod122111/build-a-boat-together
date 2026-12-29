import {
  CREW_OBJECTIVE_DEFINITIONS,
  GAMEPLAY_CONFIG,
  MAX_PLAYERS_PER_ROOM,
  SURVIVAL_CONFIG,
  type CrewObjectiveId,
} from "./room-config";
import {
  isIslandLocationId,
  type IslandLocationId,
} from "./island-locations";
import {
  BOAT_COMPONENT_CATEGORIES,
  isBoatState,
  type BoatComponentCategory,
  type BoatComponentRecipeId,
  type BoatState,
} from "./boat";
import {
  isLocationItemDrop,
  isInventoryItemId,
  MAX_DEATH_LOCATION_DROPS,
  type InventoryItemId,
  type InventoryRecipeId,
  type InventoryStateMessage,
  type LocationItemDrop,
} from "./inventory";

export const PLAYER_AVATARS = [
  {
    id: "captain",
    label: "Captain",
  },
  {
    id: "navigator",
    label: "Navigator",
  },
  {
    id: "shipwright",
    label: "Shipwright",
  },
  {
    id: "scout",
    label: "Scout",
  },
  {
    id: "diver",
    label: "Diver",
  },
  {
    id: "tinkerer",
    label: "Tinkerer",
  },
] as const;
export const PLAYER_SKIN_TONES = [
  { id: "tone-1", label: "Light", color: "#f7d8c1" },
  { id: "tone-2", label: "Light-medium", color: "#e9bd98" },
  { id: "tone-3", label: "Medium", color: "#d99b72" },
  { id: "tone-4", label: "Tan", color: "#b97954" },
  { id: "tone-5", label: "Brown", color: "#8b573f" },
  { id: "tone-6", label: "Deep brown", color: "#5c3a31" },
] as const;
export const DEFAULT_PLAYER_NAME = "Sailor";
export const ACTION_COOLDOWN_DURATIONS_MS = {
  search: 3_000,
  fish: 5_000,
} as const;
export const MAX_CHAT_MESSAGE_LENGTH = 300;
export const MAX_CHAT_HISTORY_MESSAGES = 50;

export type PlayerAvatar = (typeof PLAYER_AVATARS)[number]["id"];
export type PlayerSkinTone = (typeof PLAYER_SKIN_TONES)[number]["id"];
export type CooldownAction = keyof typeof ACTION_COOLDOWN_DURATIONS_MS;

export interface PlayerActionCooldowns {
  locationId: IslandLocationId;
  searchRemainingMs: number;
  fishRemainingMs: number;
}

export const DEFAULT_PLAYER_AVATAR: PlayerAvatar = "captain";
export const DEFAULT_PLAYER_SKIN_TONE: PlayerSkinTone = "tone-3";

const ROOM_RESUME_TOKEN_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const LEGACY_PLAYER_AVATARS: Record<string, PlayerAvatar> = {
  "captain-male": "captain",
  "captain-female": "navigator",
  "captain-neutral": "shipwright",
  "🧭": "navigator",
  "🐚": "diver",
  "🦜": "scout",
  "⚓": "captain",
  "☀️": "tinkerer",
  "🌴": "shipwright",
};

export interface PlayerProfile {
  name: string;
  avatar: PlayerAvatar;
  skinTone: PlayerSkinTone;
}

export interface RoomPlayer extends PlayerProfile {
  clientId: string;
  connected: boolean;
  locationId?: IslandLocationId;
  survival?: PlayerSurvival;
}

export interface PlayerSurvival {
  health: number;
  stamina: number;
  respawnAt: number | null;
}

export type GamePhase = "lobby" | "active" | "finished";

export interface GameProgress {
  actionsTaken: number;
  searches: number;
  fishingTrips: number;
  itemsFound: number;
  complications: number;
  visitedLocationIds: IslandLocationId[];
}

export interface LaunchReadiness {
  canLaunch: boolean;
  baseEscapeChance: number;
  supplyBonus: number;
  complicationPenalty: number;
  mermaidBonus?: number;
  escapeChance: number;
  readyVotes: number;
  requiredVotes: number;
}

export type LaunchOutcome = "safe_escape" | "costly_escape" | "failed_escape";

export interface LaunchResult {
  outcome: LaunchOutcome;
  seed: number;
  roll: number;
  escapeChance: number;
  seaworthiness: number;
  supplyBonus: number;
  complicationPenalty: number;
  mermaidBonus?: number;
  crew: string[];
  installedComponents: string[];
  progress: GameProgress;
  summary: string;
}

export type ScavengeChallengeKind =
  | "forest"
  | "freshwater"
  | "rocky"
  | "shore"
  | "water"
  | "cave";

export interface ScavengeChallenge {
  challengeId: string;
  clientId: string;
  locationId: IslandLocationId;
  kind: ScavengeChallengeKind;
  startedAt: number;
  targetAt: number;
  expiresAt: number;
  windowMs: number;
}

export interface WorldEvent {
  id: string;
  locationId: IslandLocationId;
  title: string;
  description: string;
  bonusItemId: InventoryItemId;
  taskDescription: string;
  supportItemId: InventoryItemId;
  endsAt: number;
}

export interface WorldEventProgress {
  eventId: string;
  scoutedBy: string[];
  suppliedBy: string[];
  completed: boolean;
}

export interface MermaidEncounter {
  locationId: IslandLocationId;
  requirements: Partial<Record<InventoryItemId, number>>;
  contributions: Partial<Record<InventoryItemId, number>>;
  escapeBonus: number;
}

export interface CrewProjectState {
  contributions: Partial<Record<InventoryItemId, number>>;
  contributors: string[];
  completed: boolean;
}

export interface CrewObjectiveProgress {
  id: CrewObjectiveId;
  scoutedBy: string[];
  contributions: Partial<Record<InventoryItemId, number>>;
  contributors: string[];
  completed: boolean;
}

export interface CrewObjectivesState {
  objectives: CrewObjectiveProgress[];
}

export interface RoomGameState {
  phase: GamePhase;
  layoutSeed: number;
  progress: GameProgress;
  launchVotes: string[];
  launchReadiness: LaunchReadiness;
  activeChallenges?: ScavengeChallenge[];
  worldEvent?: WorldEvent | null;
  worldEventProgress?: WorldEventProgress | null;
  mermaidEncounter?: MermaidEncounter;
  crewProject?: CrewProjectState;
  crewObjectives?: CrewObjectivesState;
  launchResult?: LaunchResult;
}

export interface ChatMessageReply {
  id: string;
  playerName: string;
  message: string;
}

export interface ChatMessage {
  id: string;
  clientId: string;
  playerName: string;
  message: string;
  sentAt: number;
  replyTo?: ChatMessageReply;
}

export interface VoteKickState {
  targetClientId: string;
  voterClientIds: string[];
  requiredVotes: number;
}

export interface RoomState {
  players: RoomPlayer[];
  hostClientId: string | null;
  started: boolean;
  droppedItems?: LocationItemDrop[];
  boat?: BoatState;
  actionCooldowns?: PlayerActionCooldowns;
  game?: RoomGameState;
  chatMessages?: ChatMessage[];
  voteKicks?: VoteKickState[];
}

export type RoomCommand =
  | { type: "start" }
  | { type: "launch_vote" }
  | { type: "rematch" }
  | { type: "profile"; profile: PlayerProfile }
  | { type: "travel"; locationId: IslandLocationId }
  | { type: "inventory_request" }
  | { type: "inventory_move"; fromSlot: number; toSlot: number }
  | { type: "inventory_drop"; slotIndex: number; quantity: number }
  | {
      type: "inventory_give";
      slotIndex: number;
      quantity: number;
      targetClientId: string;
    }
  | { type: "inventory_consume"; slotIndex: number }
  | { type: "location_search" }
  | { type: "location_challenge_resolve"; challengeId: string }
  | { type: "location_fish" }
  | { type: "crew_project_contribute"; itemId: InventoryItemId }
  | {
      type: "crew_objective_contribute";
      objectiveId: CrewObjectiveId;
      itemId: InventoryItemId;
    }
  | { type: "world_event_contribute"; itemId: InventoryItemId }
  | {
      type: "mermaid_contribute";
      itemId: InventoryItemId;
      quantity: number;
    }
  | { type: "dev_spawn_mermaid" }
  | {
      type: "dev_give_item";
      targetClientId: string;
      itemId: InventoryItemId;
      quantity: number;
    }
  | { type: "location_pickup"; dropId: string }
  | { type: "inventory_craft"; recipeId: InventoryRecipeId }
  | { type: "boat_install"; recipeId: BoatComponentRecipeId }
  | { type: "boat_remove"; category: BoatComponentCategory }
  | { type: "chat_send"; message: string; replyToId?: string }
  | { type: "vote_kick"; targetClientId: string }
  | { type: "host_kick"; targetClientId: string }
  | { type: "host_ban"; targetClientId: string };

export interface RoomErrorMessage {
  type: "room_error";
  message: string;
}

export interface RoomActionResultMessage {
  type: "game_action_result";
  message: string;
}

export type RoomData =
  | RoomCommand
  | RoomErrorMessage
  | RoomActionResultMessage
  | InventoryStateMessage;

export function normalizePlayerName(value: string): string {
  const cleaned = value
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .replace(/\s+/g, " ");
  return Array.from(cleaned).slice(0, 20).join("");
}

export function isPlayerAvatar(value: unknown): value is PlayerAvatar {
  return (
    typeof value === "string" &&
    PLAYER_AVATARS.some((avatar) => avatar.id === value)
  );
}

export function isPlayerSkinTone(value: unknown): value is PlayerSkinTone {
  return (
    typeof value === "string" &&
    PLAYER_SKIN_TONES.some((skinTone) => skinTone.id === value)
  );
}

export function isRoomResumeToken(value: unknown): value is string {
  return typeof value === "string" && ROOM_RESUME_TOKEN_PATTERN.test(value);
}

export function migrateLegacyPlayerProfile(value: unknown): PlayerProfile | null {
  if (
    typeof value !== "object" ||
    value === null ||
    !("name" in value) ||
    typeof value.name !== "string" ||
    !("avatar" in value) ||
    typeof value.avatar !== "string"
  ) {
    return null;
  }

  const legacyAvatar = Object.prototype.hasOwnProperty.call(
    LEGACY_PLAYER_AVATARS,
    value.avatar,
  )
    ? LEGACY_PLAYER_AVATARS[value.avatar]
    : null;
  const avatar = isPlayerAvatar(value.avatar) ? value.avatar : legacyAvatar;
  const skinTone =
    "skinTone" in value
      ? isPlayerSkinTone(value.skinTone)
        ? value.skinTone
        : null
      : DEFAULT_PLAYER_SKIN_TONE;
  const name = normalizePlayerName(value.name);
  return name && avatar && skinTone ? { name, avatar, skinTone } : null;
}

export function isPlayerProfile(value: unknown): value is PlayerProfile {
  return (
    typeof value === "object" &&
    value !== null &&
    "name" in value &&
    typeof value.name === "string" &&
    value.name.length > 0 &&
    Array.from(value.name).length <= 20 &&
    normalizePlayerName(value.name) === value.name &&
    "avatar" in value &&
    isPlayerAvatar(value.avatar) &&
    "skinTone" in value &&
    isPlayerSkinTone(value.skinTone)
  );
}

export function isRoomPlayer(value: unknown): value is RoomPlayer {
  return (
    isPlayerProfile(value) &&
    "clientId" in value &&
    typeof value.clientId === "string" &&
    value.clientId.length > 0 &&
    "connected" in value &&
    typeof value.connected === "boolean" &&
    (!("locationId" in value) || isIslandLocationId(value.locationId)) &&
    (!("survival" in value) || isPlayerSurvival(value.survival))
  );
}

export function isPlayerSurvival(value: unknown): value is PlayerSurvival {
  if (
    typeof value !== "object" ||
    value === null ||
    !("health" in value) ||
    typeof value.health !== "number" ||
    !Number.isInteger(value.health) ||
    value.health < 0 ||
    value.health > SURVIVAL_CONFIG.maxHealth ||
    !("stamina" in value) ||
    typeof value.stamina !== "number" ||
    !Number.isInteger(value.stamina) ||
    value.stamina < 0 ||
    value.stamina > SURVIVAL_CONFIG.maxStamina ||
    !("respawnAt" in value) ||
    (value.respawnAt !== null &&
      (typeof value.respawnAt !== "number" ||
        !Number.isSafeInteger(value.respawnAt) ||
        value.respawnAt < 0))
  ) {
    return false;
  }

  return value.health === 0
    ? value.respawnAt !== null
    : value.respawnAt === null;
}

export function isRoomState(value: unknown): value is RoomState {
  if (
    typeof value !== "object" ||
    value === null
  ) {
    return false;
  }

  const playerList = "players" in value ? value.players : undefined;
  if (!isRoomPlayerList(playerList)) {
    return false;
  }
  const players = playerList;
  const voteKicks: VoteKickState[] = [];
  if ("voteKicks" in value) {
    const candidate = value.voteKicks;
    if (!isVoteKickStateList(candidate)) {
      return false;
    }
    voteKicks.push(...candidate);
  }

  if (
    !("hostClientId" in value) ||
    (value.hostClientId !== null && typeof value.hostClientId !== "string") ||
    !("started" in value) ||
    typeof value.started !== "boolean" ||
    ("droppedItems" in value &&
      (!Array.isArray(value.droppedItems) ||
        value.droppedItems.length > MAX_DEATH_LOCATION_DROPS ||
        !value.droppedItems.every(isLocationItemDrop))) ||
    ("boat" in value && !isBoatState(value.boat)) ||
    ("actionCooldowns" in value &&
      !isPlayerActionCooldowns(value.actionCooldowns)) ||
    ("chatMessages" in value &&
      (!Array.isArray(value.chatMessages) ||
        value.chatMessages.length > MAX_CHAT_HISTORY_MESSAGES ||
        !value.chatMessages.every(isChatMessage))) ||
    ("game" in value && !isRoomGameState(value.game))
  ) {
    return false;
  }

  const playerIds = new Set(players.map((player) => player.clientId));
  const connectedPlayers = players.filter((player) => player.connected);
  const gameState =
    "game" in value && isRoomGameState(value.game) ? value.game : null;
  return (
    playerIds.size === players.length &&
    voteKicks.every(
      (vote) => {
        const eligibleVoters = connectedPlayers.filter(
          (player) => player.clientId !== vote.targetClientId,
        );
        return (
          connectedPlayers.some(
            (player) => player.clientId === vote.targetClientId,
          ) &&
          vote.requiredVotes ===
            Math.floor(eligibleVoters.length / 2) + 1 &&
          vote.voterClientIds.every((clientId) =>
            eligibleVoters.some((player) => player.clientId === clientId),
          )
        );
      },
    ) &&
    (gameState === null ||
      gameState.launchVotes.every((clientId) => playerIds.has(clientId))) &&
    (value.hostClientId === null || playerIds.has(value.hostClientId))
  );
}

function isRoomPlayerList(value: unknown): value is RoomPlayer[] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_PLAYERS_PER_ROOM &&
    value.every(isRoomPlayer)
  );
}

function isVoteKickStateList(value: unknown): value is VoteKickState[] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_PLAYERS_PER_ROOM &&
    value.every(isVoteKickState)
  );
}

function isVoteKickState(value: unknown): value is VoteKickState {
  return (
    isRecord(value) &&
    typeof value.targetClientId === "string" &&
    value.targetClientId.length > 0 &&
    value.targetClientId.length <= 128 &&
    Array.isArray(value.voterClientIds) &&
    value.voterClientIds.length < MAX_PLAYERS_PER_ROOM &&
    value.voterClientIds.every(
      (clientId) =>
        typeof clientId === "string" &&
        clientId.length > 0 &&
        clientId.length <= 128 &&
        clientId !== value.targetClientId,
    ) &&
    new Set(value.voterClientIds).size === value.voterClientIds.length &&
    typeof value.requiredVotes === "number" &&
    Number.isSafeInteger(value.requiredVotes) &&
    value.requiredVotes > 0 &&
    value.requiredVotes <= MAX_PLAYERS_PER_ROOM
  );
}

function isChatMessageReply(value: unknown): value is ChatMessageReply {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    value.id.length > 0 &&
    value.id.length <= 128 &&
    typeof value.playerName === "string" &&
    value.playerName.length > 0 &&
    normalizePlayerName(value.playerName) === value.playerName &&
    typeof value.message === "string" &&
    value.message.length > 0 &&
    Array.from(value.message).length <= MAX_CHAT_MESSAGE_LENGTH &&
    value.message.trim() === value.message
  );
}

export function isChatMessage(value: unknown): value is ChatMessage {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    value.id.length > 0 &&
    value.id.length <= 128 &&
    typeof value.clientId === "string" &&
    value.clientId.length > 0 &&
    value.clientId.length <= 128 &&
    typeof value.playerName === "string" &&
    value.playerName.length > 0 &&
    normalizePlayerName(value.playerName) === value.playerName &&
    typeof value.message === "string" &&
    value.message.length > 0 &&
    Array.from(value.message).length <= MAX_CHAT_MESSAGE_LENGTH &&
    value.message.trim() === value.message &&
    isUnsignedInteger(value.sentAt) &&
    (value.replyTo === undefined || isChatMessageReply(value.replyTo))
  );
}

export function isRoomGameState(value: unknown): value is RoomGameState {
  if (!isRecord(value)) {
    return false;
  }

  const launchResult = value.launchResult;
  return (
    (value.phase === "lobby" ||
      value.phase === "active" ||
      value.phase === "finished") &&
    isUnsignedInteger(value.layoutSeed) &&
    isGameProgress(value.progress) &&
    Array.isArray(value.launchVotes) &&
    value.launchVotes.length <= MAX_PLAYERS_PER_ROOM &&
    value.launchVotes.every(
      (clientId) => typeof clientId === "string" && clientId.length > 0,
    ) &&
    new Set(value.launchVotes).size === value.launchVotes.length &&
    isLaunchReadiness(value.launchReadiness) &&
    (!("activeChallenges" in value) ||
      (Array.isArray(value.activeChallenges) &&
        value.activeChallenges.length <= MAX_PLAYERS_PER_ROOM &&
        value.activeChallenges.every(isScavengeChallenge))) &&
    (!("worldEvent" in value) ||
      value.worldEvent === null ||
      isWorldEvent(value.worldEvent)) &&
    (!("worldEventProgress" in value) ||
      value.worldEventProgress === null ||
      isWorldEventProgress(value.worldEventProgress)) &&
    (!("mermaidEncounter" in value) ||
      isMermaidEncounter(value.mermaidEncounter)) &&
    (!("crewProject" in value) || isCrewProjectState(value.crewProject)) &&
    (!("crewObjectives" in value) ||
      isCrewObjectivesState(value.crewObjectives)) &&
    (!("launchResult" in value) ||
      launchResult === undefined ||
      isLaunchResult(launchResult)) &&
    (value.phase !== "finished" || isLaunchResult(launchResult))
  );
}

export function isScavengeChallenge(
  value: unknown,
): value is ScavengeChallenge {
  return (
    isRecord(value) &&
    typeof value.challengeId === "string" &&
    value.challengeId.length > 0 &&
    value.challengeId.length <= 128 &&
    typeof value.clientId === "string" &&
    value.clientId.length > 0 &&
    value.clientId.length <= 128 &&
    isIslandLocationId(value.locationId) &&
    (value.kind === "forest" ||
      value.kind === "freshwater" ||
      value.kind === "rocky" ||
      value.kind === "shore" ||
      value.kind === "water" ||
      value.kind === "cave") &&
    isUnsignedInteger(value.startedAt) &&
    isUnsignedInteger(value.targetAt) &&
    isUnsignedInteger(value.expiresAt) &&
    typeof value.windowMs === "number" &&
    Number.isSafeInteger(value.windowMs) &&
    value.startedAt < value.targetAt &&
    value.targetAt <= value.expiresAt &&
    value.windowMs === GAMEPLAY_CONFIG.scavenging.challengeWindowMs &&
    (value.expiresAt - value.targetAt === value.windowMs / 2 ||
      (value.expiresAt - value.startedAt ===
        GAMEPLAY_CONFIG.scavenging.challengeDurationMs &&
        value.targetAt - value.startedAt >= value.windowMs / 2 &&
        value.targetAt - value.startedAt <=
          GAMEPLAY_CONFIG.scavenging.challengeLoopDurationMs -
            value.windowMs / 2) ||
      (value.expiresAt - value.startedAt ===
        GAMEPLAY_CONFIG.scavenging.challengeLoopDurationMs &&
        value.targetAt - value.startedAt >= value.windowMs / 2 &&
        value.expiresAt - value.targetAt >= value.windowMs / 2))
  );
}

export function isWorldEvent(value: unknown): value is WorldEvent {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    value.id.length > 0 &&
    value.id.length <= 64 &&
    isIslandLocationId(value.locationId) &&
    typeof value.title === "string" &&
    value.title.length > 0 &&
    value.title.length <= 80 &&
    typeof value.description === "string" &&
    value.description.length > 0 &&
    value.description.length <= 200 &&
    isInventoryItemId(value.bonusItemId) &&
    typeof value.taskDescription === "string" &&
    value.taskDescription.length > 0 &&
    value.taskDescription.length <= 200 &&
    isInventoryItemId(value.supportItemId) &&
    isUnsignedInteger(value.endsAt)
  );
}

export function isWorldEventProgress(
  value: unknown,
): value is WorldEventProgress {
  return (
    isRecord(value) &&
    typeof value.eventId === "string" &&
    value.eventId.length > 0 &&
    value.eventId.length <= 64 &&
    isUniqueClientIdList(value.scoutedBy) &&
    isUniqueClientIdList(value.suppliedBy) &&
    typeof value.completed === "boolean" &&
    value.completed ===
      (value.scoutedBy.length > 0 && value.suppliedBy.length > 0)
  );
}

export function isMermaidEncounter(value: unknown): value is MermaidEncounter {
  if (
    !isRecord(value) ||
    !isIslandLocationId(value.locationId) ||
    !isMermaidMaterialCounts(value.requirements) ||
    Object.keys(value.requirements).length === 0 ||
    !isMermaidMaterialCounts(value.contributions) ||
    !isIntegerField(
      value,
      "escapeBonus",
      GAMEPLAY_CONFIG.mermaid.minEscapeBonus,
      GAMEPLAY_CONFIG.mermaid.maxEscapeBonus,
    )
  ) {
    return false;
  }

  const requirements = value.requirements;
  const contributions = value.contributions;
  const hasNoExcessContributions = Object.entries(contributions).every(
    ([itemId, quantity]) =>
      isInventoryItemId(itemId) &&
      quantity <= (requirements[itemId] ?? 0),
  );
  const requirementsComplete = Object.entries(requirements).every(
    ([itemId, quantity]) =>
      isInventoryItemId(itemId) &&
      contributions[itemId] === quantity,
  );

  return hasNoExcessContributions && !requirementsComplete;
}

function isMermaidMaterialCounts(
  value: unknown,
): value is Partial<Record<InventoryItemId, number>> {
  return (
    isRecord(value) &&
    Object.keys(value).length <= 8 &&
    Object.entries(value).every(
      ([itemId, quantity]) =>
        isInventoryItemId(itemId) &&
        isUnsignedInteger(quantity) &&
        quantity > 0 &&
        quantity <= 99,
    )
  );
}

export function isCrewObjectivesState(
  value: unknown,
): value is CrewObjectivesState {
  return (
    isRecord(value) &&
    Array.isArray(value.objectives) &&
    value.objectives.length === GAMEPLAY_CONFIG.crewObjectives.countPerRound &&
    value.objectives.every(isCrewObjectiveProgress) &&
    new Set(value.objectives.map((objective) => objective.id)).size ===
      value.objectives.length
  );
}

function isCrewObjectiveProgress(
  value: unknown,
): value is CrewObjectiveProgress {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    !Object.prototype.hasOwnProperty.call(CREW_OBJECTIVE_DEFINITIONS, value.id) ||
    !isUniqueClientIdList(value.scoutedBy) ||
    !isUniqueClientIdList(value.contributors) ||
    !isRecord(value.contributions) ||
    typeof value.completed !== "boolean"
  ) {
    return false;
  }

  const definition =
    CREW_OBJECTIVE_DEFINITIONS[value.id as CrewObjectiveId];
  const requirements = definition.requirements;
  const contributions = value.contributions;
  const entries = Object.entries(contributions);
  const materialsComplete = Object.entries(requirements).every(
    ([itemId, quantity]) =>
      contributions[itemId as InventoryItemId] === quantity,
  );
  return (
    entries.every(
      ([itemId, quantity]) =>
        isInventoryItemId(itemId) &&
        Object.prototype.hasOwnProperty.call(requirements, itemId) &&
        typeof quantity === "number" &&
        Number.isSafeInteger(quantity) &&
        quantity >= 0 &&
        quantity <= requirements[itemId as keyof typeof requirements],
    ) &&
    value.completed === (value.scoutedBy.length > 0 && materialsComplete)
  );
}

function isUniqueClientIdList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_PLAYERS_PER_ROOM &&
    value.every(
      (clientId) =>
        typeof clientId === "string" &&
        clientId.length > 0 &&
        clientId.length <= 128,
    ) &&
    new Set(value).size === value.length
  );
}

export function isCrewProjectState(value: unknown): value is CrewProjectState {
  if (
    !isRecord(value) ||
    !isRecord(value.contributions) ||
    !Array.isArray(value.contributors) ||
    value.contributors.length > MAX_PLAYERS_PER_ROOM ||
    !value.contributors.every(
      (clientId) =>
        typeof clientId === "string" &&
        clientId.length > 0 &&
        clientId.length <= 128,
    ) ||
    new Set(value.contributors).size !== value.contributors.length ||
    typeof value.completed !== "boolean"
  ) {
    return false;
  }

  const entries = Object.entries(value.contributions);
  const contributions = value.contributions;
  return (
    entries.every(
      ([itemId, quantity]) =>
        isInventoryItemId(itemId) &&
        itemId in GAMEPLAY_CONFIG.crewProject.requirements &&
        typeof quantity === "number" &&
        Number.isSafeInteger(quantity) &&
        quantity >= 0 &&
        quantity <=
          GAMEPLAY_CONFIG.crewProject.requirements[
            itemId as keyof typeof GAMEPLAY_CONFIG.crewProject.requirements
          ],
    ) &&
    value.completed ===
      Object.entries(GAMEPLAY_CONFIG.crewProject.requirements).every(
        ([itemId, quantity]) => contributions[itemId] === quantity,
      )
  );
}

export function isGameProgress(value: unknown): value is GameProgress {
  return (
    typeof value === "object" &&
    value !== null &&
    isUnsignedIntegerField(value, "actionsTaken") &&
    isUnsignedIntegerField(value, "searches") &&
    isUnsignedIntegerField(value, "fishingTrips") &&
    isUnsignedIntegerField(value, "itemsFound") &&
    isUnsignedIntegerField(value, "complications") &&
    "visitedLocationIds" in value &&
    Array.isArray(value.visitedLocationIds) &&
    value.visitedLocationIds.every(isIslandLocationId) &&
    new Set(value.visitedLocationIds).size === value.visitedLocationIds.length
  );
}

export function isLaunchReadiness(value: unknown): value is LaunchReadiness {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.canLaunch === "boolean" &&
    isIntegerField(value, "baseEscapeChance", 0, 100) &&
    isIntegerField(value, "supplyBonus", 0, 20) &&
    isIntegerField(value, "complicationPenalty", 0, 20) &&
    (!("mermaidBonus" in value) ||
      isIntegerField(value, "mermaidBonus", 0, GAMEPLAY_CONFIG.mermaid.maxEscapeBonus)) &&
    isIntegerField(value, "escapeChance", 0, 100) &&
    isIntegerField(value, "readyVotes", 0, MAX_PLAYERS_PER_ROOM) &&
    isIntegerField(value, "requiredVotes", 0, MAX_PLAYERS_PER_ROOM) &&
    typeof value.readyVotes === "number" &&
    typeof value.requiredVotes === "number" &&
    value.readyVotes <= value.requiredVotes
  );
}

export function isLaunchResult(value: unknown): value is LaunchResult {
  return (
    typeof value === "object" &&
    value !== null &&
    "outcome" in value &&
    (value.outcome === "safe_escape" ||
      value.outcome === "costly_escape" ||
      value.outcome === "failed_escape") &&
    "seed" in value &&
    isUnsignedInteger(value.seed) &&
    isIntegerField(value, "roll", 0, 99) &&
    isIntegerField(value, "escapeChance", 0, 100) &&
    isIntegerField(value, "seaworthiness", 0, 100) &&
    isIntegerField(value, "supplyBonus", 0, 20) &&
    isIntegerField(value, "complicationPenalty", 0, 20) &&
    (!("mermaidBonus" in value) ||
      isIntegerField(value, "mermaidBonus", 0, GAMEPLAY_CONFIG.mermaid.maxEscapeBonus)) &&
    "crew" in value &&
    Array.isArray(value.crew) &&
    value.crew.length <= MAX_PLAYERS_PER_ROOM &&
    value.crew.every(
      (name) =>
        typeof name === "string" &&
        name.length > 0 &&
        Array.from(name).length <= 20,
    ) &&
    "installedComponents" in value &&
    Array.isArray(value.installedComponents) &&
    value.installedComponents.length <= BOAT_COMPONENT_CATEGORIES.length &&
    value.installedComponents.every(
      (name) => typeof name === "string" && name.length <= 100,
    ) &&
    "progress" in value &&
    isGameProgress(value.progress) &&
    "summary" in value &&
    typeof value.summary === "string" &&
    value.summary.length <= 500
  );
}

export function isPlayerActionCooldowns(
  value: unknown,
): value is PlayerActionCooldowns {
  return (
    typeof value === "object" &&
    value !== null &&
    "locationId" in value &&
    isIslandLocationId(value.locationId) &&
    "searchRemainingMs" in value &&
    typeof value.searchRemainingMs === "number" &&
    Number.isInteger(value.searchRemainingMs) &&
    value.searchRemainingMs >= 0 &&
    value.searchRemainingMs <= ACTION_COOLDOWN_DURATIONS_MS.search &&
    "fishRemainingMs" in value &&
    typeof value.fishRemainingMs === "number" &&
    Number.isInteger(value.fishRemainingMs) &&
    value.fishRemainingMs >= 0 &&
    value.fishRemainingMs <= ACTION_COOLDOWN_DURATIONS_MS.fish
  );
}

function isIntegerField(
  value: object,
  field: string,
  minimum: number,
  maximum: number,
): boolean {
  return (
    field in value &&
    typeof (value as Record<string, unknown>)[field] === "number" &&
    Number.isInteger((value as Record<string, number>)[field]) &&
    (value as Record<string, number>)[field] >= minimum &&
    (value as Record<string, number>)[field] <= maximum
  );
}

function isUnsignedIntegerField(value: object, field: string): boolean {
  return isIntegerField(value, field, 0, Number.MAX_SAFE_INTEGER);
}

function isUnsignedInteger(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

export function isRoomErrorMessage(value: unknown): value is RoomErrorMessage {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    value.type === "room_error" &&
    "message" in value &&
    typeof value.message === "string"
  );
}

export function isRoomActionResultMessage(
  value: unknown,
): value is RoomActionResultMessage {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    value.type === "game_action_result" &&
    "message" in value &&
    typeof value.message === "string"
  );
}
