"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Image from "next/image";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import type { PointerEvent as ReactPointerEvent, WheelEvent as ReactWheelEvent } from "react";
import {
  INVENTORY_RECIPES,
  INVENTORY_ITEMS,
  INVENTORY_RARITIES,
  INVENTORY_SLOT_COUNT,
  INVENTORY_STACK_LIMIT,
  addInventoryItems,
  consumeInventoryItems,
  countInventoryItem,
  isInventoryItemId,
  type InventoryItemId,
  type InventoryRecipe,
  type InventoryRecipeId,
  type InventorySlot,
  type LocationItemDrop,
  type PlayerInventory,
} from "@/lib/inventory";
import {
  BOAT_COMPONENT_CATEGORIES,
  BOAT_COMPONENT_RECIPES,
  calculateBoatAssessment,
  countBoatRecipeIngredients,
  createInitialBoatState,
  refundBoatComponentMaterials,
  type BoatComponentCategory,
  type BoatComponentRecipeId,
  type BoatState,
} from "@/lib/boat";
import {
  DEFAULT_ISLAND_LOCATION_ID,
  getIslandLocation,
  getNearbyIslandLocations,
  ISLAND_WORLD_SCALE,
  ISLAND_LOCATIONS,
  type IslandTravelTransition,
  type IslandLocationId,
} from "@/lib/island-locations";
import {
  FISHING_LOOT,
  LOCATION_SEARCH_LOOT,
  type WeightedLoot,
} from "@/lib/location-loot";
import {
  playGameSound,
  setGameEffectsVolume,
  setGameMusicEnabled,
  setGameMusicVolume,
  stopGameAudio,
  type GameSoundEffect,
} from "@/lib/game-audio";
import {
  MAX_CHAT_MESSAGE_LENGTH,
  type ChatMessage,
  type PlayerActionCooldowns,
  type RoomPlayer,
  type PlayerAvatar,
  type PlayerSkinTone,
  type RoomGameState,
  type RoomCommand,
  type VoteKickState,
  type LaunchOutcome,
  PLAYER_SKIN_TONES,
} from "@/lib/room-profile";
import {
  CREW_OBJECTIVE_DEFINITIONS,
  EXHAUSTION_STAMINA_THRESHOLD,
  GAMEPLAY_CONFIG,
  MIN_PLAYERS_TO_START,
  SURVIVAL_CONFIG,
  type CrewObjectiveId,
  getScavengeStaminaCost,
  isSurvivalFood,
} from "@/lib/room-config";
import { AvatarPortrait } from "./avatar-portrait";
import styles from "./island-game.module.css";

const MAP_WIDTH = 2400;
const MAP_HEIGHT = 1600;
const WORLD_WIDTH = MAP_WIDTH * ISLAND_WORLD_SCALE;
const WORLD_HEIGHT = MAP_HEIGHT * ISLAND_WORLD_SCALE;
const TEXTURE_WIDTH = 1200;
const TEXTURE_HEIGHT = 800;
const SCAVENGE_STAMINA_COSTS = {
  miss: getScavengeStaminaCost("miss"),
  normal: getScavengeStaminaCost("normal"),
  bonus: getScavengeStaminaCost("bonus"),
  perfect: getScavengeStaminaCost("perfect"),
};
const WATER_TILE_SIZE = 1024;
const MIN_ZOOM = 0.025;
const MAX_ZOOM = 1.3;
const GAME_SETTINGS_STORAGE_KEY = "zosenshiyo-game-settings";
const GAME_SETTINGS_EVENT = "zosenshiyo-game-settings-change";
const MAP_TUTORIAL_STORAGE_KEY = "zosenshiyo-map-tutorial-seen";
const MAP_TUTORIAL_DURATION_MS = 7_000;
const INTRO_CUTSCENE_STORAGE_PREFIX = "zosenshiyo-intro-seen";
const INVENTORY_RECIPE_IDS = Object.keys(
  INVENTORY_RECIPES,
) as InventoryRecipeId[];
const BOAT_COMPONENT_RECIPE_IDS = Object.keys(
  BOAT_COMPONENT_RECIPES,
) as BoatComponentRecipeId[];
const BOAT_CATEGORY_LABELS: Record<BoatComponentCategory, string> = {
  hull: "Hull",
  steering: "Steering",
  propulsion: "Propulsion",
  safety: "Safety",
};

function subscribeToNothing(): () => void {
  return () => { };
}

function getClientSnapshot(): boolean {
  return true;
}

function getServerSnapshot(): boolean {
  return false;
}

type LocationLabelMode = "auto" | "always" | "hidden";
type MotionMode = "system" | "reduced" | "full";
type GameMenu =
  | "crew"
  | "inventory"
  | "boat"
  | "location-actions"
  | "settings"
  | "chat";

interface GameSettings {
  locationLabels: LocationLabelMode;
  motion: MotionMode;
  zoomSensitivity: number;
  showMapZoomControls: boolean;
  music: boolean;
  soundEffects: boolean;
  musicVolume: number;
  effectsVolume: number;
}

const DEFAULT_GAME_SETTINGS: GameSettings = {
  locationLabels: "auto",
  motion: "system",
  zoomSensitivity: 1,
  showMapZoomControls: false,
  music: true,
  soundEffects: true,
  musicVolume: 0.45,
  effectsVolume: 0.8,
};
const DEFAULT_GAME_SETTINGS_SNAPSHOT = JSON.stringify(DEFAULT_GAME_SETTINGS);

interface Camera {
  x: number;
  y: number;
  zoom: number;
}

interface MapPointerPosition {
  x: number;
  y: number;
}

interface PinchGesture {
  distance: number;
  centerX: number;
  centerY: number;
}

interface ShorelinePoint {
  x: number;
  y: number;
  angle: number;
}

const TRAVEL_ANIMATION_DURATION_MS = 700;

let cachedIslandPainting: HTMLCanvasElement | null = null;
let cachedIslandPaintingSeed: number | null = null;
let cachedWaterTile: HTMLCanvasElement | null = null;
let cachedShorelinePoints: ShorelinePoint[] | null = null;
let cachedShorelineSeed: number | null = null;

export default function IslandGame({
  roomCode,
  clientId,
  players,
  hostClientId,
  inventory,
  boat,
  game,
  isHost,
  voteKicks,
  actionCooldowns,
  cooldownsReceivedAt,
  chatMessages,
  inventoryError,
  onInventoryMove,
  onTravel,
  actionError,
  actionMessage,
  actionMessageVersion,
  travelTransitions,
  onLeaveRoom,
  droppedItems,
  onDropInventoryItem,
  onGiveInventoryItem,
  onConsumeFood,
  onSearchLocation,
  onResolveScavengeChallenge,
  onFishLocation,
  onContributeProject,
  onContributeObjective,
  onContributeWorldEvent,
  onContributeMermaid,
  onDevSpawnMermaid,
  onDevGiveItem,
  onPickUpLocationItem,
  onCraftRecipe,
  onInstallBoatComponent,
  onRemoveBoatComponent,
  onSendChatMessage,
  onLaunchVote,
  onRematch,
  onModeratePlayer,
}: {
  roomCode: string;
  clientId: string;
  players: RoomPlayer[];
  hostClientId: string | null;
  inventory: PlayerInventory | null;
  boat: BoatState | undefined;
  game: RoomGameState | undefined;
  isHost: boolean;
  voteKicks: VoteKickState[];
  actionCooldowns: PlayerActionCooldowns | undefined;
  cooldownsReceivedAt: number;
  chatMessages: ChatMessage[];
  inventoryError: string;
  onInventoryMove: (fromSlot: number, toSlot: number) => void;
  onTravel: (locationId: IslandLocationId) => void;
  actionError: string;
  actionMessage: string;
  actionMessageVersion: number;
  travelTransitions: IslandTravelTransition[];
  onLeaveRoom: () => void;
  droppedItems: LocationItemDrop[];
  onDropInventoryItem: (slotIndex: number, quantity: number) => void;
  onGiveInventoryItem: (
    slotIndex: number,
    targetClientId: string,
    quantity: number,
  ) => void;
  onConsumeFood: (slotIndex: number) => void;
  onSearchLocation: () => void;
  onResolveScavengeChallenge: (challengeId: string) => void;
  onFishLocation: () => void;
  onContributeProject: (itemId: InventoryItemId) => void;
  onContributeObjective: (
    objectiveId: CrewObjectiveId,
    itemId: InventoryItemId,
  ) => void;
  onContributeWorldEvent: (itemId: InventoryItemId) => void;
  onContributeMermaid: (itemId: InventoryItemId, quantity: number) => void;
  onDevSpawnMermaid: () => void;
  onDevGiveItem: (
    targetClientId: string,
    itemId: InventoryItemId,
    quantity: number,
  ) => void;
  onPickUpLocationItem: (dropId: string) => void;
  onCraftRecipe: (recipeId: InventoryRecipeId) => void;
  onInstallBoatComponent: (recipeId: BoatComponentRecipeId) => void;
  onRemoveBoatComponent: (category: BoatComponentCategory) => void;
  onSendChatMessage: (message: string, replyToId?: string) => void;
  onLaunchVote: () => void;
  onRematch: () => void;
  onModeratePlayer: (
    command: Extract<
      RoomCommand,
      { type: "vote_kick" | "host_kick" | "host_ban" }
    >,
  ) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const crewTriggerRef = useRef<HTMLButtonElement>(null);
  const settingsTriggerRef = useRef<HTMLButtonElement>(null);
  const developerMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const howToPlayTriggerRef = useRef<HTMLButtonElement>(null);
  const crewBoardTriggerRef = useRef<HTMLButtonElement>(null);
  const crewBoardCloseRef = useRef<HTMLButtonElement>(null);
  const chatTriggerRef = useRef<HTMLButtonElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const chatMessageListRef = useRef<HTMLDivElement>(null);
  const chatTouchStartRef = useRef<{
    messageId: string;
    clientX: number;
    clientY: number;
  } | null>(null);
  const chatScrollTopRef = useRef(0);
  const chatWasOpenRef = useRef(false);
  const settingsSnapshot = useSyncExternalStore(
    subscribeToGameSettings,
    getGameSettingsSnapshot,
    getServerGameSettingsSnapshot,
  );
  const [fallbackSettings, setFallbackSettings] =
    useState<GameSettings | null>(null);
  const [settingsStorageError, setSettingsStorageError] = useState("");
  const [audioError, setAudioError] = useState("");
  const settings = fallbackSettings ?? parseGameSettings(settingsSnapshot);
  const currentLocationId =
    players.find((player) => player.clientId === clientId)?.locationId ??
    DEFAULT_ISLAND_LOCATION_ID;
  const currentPlayer = players.find((player) => player.clientId === clientId);
  const survival = currentPlayer?.survival ?? {
    health: SURVIVAL_CONFIG.maxHealth,
    stamina: SURVIVAL_CONFIG.maxStamina,
    respawnAt: null,
  };
  const playerIsDowned =
    survival.health <= 0 || survival.respawnAt !== null;
  const currentLocation = getIslandLocation(currentLocationId);
  const layoutSeed = game?.layoutSeed ?? 0;
  const initialLocationRef = useRef(currentLocation);
  const [cameraView, setCameraView] = useState<Camera>({
    x: currentLocation.x * ISLAND_WORLD_SCALE,
    y: currentLocation.y * ISLAND_WORLD_SCALE,
    zoom: 0.5,
  });
  const cameraRef = useRef(cameraView);
  const cameraAnimationFrameRef = useRef<number | null>(null);
  const lastLocationIdRef = useRef(currentLocationId);
  const viewportRef = useRef({ width: 0, height: 0 });
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });
  const [animationTime, setAnimationTime] = useState(0);
  const mapPointersRef = useRef(new Map<number, MapPointerPosition>());
  const pinchGestureRef = useRef<PinchGesture | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [canvasError, setCanvasError] = useState("");
  const [openMenu, setOpenMenu] = useState<GameMenu | null>(null);
  const crewExpanded = openMenu === "crew";
  const inventoryOpen = openMenu === "inventory";
  const boatOpen = openMenu === "boat";
  const locationActionsOpen = openMenu === "location-actions";
  const settingsOpen = openMenu === "settings";
  const chatOpen = openMenu === "chat";
  const activeScavengeChallenge = game?.activeChallenges?.find(
    (challenge) => challenge.clientId === clientId,
  );
  const activeChallengeId = activeScavengeChallenge?.challengeId ?? null;
  const activeChallengeExpiry = activeScavengeChallenge?.expiresAt ?? 0;
  const [mapTutorialOpen, setMapTutorialOpen] = useState(false);
  const [howToPlayOpen, setHowToPlayOpen] = useState(false);
  const [developerMenuOpen, setDeveloperMenuOpen] = useState(false);
  const [crewBoardOpen, setCrewBoardOpen] = useState(false);
  const [inventoryTab, setInventoryTab] = useState<"pack" | "recipes">("pack");
  const [chatDraft, setChatDraft] = useState("");
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [readChatMessageIds, setReadChatMessageIds] = useState<Set<string>>(
    () => new Set(),
  );
  const lastNotifiedChatMessageIdRef = useRef(
    chatMessages[chatMessages.length - 1]?.id ?? null,
  );
  const chatNotificationPlayingRef = useRef(false);
  const lastScrolledChatIdRef = useRef<string | null>(null);
  const unreadChatCount = chatOpen
    ? 0
    : chatMessages.filter(
        (message) =>
          message.clientId !== clientId &&
          !readChatMessageIds.has(message.id),
      ).length;
  const chatMessageElements = chatMessages.map((message) => {
    const sentAt = new Date(message.sentAt);
    return (
      <article
        className={styles.chatMessage}
        data-chat-message-id={message.id}
        data-own={message.clientId === clientId}
        key={message.id}
        onTouchStart={(event) => {
          if (event.touches.length !== 1) {
            chatTouchStartRef.current = null;
            return;
          }
          const touch = event.touches[0];
          if (touch) {
            chatTouchStartRef.current = {
              messageId: message.id,
              clientX: touch.clientX,
              clientY: touch.clientY,
            };
          }
        }}
        onTouchEnd={(event) => {
          const start = chatTouchStartRef.current;
          chatTouchStartRef.current = null;
          const touch = event.changedTouches[0];
          if (!start || start.messageId !== message.id || !touch) {
            return;
          }
          const deltaX = touch.clientX - start.clientX;
          const deltaY = touch.clientY - start.clientY;
          if (
            Math.abs(deltaX) >= 56 &&
            Math.abs(deltaX) > Math.abs(deltaY) * 1.25
          ) {
            setReplyingTo(message);
          }
        }}
        onTouchCancel={() => {
          chatTouchStartRef.current = null;
        }}
      >
        <div className={styles.chatMessageMeta}>
          <span>{message.playerName}</span>
          <time dateTime={sentAt.toISOString()}>
            {sentAt.toLocaleTimeString([], {
              hour: "numeric",
              minute: "2-digit",
            })}
          </time>
        </div>
        {message.replyTo && (
          <div className={styles.chatQuotedMessage}>
            <strong>{message.replyTo.playerName}</strong>
            <p>{message.replyTo.message}</p>
          </div>
        )}
        <p>{message.message}</p>
        <button
          aria-label={`Reply to message from ${message.playerName}`}
          className={styles.chatMessageReply}
          onClick={() => setReplyingTo(message)}
          type="button"
        >
          Reply
        </button>
      </article>
    );
  });
  const chatReplyPreview = replyingTo && (
    <div className={styles.chatReplyPreview}>
      <div>
        <strong>Replying to {replyingTo.playerName}</strong>
        <p>{replyingTo.message}</p>
      </div>
      <button
        aria-label="Cancel reply"
        className={styles.chatReplyCancel}
        onClick={() => setReplyingTo(null)}
        type="button"
      >
        ×
      </button>
    </div>
  );
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [selectedInventorySlot, setSelectedInventorySlot] = useState<number | null>(
    0,
  );
  const [itemUseCooldown, setItemUseCooldown] = useState(false);
  const [moveSourceSlot, setMoveSourceSlot] = useState<number | null>(null);
  const [cooldownClock, setCooldownClock] = useState(0);
  const [challengeClock, setChallengeClock] = useState(0);
  const [challengeAnimation, setChallengeAnimation] = useState<{
    challengeId: string;
    startedAt: number;
  } | null>(null);
  const [worldEventClock, setWorldEventClock] = useState(0);
  const [worldEventCollapsedKey, setWorldEventCollapsedKey] = useState<
    string | null
  >(null);
  const [mermaidCollapsed, setMermaidCollapsed] = useState(false);
  const challengeResolverRef = useRef(onResolveScavengeChallenge);
  const resolvedChallengeIdRef = useRef<string | null>(null);
  const itemUseCooldownTimeoutRef = useRef<number | null>(null);
  const resolveScavengeChallenge = useCallback((challengeId: string | null) => {
    if (
      !challengeId ||
      resolvedChallengeIdRef.current === challengeId
    ) {
      return;
    }
    resolvedChallengeIdRef.current = challengeId;
    challengeResolverRef.current(challengeId);
  }, []);

  const markVisibleChatMessagesAsRead = useCallback(() => {
    const messageList = chatMessageListRef.current;
    if (!messageList) {
      return;
    }

    const listBounds = messageList.getBoundingClientRect();
    const visibleMessageIds = new Set<string>();
    for (const element of messageList.querySelectorAll<HTMLElement>(
      "[data-chat-message-id]",
    )) {
      const bounds = element.getBoundingClientRect();
      if (bounds.bottom > listBounds.top && bounds.top < listBounds.bottom) {
        const messageId = element.dataset.chatMessageId;
        if (messageId) {
          visibleMessageIds.add(messageId);
        }
      }
    }
    if (visibleMessageIds.size === 0) {
      return;
    }

    const activeMessageIds = new Set(chatMessages.map((message) => message.id));
    setReadChatMessageIds((current) => {
      const next = new Set<string>();
      let changed = false;
      for (const messageId of current) {
        if (activeMessageIds.has(messageId)) {
          next.add(messageId);
        } else {
          changed = true;
        }
      }
      for (const messageId of visibleMessageIds) {
        if (!next.has(messageId)) {
          next.add(messageId);
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [chatMessages]);
  const prefersReducedMotion = useReducedMotion();
  const reducedMotion =
    settings.motion === "reduced" ||
    (settings.motion === "system" && Boolean(prefersReducedMotion));
  const reducedMotionRef = useRef(reducedMotion);
  const currentBoat = boat ?? createInitialBoatState();
  const boatAssessment = calculateBoatAssessment(currentBoat);
  const launchReadiness = game?.launchReadiness;
  const worldEvent = game?.worldEvent ?? null;
  const mermaidEncounter = game?.mermaidEncounter ?? null;
  const isAtMermaidLocation =
    mermaidEncounter?.locationId === currentLocationId;
  const activeEventId = worldEvent?.id ?? null;
  const activeEventKey = worldEvent
    ? `${worldEvent.id}:${worldEvent.endsAt}`
    : null;
  const hasLaunchVote = game?.launchVotes.includes(clientId) ?? false;
  const displayedEscapeChance =
    launchReadiness?.escapeChance ?? boatAssessment.escapeChance;
  const canLaunch =
    launchReadiness?.canLaunch ?? Boolean(currentBoat.components.hull);
  const localActionCooldowns =
    actionCooldowns?.locationId === currentLocationId
      ? actionCooldowns
      : null;

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("game-viewport-locked");
    return () => root.classList.remove("game-viewport-locked");
  }, []);

  useEffect(() => {
    challengeResolverRef.current = onResolveScavengeChallenge;
  }, [onResolveScavengeChallenge]);

  useEffect(
    () => () => {
      if (itemUseCooldownTimeoutRef.current !== null) {
        window.clearTimeout(itemUseCooldownTimeoutRef.current);
      }
    },
    [],
  );

  useEffect(() => {
    if (!activeChallengeId) {
      resolvedChallengeIdRef.current = null;
      return;
    }

    resolvedChallengeIdRef.current = null;
    const startAnimation = window.setTimeout(() => {
      const startedAt = Date.now();
      setChallengeAnimation({ challengeId: activeChallengeId, startedAt });
      setChallengeClock(startedAt);
    }, 0);
    const timer = window.setInterval(() => setChallengeClock(Date.now()), 30);
    return () => {
      window.clearTimeout(startAnimation);
      window.clearInterval(timer);
    };
  }, [activeChallengeId]);

  useLayoutEffect(() => {
    if (
      !activeChallengeId ||
      howToPlayOpen ||
      crewBoardOpen ||
      confirmLeave
    ) {
      return;
    }

    function handleScavengeSpace(event: KeyboardEvent): void {
      if (
        (event.code !== "Space" && event.key !== " ") ||
        event.repeat ||
        event.isComposing
      ) {
        return;
      }

      const target = event.target;
      if (target instanceof HTMLElement) {
        if (
          target.isContentEditable ||
          target.closest("input, textarea, select, [role='textbox']")
        ) {
          return;
        }
      }

      event.preventDefault();
      resolveScavengeChallenge(activeChallengeId);
    }

    window.addEventListener("keydown", handleScavengeSpace, true);
    return () =>
      window.removeEventListener("keydown", handleScavengeSpace, true);
  }, [
    activeChallengeId,
    confirmLeave,
    crewBoardOpen,
    howToPlayOpen,
    resolveScavengeChallenge,
  ]);

  useEffect(() => {
    if (
      activeChallengeId &&
      challengeClock > activeChallengeExpiry &&
      resolvedChallengeIdRef.current !== activeChallengeId
    ) {
      resolvedChallengeIdRef.current = activeChallengeId;
      challengeResolverRef.current(activeChallengeId);
    }
  }, [activeChallengeExpiry, activeChallengeId, challengeClock]);

  useEffect(() => {
    if (!activeEventId) {
      return;
    }
    const updateClock = () => setWorldEventClock(Date.now());
    const initialUpdate = window.setTimeout(updateClock, 0);
    const timer = window.setInterval(updateClock, 1_000);
    return () => {
      window.clearTimeout(initialUpdate);
      window.clearInterval(timer);
    };
  }, [activeEventId]);

  useEffect(() => {
    if (!activeEventKey) {
      return;
    }

    const timer = window.setTimeout(
      () => setWorldEventCollapsedKey(activeEventKey),
      5_000,
    );
    return () => window.clearTimeout(timer);
  }, [activeEventKey]);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);

  useLayoutEffect(() => {
    if (!chatOpen) {
      chatWasOpenRef.current = false;
      return;
    }

    if (!chatWasOpenRef.current) {
      const messageList = chatMessageListRef.current;
      if (messageList) {
        messageList.scrollTop = chatScrollTopRef.current;
      }
      chatWasOpenRef.current = true;
    }
  }, [chatOpen]);

  useEffect(() => {
    if (!chatOpen) {
      return;
    }

    const newestMessage = chatMessages[chatMessages.length - 1];
    const newestMessageId = newestMessage?.id ?? null;

    if (newestMessageId !== lastScrolledChatIdRef.current) {
      chatEndRef.current?.scrollIntoView({
        behavior: reducedMotion ? "auto" : "smooth",
        block: "end",
      });
      lastScrolledChatIdRef.current = newestMessageId;
    }
    const readFrame = window.requestAnimationFrame(
      markVisibleChatMessagesAsRead,
    );
    return () => window.cancelAnimationFrame(readFrame);
  }, [
    chatMessages,
    chatOpen,
    markVisibleChatMessagesAsRead,
    reducedMotion,
  ]);

  useEffect(() => {
    const newestMessage = chatMessages[chatMessages.length - 1];
    const newestMessageId = newestMessage?.id ?? null;
    const previousMessageId = lastNotifiedChatMessageIdRef.current;
    if (newestMessageId === previousMessageId) {
      return;
    }

    const previousIndex = previousMessageId
      ? chatMessages.findIndex((message) => message.id === previousMessageId)
      : -1;
    const newMessages =
      previousIndex >= 0
        ? chatMessages.slice(previousIndex + 1)
        : newestMessage
          ? [newestMessage]
          : [];
    lastNotifiedChatMessageIdRef.current = newestMessageId;

    if (
      !settings.soundEffects ||
      chatNotificationPlayingRef.current ||
      !newMessages.some((message) => message.clientId !== clientId)
    ) {
      return;
    }

    chatNotificationPlayingRef.current = true;
    void playGameSound("message", settings.effectsVolume)
      .catch((error: unknown) => {
        setAudioError(getAudioErrorMessage(error));
      })
      .finally(() => {
        chatNotificationPlayingRef.current = false;
      });
  }, [chatMessages, clientId, settings.effectsVolume, settings.soundEffects]);

  useEffect(() => {
    if (!settings.music) {
      return;
    }

    let activated = false;
    const activateAudio = () => {
      if (activated) {
        return;
      }
      activated = true;
      void setGameMusicEnabled(true, settings.musicVolume).catch((error: unknown) => {
        setAudioError(getAudioErrorMessage(error));
      });
    };
    window.addEventListener("pointerdown", activateAudio);
    window.addEventListener("keydown", activateAudio);
    return () => {
      window.removeEventListener("pointerdown", activateAudio);
      window.removeEventListener("keydown", activateAudio);
    };
  }, [settings.music, settings.musicVolume]);

  useEffect(() => () => stopGameAudio(), []);

  useEffect(() => {
    if (!settings.soundEffects || !actionMessage) {
      return;
    }
    const effect: GameSoundEffect | null =
      actionMessage.startsWith("Found") ||
        actionMessage.startsWith("Caught") ||
        actionMessage.startsWith("Picked up") ||
        actionMessage.startsWith("You received ")
        ? "loot"
        : actionMessage.startsWith("Crafted") ||
          actionMessage.includes("installed on the crew's boat")
          ? "build"
          : null;
    if (effect) {
      void playGameSound(effect, settings.effectsVolume).catch((error: unknown) => {
        setAudioError(getAudioErrorMessage(error));
      });
    }
  }, [actionMessage, settings.effectsVolume, settings.soundEffects]);

  const previousLocationIdRef = useRef(currentLocationId);
  useEffect(() => {
    if (
      previousLocationIdRef.current !== currentLocationId &&
      settings.soundEffects
    ) {
      void playGameSound("travel", settings.effectsVolume).catch((error: unknown) => {
        setAudioError(getAudioErrorMessage(error));
      });
    }
    previousLocationIdRef.current = currentLocationId;
  }, [currentLocationId, settings.effectsVolume, settings.soundEffects]);

  const previousGamePhaseRef = useRef(game?.phase);
  useEffect(() => {
    if (
      previousGamePhaseRef.current !== "finished" &&
      game?.phase === "finished" &&
      game.launchResult &&
      settings.soundEffects
    ) {
      const effect: GameSoundEffect =
        game.launchResult.outcome === "safe_escape"
          ? "safe-escape"
          : game.launchResult.outcome === "costly_escape"
            ? "costly-escape"
            : "failed-escape";
      void playGameSound(effect, settings.effectsVolume).catch((error: unknown) => {
        setAudioError(getAudioErrorMessage(error));
      });
    }
    previousGamePhaseRef.current = game?.phase;
  }, [game?.phase, game?.launchResult, settings.effectsVolume, settings.soundEffects]);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(MAP_TUTORIAL_STORAGE_KEY) === "shown") {
        return;
      }
    } catch (storageError) {
      console.error("Could not read the map tutorial setting.", storageError);
    }

    const showTimeout = window.setTimeout(() => {
      setMapTutorialOpen(true);
      try {
        window.localStorage.setItem(MAP_TUTORIAL_STORAGE_KEY, "shown");
      } catch (storageError) {
        console.error("Could not save the map tutorial setting.", storageError);
      }
    }, 0);
    return () => window.clearTimeout(showTimeout);
  }, []);

  useEffect(() => {
    if (!mapTutorialOpen) {
      return;
    }
    const hideTimeout = window.setTimeout(
      () => setMapTutorialOpen(false),
      MAP_TUTORIAL_DURATION_MS,
    );
    return () => window.clearTimeout(hideTimeout);
  }, [mapTutorialOpen]);

  useEffect(() => {
    if (
      !localActionCooldowns ||
      cooldownsReceivedAt <= 0 ||
      Math.max(
        localActionCooldowns.searchRemainingMs,
        localActionCooldowns.fishRemainingMs,
      ) <= 0
    ) {
      return;
    }

    let timeout: number;
    const updateCooldownClock = () => {
      const now = performance.now();
      setCooldownClock(now);
      const initialRemaining = Math.max(
        localActionCooldowns.searchRemainingMs,
        localActionCooldowns.fishRemainingMs,
      );
      if (initialRemaining - Math.max(0, now - cooldownsReceivedAt) > 0) {
        timeout = window.setTimeout(updateCooldownClock, 250);
      }
    };

    timeout = window.setTimeout(updateCooldownClock, 0);
    return () => window.clearTimeout(timeout);
  }, [cooldownsReceivedAt, localActionCooldowns]);

  function updateSettings(changes: Partial<GameSettings>): void {
    const nextSettings = { ...settings, ...changes };
    if (changes.music !== undefined) {
      void setGameMusicEnabled(changes.music, nextSettings.musicVolume).catch((error: unknown) => {
        setAudioError(getAudioErrorMessage(error));
      });
      setAudioError("");
    }
    if (changes.musicVolume !== undefined) {
      setGameMusicVolume(nextSettings.musicVolume);
    }
    if (changes.effectsVolume !== undefined) {
      setGameEffectsVolume(nextSettings.effectsVolume);
    }
    try {
      window.localStorage.setItem(
        GAME_SETTINGS_STORAGE_KEY,
        JSON.stringify(nextSettings),
      );
      setFallbackSettings(null);
      setSettingsStorageError("");
      window.dispatchEvent(new Event(GAME_SETTINGS_EVENT));
    } catch {
      setFallbackSettings(nextSettings);
      setSettingsStorageError(
        "Settings could not be saved and will reset when you leave.",
      );
    }
  }

  const closeSettings = useCallback(() => {
    setOpenMenu(null);
    settingsTriggerRef.current?.focus();
  }, [setOpenMenu]);

  const closeHowToPlay = useCallback(() => {
    setHowToPlayOpen(false);
    howToPlayTriggerRef.current?.focus();
  }, []);

  const closeDeveloperMenu = useCallback(() => {
    setDeveloperMenuOpen(false);
    developerMenuTriggerRef.current?.focus();
  }, []);

  const closeCrewBoard = useCallback(() => {
    setCrewBoardOpen(false);
    window.requestAnimationFrame(() => crewBoardTriggerRef.current?.focus());
  }, []);

  useEffect(() => {
    function handleSettingsEscape(event: KeyboardEvent): void {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        confirmLeave
      ) {
        return;
      }
      if (
        event.target instanceof Element &&
        event.target.closest("[aria-modal='true']")
      ) {
        return;
      }

      event.preventDefault();
      if (settingsOpen) {
        closeSettings();
      } else {
        setOpenMenu("settings");
        settingsTriggerRef.current?.focus();
      }
    }

    window.addEventListener("keydown", handleSettingsEscape);
    return () => window.removeEventListener("keydown", handleSettingsEscape);
  }, [closeSettings, confirmLeave, settingsOpen]);

  const cancelCameraAnimation = useCallback(() => {
    if (cameraAnimationFrameRef.current !== null) {
      cancelAnimationFrame(cameraAnimationFrameRef.current);
      cameraAnimationFrameRef.current = null;
    }
  }, []);

  const animateCameraToLocation = useCallback(
    (locationId: IslandLocationId) => {
      cancelCameraAnimation();
      const location = getIslandLocation(locationId);
      const camera = cameraRef.current;
      const startX = camera.x;
      const startY = camera.y;
      const targetX = location.x * ISLAND_WORLD_SCALE;
      const targetY = location.y * ISLAND_WORLD_SCALE;

      if (reducedMotion || !viewportRef.current.width) {
        camera.x = targetX;
        camera.y = targetY;
        constrainCamera(
          camera,
          viewportRef.current.width,
          viewportRef.current.height,
        );
        setCameraView({ ...camera });
        return;
      }

      const startTime = performance.now();
      const updateCamera = (time: number) => {
        const progress = clamp(
          (time - startTime) / TRAVEL_ANIMATION_DURATION_MS,
          0,
          1,
        );
        const easedProgress = easeInOutCubic(progress);
        camera.x = startX + (targetX - startX) * easedProgress;
        camera.y = startY + (targetY - startY) * easedProgress;
        constrainCamera(
          camera,
          viewportRef.current.width,
          viewportRef.current.height,
        );
        setCameraView({ ...camera });

        if (progress < 1) {
          cameraAnimationFrameRef.current =
            requestAnimationFrame(updateCamera);
        } else {
          cameraAnimationFrameRef.current = null;
        }
      };

      cameraAnimationFrameRef.current = requestAnimationFrame(updateCamera);
    },
    [cancelCameraAnimation, reducedMotion],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) {
      setCanvasError("Your browser could not start the island map.");
      return;
    }

    const painting = getIslandPainting(layoutSeed);
    const waterPattern = createWaterPattern(context);
    let frameId = 0;
    let cameraInitialized = false;

    const draw = (timestamp: number) => {
      frameId = requestAnimationFrame(draw);
      const { width, height } = viewportRef.current;
      if (!width || !height) {
        return;
      }

      const camera = cameraRef.current;
      context.clearRect(0, 0, width, height);
      context.fillStyle = "#174b5a";
      context.fillRect(0, 0, width, height);
      context.save();
      context.translate(width / 2, height / 2);
      context.scale(camera.zoom, camera.zoom);
      context.translate(-camera.x, -camera.y);
      const animationTime = reducedMotionRef.current ? 0 : timestamp;
      drawInfiniteWater(context, waterPattern, width, height, camera, animationTime);
      context.drawImage(painting, 0, 0, WORLD_WIDTH, WORLD_HEIGHT);
      context.save();
      context.scale(ISLAND_WORLD_SCALE, ISLAND_WORLD_SCALE);
      paintAnimatedShoreline(context, animationTime / 1000, layoutSeed);
      context.restore();
      context.restore();
    };

    const resizeObserver = new ResizeObserver(([entry]) => {
      if (!entry) {
        return;
      }

      const { width, height } = entry.contentRect;
      if (!width || !height) {
        return;
      }

      viewportRef.current = { width, height };
      setViewportSize({ width, height });
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * pixelRatio);
      canvas.height = Math.round(height * pixelRatio);
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

      if (!cameraInitialized) {
        const initialZoom = getInitialCameraZoom(width, height);
        cameraRef.current = {
          x: initialLocationRef.current.x * ISLAND_WORLD_SCALE,
          y: initialLocationRef.current.y * ISLAND_WORLD_SCALE,
          zoom: initialZoom,
        };
        cameraInitialized = true;
      }

      constrainCamera(cameraRef.current, width, height);
      setCameraView({ ...cameraRef.current });
    });

    resizeObserver.observe(canvas);
    frameId = requestAnimationFrame(draw);
    return () => {
      resizeObserver.disconnect();
      cancelAnimationFrame(frameId);
      if (cameraAnimationFrameRef.current !== null) {
        cancelAnimationFrame(cameraAnimationFrameRef.current);
      }
    };
  }, [layoutSeed]);

  useEffect(() => {
    if (travelTransitions.length === 0 || reducedMotion) {
      return;
    }

    let frameId = 0;
    const updateAnimation = (time: number) => {
      setAnimationTime(time);
      if (
        travelTransitions.some(
          (transition) =>
            time - transition.startedAt < TRAVEL_ANIMATION_DURATION_MS,
        )
      ) {
        frameId = requestAnimationFrame(updateAnimation);
      }
    };

    frameId = requestAnimationFrame(updateAnimation);
    return () => cancelAnimationFrame(frameId);
  }, [reducedMotion, travelTransitions]);

  useEffect(() => {
    if (lastLocationIdRef.current === currentLocationId) {
      return;
    }

    lastLocationIdRef.current = currentLocationId;
    animateCameraToLocation(currentLocationId);
  }, [animateCameraToLocation, currentLocationId]);

  function zoomAt(screenX: number, screenY: number, factor: number): void {
    cancelCameraAnimation();
    const { width, height } = viewportRef.current;
    const camera = cameraRef.current;
    const nextZoom = clamp(camera.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    if (nextZoom === camera.zoom) {
      return;
    }

    const worldX = (screenX - width / 2) / camera.zoom + camera.x;
    const worldY = (screenY - height / 2) / camera.zoom + camera.y;
    camera.x = worldX - (screenX - width / 2) / nextZoom;
    camera.y = worldY - (screenY - height / 2) / nextZoom;
    camera.zoom = nextZoom;
    constrainCamera(camera, width, height);
    setCameraView({ ...camera });
  }

  function handleWheel(event: ReactWheelEvent<HTMLCanvasElement>): void {
    event.preventDefault();
    const bounds = event.currentTarget.getBoundingClientRect();
    zoomAt(
      event.clientX - bounds.left,
      event.clientY - bounds.top,
      Math.exp(-event.deltaY * 0.001 * settings.zoomSensitivity),
    );
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLCanvasElement>): void {
    cancelCameraAnimation();
    const bounds = event.currentTarget.getBoundingClientRect();
    const pointers = mapPointersRef.current;
    pointers.set(event.pointerId, {
      x: event.clientX - bounds.left,
      y: event.clientY - bounds.top,
    });
    event.currentTarget.setPointerCapture(event.pointerId);
    pinchGestureRef.current = getPinchGesture(pointers);
    setIsDragging(pointers.size === 1);
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLCanvasElement>): void {
    const pointers = mapPointersRef.current;
    const previousPosition = pointers.get(event.pointerId);
    if (!previousPosition) {
      return;
    }

    const bounds = event.currentTarget.getBoundingClientRect();
    const nextPosition = {
      x: event.clientX - bounds.left,
      y: event.clientY - bounds.top,
    };
    pointers.set(event.pointerId, nextPosition);

    if (pointers.size === 2) {
      const previousPinch = pinchGestureRef.current;
      const nextPinch = getPinchGesture(pointers);
      pinchGestureRef.current = nextPinch;
      const { width, height } = viewportRef.current;
      if (
        !previousPinch ||
        !nextPinch ||
        previousPinch.distance <= 0 ||
        nextPinch.distance <= 0 ||
        !width ||
        !height
      ) {
        return;
      }

      const camera = cameraRef.current;
      const nextZoom = clamp(
        camera.zoom * (nextPinch.distance / previousPinch.distance),
        MIN_ZOOM,
        MAX_ZOOM,
      );
      const worldX =
        (previousPinch.centerX - width / 2) / camera.zoom + camera.x;
      const worldY =
        (previousPinch.centerY - height / 2) / camera.zoom + camera.y;
      camera.x =
        worldX - (nextPinch.centerX - width / 2) / nextZoom;
      camera.y =
        worldY - (nextPinch.centerY - height / 2) / nextZoom;
      camera.zoom = nextZoom;
      constrainCamera(camera, width, height);
      setCameraView({ ...camera });
      return;
    }

    pinchGestureRef.current = null;
    if (pointers.size !== 1) {
      return;
    }

    const camera = cameraRef.current;
    camera.x -= (nextPosition.x - previousPosition.x) / camera.zoom;
    camera.y -= (nextPosition.y - previousPosition.y) / camera.zoom;
    constrainCamera(
      camera,
      viewportRef.current.width,
      viewportRef.current.height,
    );
    setCameraView({ ...camera });
  }

  function handlePointerEnd(event: ReactPointerEvent<HTMLCanvasElement>): void {
    const pointers = mapPointersRef.current;
    if (!pointers.delete(event.pointerId)) {
      return;
    }
    pinchGestureRef.current = getPinchGesture(pointers);
    setIsDragging(pointers.size === 1);
  }

  function resetMap(): void {
    cancelCameraAnimation();
    const { width, height } = viewportRef.current;
    if (!width || !height) {
      return;
    }

    const initialZoom = getInitialCameraZoom(width, height);
    cameraRef.current = {
      x: currentLocation.x * ISLAND_WORLD_SCALE,
      y: currentLocation.y * ISLAND_WORLD_SCALE,
      zoom: initialZoom,
    };
    setCameraView({ ...cameraRef.current });
  }

  function chooseInventorySlot(slotIndex: number): void {
    if (!inventory || playerIsDowned) {
      return;
    }

    if (moveSourceSlot !== null) {
      if (moveSourceSlot !== slotIndex) {
        onInventoryMove(moveSourceSlot, slotIndex);
        setSelectedInventorySlot(null);
      }
      setMoveSourceSlot(null);
      return;
    }

    setSelectedInventorySlot(
      inventory.slots[slotIndex] ? slotIndex : null,
    );
  }

  function beginInventoryMove(): void {
    if (
      selectedInventorySlot !== null &&
      inventory?.slots[selectedInventorySlot]
    ) {
      setMoveSourceSlot(selectedInventorySlot);
    }
  }

  function guardSelectedItemUse(action: () => void): void {
    if (itemUseCooldown) {
      return;
    }

    setItemUseCooldown(true);
    if (itemUseCooldownTimeoutRef.current !== null) {
      window.clearTimeout(itemUseCooldownTimeoutRef.current);
    }
    itemUseCooldownTimeoutRef.current = window.setTimeout(() => {
      itemUseCooldownTimeoutRef.current = null;
      setItemUseCooldown(false);
    }, 600);
    action();
  }

  const selectedStack =
    selectedInventorySlot === null
      ? null
      : inventory?.slots[selectedInventorySlot] ?? null;
  const selectedFoodEffects =
    selectedStack && isSurvivalFood(selectedStack.itemId)
      ? SURVIVAL_CONFIG.food[selectedStack.itemId]
      : null;
  const canEatSelectedFood =
    selectedFoodEffects !== null &&
    !playerIsDowned &&
    ((selectedFoodEffects.health > 0 &&
      survival.health < SURVIVAL_CONFIG.maxHealth) ||
      (selectedFoodEffects.stamina > 0 &&
        survival.stamina < SURVIVAL_CONFIG.maxStamina));
  const selectedItem = selectedStack
    ? INVENTORY_ITEMS[selectedStack.itemId]
    : null;
  const projectRequirements = GAMEPLAY_CONFIG.crewProject.requirements;
  const selectedProjectRequirement =
    selectedStack &&
    Object.prototype.hasOwnProperty.call(
      projectRequirements,
      selectedStack.itemId,
    )
      ? projectRequirements[
          selectedStack.itemId as keyof typeof projectRequirements
        ]
      : 0;
  const crewProject = game?.crewProject;
  const crewObjectives = game?.crewObjectives;
  const selectedProjectRemaining =
    selectedProjectRequirement -
    (selectedStack && crewProject
      ? crewProject.contributions[selectedStack.itemId] ?? 0
      : 0);
  const challengeElapsed =
    activeScavengeChallenge &&
    challengeAnimation?.challengeId === activeChallengeId
      ? Math.max(
          0,
          challengeClock - challengeAnimation.startedAt,
        )
      : 0;
  const challengeLoopIndex = Math.floor(
    challengeElapsed / GAMEPLAY_CONFIG.scavenging.challengeLoopDurationMs,
  );
  const challengeLoopElapsed =
    challengeElapsed % GAMEPLAY_CONFIG.scavenging.challengeLoopDurationMs;
  const challengeLoopTargetAt =
    activeScavengeChallenge &&
    challengeLoopIndex < GAMEPLAY_CONFIG.scavenging.challengeLoopCount
      ? activeScavengeChallenge.targetAt -
        activeScavengeChallenge.startedAt +
        challengeLoopIndex *
          GAMEPLAY_CONFIG.scavenging.challengeLoopDurationMs
      : activeScavengeChallenge
        ? activeScavengeChallenge.targetAt -
          activeScavengeChallenge.startedAt
        : 0;
  const challengeTimingDifference = Math.abs(
    challengeElapsed - challengeLoopTargetAt,
  );
  const challengePosition =
    activeScavengeChallenge &&
    activeScavengeChallenge.expiresAt > activeScavengeChallenge.startedAt
      ? clamp(
          (challengeLoopElapsed /
            GAMEPLAY_CONFIG.scavenging.challengeLoopDurationMs) *
            100,
          0,
          100,
        )
      : 0;
  const challengeTargetPosition =
    activeScavengeChallenge &&
    activeScavengeChallenge.expiresAt > activeScavengeChallenge.startedAt
      ? ((activeScavengeChallenge.targetAt -
          activeScavengeChallenge.startedAt) /
          GAMEPLAY_CONFIG.scavenging.challengeLoopDurationMs) *
        100
      : 0;
  const challengeWindowWidth =
    activeScavengeChallenge &&
    activeScavengeChallenge.expiresAt > activeScavengeChallenge.startedAt
      ? (activeScavengeChallenge.windowMs /
          GAMEPLAY_CONFIG.scavenging.challengeLoopDurationMs) *
        100
      : 0;
  const challengeBonusWindowWidth =
    activeScavengeChallenge &&
    activeScavengeChallenge.expiresAt > activeScavengeChallenge.startedAt
      ? (GAMEPLAY_CONFIG.scavenging.challengeBonusWindowMs /
          GAMEPLAY_CONFIG.scavenging.challengeLoopDurationMs) *
        100
      : 0;
  const challengePerfectWindowWidth =
    activeScavengeChallenge &&
    activeScavengeChallenge.expiresAt > activeScavengeChallenge.startedAt
      ? (GAMEPLAY_CONFIG.scavenging.challengePerfectWindowMs /
          GAMEPLAY_CONFIG.scavenging.challengeLoopDurationMs) *
        100
      : 0;
  const challengeInWindow =
    activeScavengeChallenge !== undefined &&
    challengeTimingDifference <= activeScavengeChallenge.windowMs / 2;
  const challengeBonusInWindow =
    activeScavengeChallenge !== undefined &&
    challengeTimingDifference <=
      GAMEPLAY_CONFIG.scavenging.challengeBonusWindowMs / 2;
  const challengePerfectInWindow =
    activeScavengeChallenge !== undefined &&
    challengeTimingDifference <=
      GAMEPLAY_CONFIG.scavenging.challengePerfectWindowMs / 2;
  const eventNow =
    worldEventClock ||
    (worldEvent
      ? worldEvent.endsAt - GAMEPLAY_CONFIG.worldEvents.activeDurationMs
      : 0);
  const activeWorldEvent =
    worldEvent && eventNow < worldEvent.endsAt
      ? worldEvent
      : null;
  const activeWorldEventKey = activeWorldEvent
    ? `${activeWorldEvent.id}:${activeWorldEvent.endsAt}`
    : null;
  const activeWorldEventProgress =
    activeWorldEvent &&
    game?.worldEventProgress?.eventId === activeWorldEvent.id
      ? game.worldEventProgress
      : null;
  const nextCrewObjective = crewObjectives?.objectives.find(
    (objective) => !objective.completed,
  );
  const nextObjectiveResourceEntry = nextCrewObjective
    ? (
        Object.entries(
          CREW_OBJECTIVE_DEFINITIONS[nextCrewObjective.id].requirements,
        ) as [InventoryItemId, number][]
      ).find(
        ([itemId, required]) =>
          (nextCrewObjective.contributions[itemId] ?? 0) < required,
      )
    : undefined;
  const nextObjectiveResource = nextObjectiveResourceEntry?.[0];
  const worldEventSeconds = activeWorldEvent
    ? Math.max(
        0,
        Math.ceil(
          (activeWorldEvent.endsAt - eventNow) / 1_000,
        ),
      )
    : 0;
  const selectedRarity = selectedItem
    ? INVENTORY_RARITIES[selectedItem.rarity]
    : null;
  const selectedObjectiveTargets =
    selectedStack && crewObjectives
      ? crewObjectives.objectives.flatMap((objective) => {
          if (objective.completed) {
            return [];
          }
          const required = Object.entries(
            CREW_OBJECTIVE_DEFINITIONS[objective.id].requirements,
          ).find(([itemId]) => itemId === selectedStack.itemId)?.[1];
          const contributed =
            objective.contributions[selectedStack.itemId] ?? 0;
          return required !== undefined && contributed < required
            ? [{ objective, remaining: required - contributed }]
            : [];
        })
      : [];
  const selectedEventSupply =
    activeWorldEvent &&
    selectedStack?.itemId === activeWorldEvent.supportItemId &&
    activeWorldEventProgress?.suppliedBy.length === 0;
  const selectedEventAtLocation =
    activeWorldEvent?.locationId === currentLocationId;
  const locationDrops = droppedItems.filter(
    (drop) => drop.locationId === currentLocationId,
  );
  const nearbyCrew = players.filter(
    (player) =>
      player.clientId !== clientId &&
      player.connected &&
      player.locationId === currentLocationId,
  );
  const canFishHere =
    currentLocation.features.some(
      (feature) => feature === "water" || feature === "freshwater",
    );
  const hasFishingRod =
    inventory !== null && countInventoryItem(inventory, "fishing_rod") > 0;
  const cooldownElapsed = Math.max(0, cooldownClock - cooldownsReceivedAt);
  const searchCooldownMs = Math.max(
    0,
    (localActionCooldowns?.searchRemainingMs ?? 0) - cooldownElapsed,
  );
  const fishCooldownMs = Math.max(
    0,
    (localActionCooldowns?.fishRemainingMs ?? 0) - cooldownElapsed,
  );
  const searchCooldownSeconds = Math.ceil(searchCooldownMs / 1000);
  const fishCooldownSeconds = Math.ceil(fishCooldownMs / 1000);
  const activeTravelTransitions = reducedMotion
    ? []
    : travelTransitions.filter(
      (transition) =>
        animationTime - transition.startedAt <
        TRAVEL_ANIMATION_DURATION_MS,
    );
  const locationLabelScale =
    settings.locationLabels === "always"
      ? 1
      : settings.locationLabels === "hidden"
        ? 0
        : clamp(cameraView.zoom / 0.42, 0, 1);
  const locationLabelOpacity =
    settings.locationLabels === "always"
      ? 1
      : settings.locationLabels === "hidden"
        ? 0
        : clamp((cameraView.zoom - 0.08) / 0.18, 0, 1);
  const movingPlayerIds = new Set(
    activeTravelTransitions.map((transition) => transition.clientId),
  );
  const nearbyLocationIds = new Set(
    getNearbyIslandLocations(currentLocationId).map((location) => location.id),
  );
  const visitedLocationIds = new Set(
    game?.progress.visitedLocationIds ?? [],
  );
  const visibleLocationIds = new Set([
    ...nearbyLocationIds,
    ...visitedLocationIds,
  ]);
  const localTravel = activeTravelTransitions.find(
    (transition) => transition.clientId === clientId,
  );
  if (localTravel) {
    visibleLocationIds.add(localTravel.fromLocationId);
  }
  const visibleLocations = ISLAND_LOCATIONS.filter((location) =>
    visibleLocationIds.has(location.id),
  );

  if (game?.phase === "finished" && game.launchResult) {
    const result = game.launchResult;
    const outcomeTitle =
      result.outcome === "safe_escape"
        ? "Safe escape"
        : result.outcome === "costly_escape"
          ? "Costly escape"
          : "Shipwrecked, together";
    return (
      <main
        className={styles.endingPage}
        data-outcome={result.outcome}
      >
        <LaunchCutscene
          key={`${result.seed}:${result.roll}:${result.outcome}`}
          boat={currentBoat}
          outcome={result.outcome}
          players={players}
          reducedMotion={Boolean(reducedMotion)}
          seed={layoutSeed}
        />
        <div className={styles.endingChatControl}>
          <button
            aria-controls="game-chat-panel"
            aria-expanded={chatOpen}
            aria-label={
              unreadChatCount > 0
                ? `Crew chat, ${unreadChatCount} unread messages`
                : "Crew chat"
            }
            className={styles.chatToggle}
            onClick={() => {
              if (chatOpen) {
                markVisibleChatMessagesAsRead();
              }
              setOpenMenu((current) =>
                current === "chat" ? null : "chat",
              );
            }}
            ref={chatTriggerRef}
            type="button"
          >
            <svg
              aria-hidden="true"
              fill="none"
              height="16"
              viewBox="0 0 20 20"
              width="16"
            >
              <path
                d="M3.5 4.5h13v9h-7l-4.5 3v-3h-1.5v-9Z"
                stroke="currentColor"
                strokeLinejoin="round"
                strokeWidth="1.7"
              />
              <path
                d="M6.5 7.5h7m-7 3h4"
                stroke="currentColor"
                strokeLinecap="round"
                strokeWidth="1.5"
              />
            </svg>
            {unreadChatCount > 0 && (
              <span className={styles.chatUnreadBadge}>
                {unreadChatCount > 9 ? "9+" : unreadChatCount}
              </span>
            )}
          </button>
          <AnimatePresence initial={false}>
            {chatOpen && (
              <motion.section
                animate={{ opacity: 1, scale: 1, y: 0 }}
                aria-label="Crew chat"
                className={styles.chatPanel}
                exit={{ opacity: 0, scale: 0.97, y: -8 }}
                id="game-chat-panel"
                initial={
                  reducedMotion
                    ? false
                    : { opacity: 0, scale: 0.97, y: -8 }
                }
                role="region"
                transition={{
                  duration: reducedMotion ? 0 : 0.16,
                  ease: "easeOut",
                }}
              >
                <div className={styles.chatHeading}>
                  <div>
                    <p className={styles.chatKicker}>CREW CHANNEL</p>
                    <h2>Island chat</h2>
                  </div>
                  <button
                    aria-label="Close crew chat"
                    className={styles.chatClose}
                    onClick={() => {
                      markVisibleChatMessagesAsRead();
                      setOpenMenu(null);
                      chatTriggerRef.current?.focus();
                    }}
                    type="button"
                  >
                    ×
                  </button>
                </div>
                <div
                  aria-label="Chat messages"
                  aria-live="polite"
                  aria-relevant="additions text"
                  className={styles.chatMessageList}
                  onScroll={(event) => {
                    chatScrollTopRef.current = event.currentTarget.scrollTop;
                    markVisibleChatMessagesAsRead();
                  }}
                  ref={chatMessageListRef}
                  role="log"
                >
                  {chatMessages.length === 0 ? (
                    <p className={styles.chatEmpty}>
                      No messages yet. Send the first signal to your crew.
                    </p>
                  ) : (
                    chatMessageElements
                  )}
                  <div ref={chatEndRef} />
                </div>
                <form
                  className={styles.chatForm}
                  onSubmit={(event) => {
                    event.preventDefault();
                    const message = chatDraft.trim();
                    if (message.length === 0) {
                      return;
                    }
                    onSendChatMessage(message, replyingTo?.id);
                    setChatDraft("");
                    setReplyingTo(null);
                  }}
                >
                  {chatReplyPreview}
                  <label className={styles.chatInputLabel} htmlFor="crew-chat-input">
                    Message your crew
                  </label>
                  <div className={styles.chatComposer}>
                    <textarea
                      id="crew-chat-input"
                      maxLength={MAX_CHAT_MESSAGE_LENGTH}
                      onChange={(event) =>
                        setChatDraft(event.currentTarget.value)
                      }
                      onKeyDown={(event) => {
                        if (
                          event.key === "Enter" &&
                          !event.shiftKey &&
                          !event.nativeEvent.isComposing
                        ) {
                          event.preventDefault();
                          event.currentTarget.form?.requestSubmit();
                        }
                      }}
                      placeholder="Share a plan..."
                      rows={2}
                      value={chatDraft}
                    />
                    <button
                      aria-label="Send message"
                      className={styles.chatSend}
                      disabled={chatDraft.trim().length === 0}
                      type="submit"
                    >
                      <svg
                        aria-hidden="true"
                        fill="none"
                        height="17"
                        viewBox="0 0 18 18"
                        width="17"
                      >
                        <path
                          d="m3 8.8 11.6-5.1-3.1 11.4-2.2-4.1L3 8.8Z"
                          stroke="currentColor"
                          strokeLinejoin="round"
                          strokeWidth="1.5"
                        />
                        <path
                          d="m9.3 11 5.3-7.3"
                          stroke="currentColor"
                          strokeLinecap="round"
                          strokeWidth="1.5"
                        />
                      </svg>
                    </button>
                  </div>
                  <div className={styles.chatComposerFooter}>
                    <span>Enter sends · Shift+Enter for a new line</span>
                    <span>
                      {chatDraft.length}/{MAX_CHAT_MESSAGE_LENGTH}
                    </span>
                  </div>
                </form>
              </motion.section>
            )}
          </AnimatePresence>
        </div>
        <section aria-labelledby="ending-title" className={styles.endingCard}>
          <span className={styles.endingKicker}>THE CREW&apos;S STORY · {roomCode}</span>
          <h1 id="ending-title">{outcomeTitle}</h1>
          <p className={styles.endingSummary}>{result.summary}</p>
          {actionError && (
            <p className={styles.endingError} role="alert">
              {actionError}
            </p>
          )}

          <div className={styles.endingScoreboard}>
            <div>
              <span>ESCAPE CHANCE</span>
              <strong>{result.escapeChance}%</strong>
            </div>
            <div>
              <span>LAUNCH ROLL</span>
              <strong>{result.roll + 1}%</strong>
            </div>
            <div>
              <span>SEAWORTHINESS</span>
              <strong>{result.seaworthiness}/100</strong>
            </div>
          </div>

          <div className={styles.endingDetails}>
            <section>
              <h2>Expedition log</h2>
              <dl>
                <div>
                  <dt>Shared actions</dt>
                  <dd>{result.progress.actionsTaken}</dd>
                </div>
                <div>
                  <dt>Island places visited</dt>
                  <dd>{result.progress.visitedLocationIds.length}</dd>
                </div>
                <div>
                  <dt>Searches · fishing trips</dt>
                  <dd>
                    {result.progress.searches} · {result.progress.fishingTrips}
                  </dd>
                </div>
                <div>
                  <dt>Supplies found</dt>
                  <dd>{result.progress.itemsFound}</dd>
                </div>
                <div>
                  <dt>Complications weathered</dt>
                  <dd>{result.progress.complications}</dd>
                </div>
              </dl>
            </section>
            <section>
              <h2>The crew</h2>
              <ul className={styles.endingCrew}>
                {result.crew.map((name, index) => (
                  <li key={`${name}-${index}`}>{name}</li>
                ))}
              </ul>
              <h2>Boat parts</h2>
              {result.installedComponents.length > 0 ? (
                <ul className={styles.endingParts}>
                  {result.installedComponents.map((part) => (
                    <li key={part}>{part}</li>
                  ))}
                </ul>
              ) : (
                <p className={styles.endingEmpty}>No parts made it onto the boat.</p>
              )}
            </section>
          </div>

          <p className={styles.endingVisited}>
            {result.progress.visitedLocationIds
              .map((locationId) => getIslandLocation(locationId).name)
              .join(" · ")}
          </p>
          <div className={styles.endingActions}>
            <button
              className={styles.endingRematch}
              disabled={!isHost}
              onClick={onRematch}
              type="button"
            >
              {isHost
                ? players.filter((player) => player.connected).length <
                  MIN_PLAYERS_TO_START
                  ? "Return to lobby"
                  : "Sail a new island"
                : "Waiting for the host"}
            </button>
            <button
              className={styles.endingLeave}
              onClick={() => setConfirmLeave(true)}
              type="button"
            >
              Leave crew
            </button>
          </div>
          {!isHost && (
            <p className={styles.endingHostNote}>
              The host can start a fresh island for everyone.
            </p>
          )}
        </section>
        {confirmLeave && (
          <LeaveRoomConfirmModal
            onCancel={() => {
              setConfirmLeave(false);
              settingsTriggerRef.current?.focus();
            }}
            onConfirm={onLeaveRoom}
            reducedMotion={Boolean(reducedMotion)}
          />
        )}
      </main>
    );
  }

  return (
    <main className={styles.screen}>
      <canvas
        ref={canvasRef}
        aria-label="Painterly island map. Drag to pan, pinch or scroll to zoom, and choose a nearby location to travel."
        className={`${styles.canvas} ${isDragging ? styles.dragging : ""}`}
        onPointerCancel={handlePointerEnd}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onLostPointerCapture={handlePointerEnd}
        onWheel={handleWheel}
        role="img"
      />
      <div className={styles.shade} aria-hidden="true" />
      <nav className={styles.locationLayer} aria-label="Island locations">
        {visibleLocations.map((location) => {
          const locationPlayers = players.filter(
            (player) =>
              (player.locationId ?? DEFAULT_ISLAND_LOCATION_ID) ===
              location.id &&
              !movingPlayerIds.has(player.clientId),
          );
          const isCurrentLocation = currentLocationId === location.id;
          const hasMermaidEncounter = mermaidEncounter?.locationId === location.id;
          const isNearbyLocation = nearbyLocationIds.has(location.id);
          const isOutOfReach = !isCurrentLocation && !isNearbyLocation;
          const needsTravelStamina =
            !isCurrentLocation &&
            isNearbyLocation &&
            survival.stamina < SURVIVAL_CONFIG.travelStaminaCost;
          const crewNames = locationPlayers
            .map((player) => `${player.name}${player.connected ? "" : " (offline)"}`)
            .join(", ");
          return (
            <button
              aria-label={`${location.name}${isCurrentLocation ? ", your current location" : ""}. ${locationPlayers.length} crew members here${crewNames ? `: ${crewNames}` : ""}.${hasMermaidEncounter ? " A mermaid is waiting here." : ""}${isOutOfReach ? " Not nearby; travel through connected locations first." : needsTravelStamina ? ` Not enough stamina to travel; have ${survival.stamina}, need ${SURVIVAL_CONFIG.travelStaminaCost}.` : isCurrentLocation ? "" : " Click to travel."}`}
              aria-pressed={isCurrentLocation}
              className={`${styles.mapLocation} ${isCurrentLocation ? styles.mapLocationCurrent : ""} ${isOutOfReach ? styles.mapLocationOutOfReach : ""} ${needsTravelStamina ? styles.mapLocationLowStamina : ""}`}
              disabled={
                isCurrentLocation ||
                !isNearbyLocation ||
                movingPlayerIds.has(clientId) ||
                playerIsDowned ||
                survival.stamina < SURVIVAL_CONFIG.travelStaminaCost
              }
              key={location.id}
              onClick={() => onTravel(location.id)}
              style={{
                left: `${viewportSize.width / 2 + (location.x * ISLAND_WORLD_SCALE - cameraView.x) * cameraView.zoom}px`,
                top: `${viewportSize.height / 2 + (location.y * ISLAND_WORLD_SCALE - cameraView.y) * cameraView.zoom}px`,
              }}
              title={`${location.name}: ${location.description}${hasMermaidEncounter ? " · A mermaid is waiting here" : ""} · ${isOutOfReach ? "Travel through connected locations to reach it" : needsTravelStamina ? `Need ${SURVIVAL_CONFIG.travelStaminaCost} stamina; you have ${survival.stamina}` : isCurrentLocation ? "Your current location" : `${SURVIVAL_CONFIG.travelStaminaCost} stamina to travel`}`}
              type="button"
            >
              <span className={styles.mapLocationCrew} aria-hidden="true">
                {locationPlayers.map((player, index) => (
                  <span
                    className={`${styles.mapLocationFace} ${player.connected ? "" : styles.mapLocationFaceOffline}`}
                    key={player.clientId}
                    style={{ zIndex: locationPlayers.length - index }}
                    title={`${player.name}: ${player.connected ? "Here" : "Offline"}`}
                  >
                    <AvatarPortrait
                      avatar={player.avatar}
                      skinTone={player.skinTone}
                      size={28}
                    />
                    {!player.connected && (
                      <span className={styles.mapLocationOfflineDot} />
                    )}
                  </span>
                ))}
              </span>
              <span className={styles.mapLocationPin} aria-hidden="true">
                <span />
                {needsTravelStamina && (
                  <span className={styles.locationStaminaIcon}>!</span>
                )}
              </span>
              {hasMermaidEncounter && (
                <span className={styles.mermaidMapMarker} aria-hidden="true">
                  🧜‍♀️
                </span>
              )}
              <span
                className={styles.mapLocationLabel}
                style={{
                  opacity: locationLabelOpacity,
                  transform: `translateX(-50%) scale(${locationLabelScale})`,
                  visibility: locationLabelOpacity > 0 ? "visible" : "hidden",
                }}
              >
                {location.name}
                {isCurrentLocation && (
                  <span className={styles.mapLocationHere}>YOU&apos;RE HERE</span>
                )}
                {needsTravelStamina && (
                  <span className={styles.locationStaminaWarning}>
                    NEED {SURVIVAL_CONFIG.travelStaminaCost} STAMINA
                  </span>
                )}
              </span>
            </button>
          );
        })}
        {activeTravelTransitions.map((animation) => {
          const player = players.find(
            (entry) => entry.clientId === animation.clientId,
          );
          if (!player) {
            return null;
          }

          const from = getIslandLocation(animation.fromLocationId);
          const to = getIslandLocation(animation.toLocationId);
          const elapsed = clamp(
            (animationTime - animation.startedAt) /
            TRAVEL_ANIMATION_DURATION_MS,
            0,
            1,
          );
          const progress = easeOutCubic(elapsed);
          const worldX =
            (from.x + (to.x - from.x) * progress) * ISLAND_WORLD_SCALE;
          const worldY =
            (from.y + (to.y - from.y) * progress) * ISLAND_WORLD_SCALE;
          return (
            <span
              aria-hidden="true"
              className={styles.mapTravelingPlayer}
              key={animation.clientId}
              style={{
                left: `${viewportSize.width / 2 + (worldX - cameraView.x) * cameraView.zoom}px`,
                top: `${viewportSize.height / 2 + (worldY - cameraView.y) * cameraView.zoom - 33}px`,
              }}
            >
              <span
                className={`${styles.mapLocationFace} ${player.connected ? "" : styles.mapLocationFaceOffline}`}
              >
                <AvatarPortrait
                  avatar={player.avatar}
                  skinTone={player.skinTone}
                  size={28}
                />
              </span>
            </span>
          );
        })}
      </nav>

      <header className={styles.hud}>
        <div className={styles.titlePanel}>
          <span>ROOM</span>
          <p className={styles.roomCode}>{roomCode}</p>
          <span>THE ISLAND</span>
          <div className={styles.settingsAnchor}>
            <button
              aria-expanded={settingsOpen}
              aria-label="Game settings"
              className={styles.settingsTrigger}
              onClick={() =>
                setOpenMenu((current) =>
                  current === "settings" ? null : "settings",
                )
              }
              ref={settingsTriggerRef}
              type="button"
            >
              <svg
                aria-hidden="true"
                fill="none"
                height="14"
                viewBox="0 0 16 16"
                width="14"
              >
                <path
                  d="M6.5 1.5h3l.4 1.7c.5.2.9.4 1.3.8l1.7-.5 1.5 2.6-1.3 1.2v1.5l1.3 1.2-1.5 2.6-1.7-.5c-.4.4-.8.6-1.3.8l-.4 1.7h-3l-.4-1.7c-.5-.2-.9-.4-1.3-.8l-1.7.5-1.5-2.6 1.3-1.2V7.3L1.6 6.1l1.5-2.6 1.7.5c.4-.4.8-.6 1.3-.8l.4-1.7Z"
                  stroke="currentColor"
                  strokeLinejoin="round"
                />
                <circle cx="8" cy="8" r="2.1" stroke="currentColor" />
              </svg>
              SETTINGS
            </button>
            <AnimatePresence initial={false}>
              {settingsOpen && (
                <motion.section
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  aria-label="Game settings"
                  className={styles.settingsPanel}
                  exit={{ opacity: 0, scale: 0.96, y: -6 }}
                  initial={
                    reducedMotion
                      ? false
                      : { opacity: 0, scale: 0.96, y: -6 }
                  }
                  role="region"
                  transition={{
                    duration: reducedMotion ? 0 : 0.16,
                    ease: "easeOut",
                  }}
                >
                  <div className={styles.settingsHeading}>
                    <div>
                      <p className={styles.settingsKicker}>THE ISLAND</p>
                      <h2>Game settings</h2>
                    </div>
                    <button
                      aria-label="Close game settings"
                      className={styles.settingsClose}
                      onClick={closeSettings}
                      type="button"
                    >
                      ×
                    </button>
                  </div>

                  {process.env.NODE_ENV === "development" && (
                    <button
                      aria-expanded={developerMenuOpen}
                      aria-haspopup="dialog"
                      className={styles.howToPlayButton}
                      onClick={() => setDeveloperMenuOpen(true)}
                      ref={developerMenuTriggerRef}
                      type="button"
                    >
                      Developer menu
                    </button>
                  )}

                  <button
                    aria-expanded={howToPlayOpen}
                    aria-haspopup="dialog"
                    className={styles.howToPlayButton}
                    onClick={() => setHowToPlayOpen(true)}
                    ref={howToPlayTriggerRef}
                    type="button"
                  >
                    How to play
                  </button>

                  <fieldset className={styles.settingsGroup}>
                    <legend>Place names</legend>
                    <div
                      aria-label="Place name visibility"
                      className={styles.settingsChoices}
                      role="group"
                    >
                      {(
                        [
                          ["auto", "Auto"],
                          ["always", "Always"],
                          ["hidden", "Hidden"],
                        ] as const
                      ).map(([value, label]) => (
                        <button
                          aria-pressed={settings.locationLabels === value}
                          className={
                            settings.locationLabels === value
                              ? styles.settingsChoiceSelected
                              : styles.settingsChoice
                          }
                          key={value}
                          onClick={() =>
                            updateSettings({ locationLabels: value })
                          }
                          type="button"
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <p className={styles.settingsHelp}>
                      Auto shrinks and hides names as the map zooms out.
                    </p>
                  </fieldset>

                  <fieldset className={styles.settingsGroup}>
                    <legend>Movement</legend>
                    <div
                      aria-label="Movement animation"
                      className={styles.settingsChoices}
                      role="group"
                    >
                      {(
                        [
                          ["system", "System"],
                          ["reduced", "Reduced"],
                          ["full", "Full"],
                        ] as const
                      ).map(([value, label]) => (
                        <button
                          aria-pressed={settings.motion === value}
                          className={
                            settings.motion === value
                              ? styles.settingsChoiceSelected
                              : styles.settingsChoice
                          }
                          key={value}
                          onClick={() => updateSettings({ motion: value })}
                          type="button"
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <p className={styles.settingsHelp}>
                      System follows your device&apos;s motion preference.
                    </p>
                  </fieldset>

                  <label className={styles.settingsZoom}>
                    <span>
                      <span>Scroll zoom speed</span>
                      <output>{settings.zoomSensitivity.toFixed(2)}×</output>
                    </span>
                    <input
                      aria-label="Scroll zoom speed"
                      max="2"
                      min="0.5"
                      onChange={(event) =>
                        updateSettings({
                          zoomSensitivity: Number(event.currentTarget.value),
                        })
                      }
                      step="0.25"
                      type="range"
                      value={settings.zoomSensitivity}
                    />
                    <span className={styles.settingsHelp}>
                      Adjust how quickly the map zooms with the wheel or trackpad.
                    </span>
                  </label>

                  <fieldset className={styles.settingsGroup}>
                    <legend>Map zoom controls</legend>
                    <div className={styles.settingsChoices} role="group">
                      <button
                        aria-label="Show map zoom controls"
                        aria-pressed={settings.showMapZoomControls}
                        className={
                          settings.showMapZoomControls
                            ? styles.settingsChoiceSelected
                            : styles.settingsChoice
                        }
                        onClick={() =>
                          updateSettings({
                            showMapZoomControls: !settings.showMapZoomControls,
                          })
                        }
                        type="button"
                      >
                        Zoom controls {settings.showMapZoomControls ? "On" : "Off"}
                      </button>
                    </div>
                    <p className={styles.settingsHelp}>
                      Pinch, scroll, and drag still work when the buttons are hidden.
                    </p>
                  </fieldset>

                  <fieldset className={styles.settingsGroup}>
                    <legend>Audio</legend>
                    <div className={styles.settingsChoices} role="group">
                      <button
                        aria-pressed={settings.music}
                        className={
                          settings.music
                            ? styles.settingsChoiceSelected
                            : styles.settingsChoice
                        }
                        onClick={() =>
                          updateSettings({ music: !settings.music })
                        }
                        type="button"
                      >
                        Music {settings.music ? "On" : "Off"}
                      </button>
                      <button
                        aria-pressed={settings.soundEffects}
                        className={
                          settings.soundEffects
                            ? styles.settingsChoiceSelected
                            : styles.settingsChoice
                        }
                        onClick={() =>
                          updateSettings({
                            soundEffects: !settings.soundEffects,
                          })
                        }
                        type="button"
                      >
                        Effects {settings.soundEffects ? "On" : "Off"}
                      </button>
                    </div>
                    <label className={styles.settingsVolume}>
                      <span>
                        <span>Music volume</span>
                        <output>{Math.round(settings.musicVolume * 100)}%</output>
                      </span>
                      <input
                        aria-label="Music volume"
                        max="1"
                        min="0"
                        onChange={(event) =>
                          updateSettings({
                            musicVolume: Number(event.currentTarget.value),
                          })
                        }
                        step="0.05"
                        type="range"
                        value={settings.musicVolume}
                      />
                    </label>
                    <label className={styles.settingsVolume}>
                      <span>
                        <span>Sound effects volume</span>
                        <output>{Math.round(settings.effectsVolume * 100)}%</output>
                      </span>
                      <input
                        aria-label="Sound effects volume"
                        max="1"
                        min="0"
                        onChange={(event) =>
                          updateSettings({
                            effectsVolume: Number(event.currentTarget.value),
                          })
                        }
                        step="0.05"
                        type="range"
                        value={settings.effectsVolume}
                      />
                    </label>
                  </fieldset>

                  {audioError && (
                    <p className={styles.settingsStorageError} role="status">
                      {audioError}
                    </p>
                  )}

                  {settingsStorageError && (
                    <p className={styles.settingsStorageError} role="status">
                      {settingsStorageError}
                    </p>
                  )}

                  <div className={styles.settingsLeave}>
                    <button
                      className={styles.settingsLeaveButton}
                      onClick={() => {
                        setOpenMenu(null);
                        setConfirmLeave(true);
                      }}
                      type="button"
                    >
                      Leave room <span aria-hidden="true">→</span>
                    </button>
                  </div>
                </motion.section>
              )}
            </AnimatePresence>
            <button
              aria-controls="game-chat-panel"
              aria-expanded={chatOpen}
              aria-label={
                unreadChatCount > 0
                  ? `Crew chat, ${unreadChatCount} unread messages`
                  : "Crew chat"
              }
              className={styles.chatToggle}
              onClick={() => {
                if (chatOpen) {
                  markVisibleChatMessagesAsRead();
                }
                setOpenMenu((current) =>
                  current === "chat" ? null : "chat",
                );
              }}
              ref={chatTriggerRef}
              type="button"
            >
              <svg
                aria-hidden="true"
                fill="none"
                height="16"
                viewBox="0 0 20 20"
                width="16"
              >
                <path
                  d="M3.5 4.5h13v9h-7l-4.5 3v-3h-1.5v-9Z"
                  stroke="currentColor"
                  strokeLinejoin="round"
                  strokeWidth="1.7"
                />
                <path
                  d="M6.5 7.5h7m-7 3h4"
                  stroke="currentColor"
                  strokeLinecap="round"
                  strokeWidth="1.5"
                />
              </svg>
              {unreadChatCount > 0 && (
                <span className={styles.chatUnreadBadge}>
                  {unreadChatCount > 9 ? "9+" : unreadChatCount}
                </span>
              )}
            </button>
          </div>
        </div>
        <div className={styles.survivalPanel}>
          <div
            aria-label={`${survival.health} of ${SURVIVAL_CONFIG.maxHealth} hearts`}
            className={styles.survivalHearts}
            role="img"
          >
            {Array.from({ length: SURVIVAL_CONFIG.maxHealth }, (_, index) => (
              <svg
                aria-hidden="true"
                className={
                  index < survival.health
                    ? styles.survivalHeartActive
                    : styles.survivalHeart
                }
                key={index}
                viewBox="0 0 24 24"
              >
                <path d="M12 21s-8.5-5.3-8.5-12A4.5 4.5 0 0 1 12 6.2 4.5 4.5 0 0 1 20.5 9c0 6.7-8.5 12-8.5 12Z" />
              </svg>
            ))}
          </div>
          <div className={styles.survivalStamina}>
            <div className={styles.survivalStaminaHeading}>
              <span>STAMINA</span>
              <span>{survival.stamina}</span>
            </div>
            <div
              aria-label="Stamina"
              aria-valuemax={SURVIVAL_CONFIG.maxStamina}
              aria-valuemin={0}
              aria-valuenow={survival.stamina}
              className={styles.survivalStaminaTrack}
              role="meter"
            >
              <span
                className={styles.survivalStaminaFill}
                style={{
                  width: `${(survival.stamina / SURVIVAL_CONFIG.maxStamina) * 100}%`,
                }}
              />
            </div>
          </div>
          {playerIsDowned ? (
            <span className={styles.survivalDowned}>DOWNED</span>
          ) : survival.stamina < EXHAUSTION_STAMINA_THRESHOLD ? (
            <span className={styles.survivalDowned}>EXHAUSTED</span>
          ) : null}
        </div>
        <div className={styles.crewPanel}>
          <button
            aria-controls={crewExpanded ? "crew-roster" : undefined}
            aria-expanded={crewExpanded}
            aria-label={`${crewExpanded ? "Hide" : "Show"} crew members (${players.length}, ${players.filter((player) => player.connected).length} online)`}
            className={styles.crewStackButton}
            onClick={() =>
              setOpenMenu((current) =>
                current === "crew" ? null : "crew",
              )
            }
            ref={crewTriggerRef}
            type="button"
          >
            <span className={styles.crewFaces} aria-hidden="true">
              {players.map((player) => (
                <span
                  className={`${styles.crewFace} ${player.connected ? "" : styles.crewFaceOffline}`}
                  key={player.clientId}
                  title={`${player.name}: ${player.connected ? "Online" : "Offline"}`}
                >
                  <span className={styles.crewPortrait}>
                    <AvatarPortrait
                      avatar={player.avatar}
                      skinTone={player.skinTone}
                      size={32}
                    />
                  </span>
                  {!player.connected && (
                    <span className={styles.offlineDot} aria-hidden="true" />
                  )}
                </span>
              ))}
            </span>
          </button>
          <AnimatePresence initial={false}>
            {crewExpanded && (
              <motion.div
                animate={{ opacity: 1, scale: 1, y: 0 }}
                aria-label="Crew members"
                className={styles.crewRoster}
                exit={{ opacity: 0, scale: 0.96, y: -6 }}
                id="crew-roster"
                initial={
                  reducedMotion
                    ? false
                    : { opacity: 0, scale: 0.96, y: -6 }
                }
                role="region"
                transition={{
                  duration: reducedMotion ? 0 : 0.16,
                  ease: "easeOut",
                }}
              >
                <div className={styles.crewRosterHeading}>
                  <span>YOUR CREW</span>
                  <span>
                    {players.filter((player) => player.connected).length}/
                    {players.length} ONLINE
                  </span>
                </div>
                <ul className={styles.crewRosterList}>
                  {players.map((player) => {
                    const vote = voteKicks.find(
                      (entry) => entry.targetClientId === player.clientId,
                    );
                    const isCurrentPlayer = player.clientId === clientId;
                    const canTargetPlayer =
                      player.connected && !isCurrentPlayer;
                    const alreadyVoted = Boolean(
                      vote?.voterClientIds.includes(clientId),
                    );
                    return (
                      <li
                        className={`${styles.crewPlayer} ${player.connected ? "" : styles.crewPlayerOffline}`}
                        key={player.clientId}
                      >
                        <AvatarPortrait
                          avatar={player.avatar}
                          skinTone={player.skinTone}
                          size={38}
                        />
                        <span className={styles.crewPlayerIdentity}>
                          <span className={styles.crewPlayerTitle}>
                            <span className={styles.crewPlayerName}>
                              {player.name}
                            </span>
                            <span className={styles.crewPlayerBadges}>
                              {isCurrentPlayer && (
                                <span
                                  className={styles.crewPlayerBadge}
                                  data-player="current"
                                >
                                  YOU
                                </span>
                              )}
                              {player.clientId === hostClientId && (
                                <span
                                  className={styles.crewPlayerBadge}
                                  data-player="host"
                                >
                                  HOST
                                </span>
                              )}
                            </span>
                          </span>
                          {!player.connected && (
                            <span className={styles.offlineLabel}>Offline</span>
                          )}
                          <span className={styles.crewPlayerLocation}>
                            {getIslandLocation(
                              player.locationId ?? DEFAULT_ISLAND_LOCATION_ID,
                            ).name}
                          </span>
                        </span>
                        {canTargetPlayer && (
                          <div className={styles.crewModeration}>
                            {player.clientId !== hostClientId && (
                              <button
                                aria-label={
                                  alreadyVoted
                                    ? `Vote recorded against ${player.name}`
                                    : `Vote to kick ${player.name}`
                                }
                                className={styles.crewVoteButton}
                                disabled={alreadyVoted}
                                onClick={() =>
                                  onModeratePlayer({
                                    type: "vote_kick",
                                    targetClientId: player.clientId,
                                  })
                                }
                                type="button"
                              >
                                {vote
                                  ? `${alreadyVoted ? "VOTED" : "VOTE KICK"} ${vote.voterClientIds.length}/${vote.requiredVotes}`
                                  : "VOTE KICK"}
                              </button>
                            )}
                            {isHost && (
                              <>
                                <button
                                  aria-label={`Kick ${player.name}`}
                                  className={styles.crewKickButton}
                                  onClick={() =>
                                    onModeratePlayer({
                                      type: "host_kick",
                                      targetClientId: player.clientId,
                                    })
                                  }
                                  type="button"
                                >
                                  KICK
                                </button>
                                <button
                                  aria-label={`Ban ${player.name}`}
                                  className={styles.crewBanButton}
                                  onClick={() => {
                                    if (
                                      window.confirm(
                                        `Ban ${player.name} from this room until it expires?`,
                                      )
                                    ) {
                                      onModeratePlayer({
                                        type: "host_ban",
                                        targetClientId: player.clientId,
                                      });
                                    }
                                  }}
                                  type="button"
                                >
                                  BAN
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
                <button
                  aria-label="Collapse crew list"
                  className={styles.crewCollapseButton}
                  onClick={() => {
                    setOpenMenu(null);
                    crewTriggerRef.current?.focus();
                  }}
                  title="Collapse crew list"
                  type="button"
                >
                  <svg
                    aria-hidden="true"
                    fill="none"
                    height="16"
                    viewBox="0 0 16 16"
                    width="16"
                  >
                    <path
                      d="m3.5 9.5 4.5-4 4.5 4"
                      stroke="currentColor"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="1.8"
                    />
                  </svg>
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        <AnimatePresence initial={false}>
          {chatOpen && (
            <motion.section
              animate={{ opacity: 1, scale: 1, y: 0 }}
              aria-label="Crew chat"
              className={styles.chatPanel}
              exit={{ opacity: 0, scale: 0.97, y: -8 }}
              id="game-chat-panel"
              initial={
                reducedMotion
                  ? false
                  : { opacity: 0, scale: 0.97, y: -8 }
              }
              role="region"
              transition={{
                duration: reducedMotion ? 0 : 0.16,
                ease: "easeOut",
              }}
            >
              <div className={styles.chatHeading}>
                <div>
                  <p className={styles.chatKicker}>CREW CHANNEL</p>
                  <h2>Island chat</h2>
                </div>
                <button
                  aria-label="Close crew chat"
                  className={styles.chatClose}
                  onClick={() => {
                    markVisibleChatMessagesAsRead();
                    setOpenMenu(null);
                    chatTriggerRef.current?.focus();
                  }}
                  type="button"
                >
                  ×
                </button>
              </div>
              <div
                aria-label="Quick crew signals"
                className={styles.chatQuickPings}
              >
                <button
                  onClick={() =>
                    onSendChatMessage(`Meet me at ${currentLocation.name}.`)
                  }
                  type="button"
                >
                  Meet at {currentLocation.name}
                </button>
                <button
                  onClick={() =>
                    onSendChatMessage(
                      nextCrewObjective
                        ? `I'm scouting ${getIslandLocation(CREW_OBJECTIVE_DEFINITIONS[nextCrewObjective.id].locationId).name} for ${CREW_OBJECTIVE_DEFINITIONS[nextCrewObjective.id].title}.`
                        : "I'm helping finish the boat.",
                    )
                  }
                  type="button"
                >
                  {nextCrewObjective
                    ? `Scout ${getIslandLocation(CREW_OBJECTIVE_DEFINITIONS[nextCrewObjective.id].locationId).name}`
                    : "Build the boat"}
                </button>
                <button
                  onClick={() =>
                    onSendChatMessage(
                      nextCrewObjective && nextObjectiveResource
                        ? `I need ${INVENTORY_ITEMS[nextObjectiveResource].name} for ${CREW_OBJECTIVE_DEFINITIONS[nextCrewObjective.id].title}.`
                        : "Let's coordinate the next boat upgrade.",
                    )
                  }
                  type="button"
                >
                  {nextCrewObjective && nextObjectiveResource
                    ? `Need ${INVENTORY_ITEMS[nextObjectiveResource].name}`
                    : "Plan next upgrade"}
                </button>
                {activeWorldEvent && !activeWorldEventProgress?.completed && (
                    <button
                      onClick={() =>
                        onSendChatMessage(
                          `${activeWorldEvent.title} at ${getIslandLocation(activeWorldEvent.locationId).name}: scout the site and bring ${INVENTORY_ITEMS[activeWorldEvent.supportItemId].name}.`,
                        )
                      }
                      type="button"
                    >
                      Signal event task
                    </button>
                )}
              </div>
              <div
                aria-label="Chat messages"
                aria-live="polite"
                aria-relevant="additions text"
                className={styles.chatMessageList}
                onScroll={(event) => {
                  chatScrollTopRef.current = event.currentTarget.scrollTop;
                  markVisibleChatMessagesAsRead();
                }}
                ref={chatMessageListRef}
                role="log"
              >
                {chatMessages.length === 0 ? (
                  <p className={styles.chatEmpty}>
                    No messages yet. Send the first signal to your crew.
                  </p>
                ) : (
                  chatMessageElements
                )}
                <div ref={chatEndRef} />
              </div>
              <form
                className={styles.chatForm}
                onSubmit={(event) => {
                  event.preventDefault();
                  const message = chatDraft.trim();
                  if (message.length === 0) {
                    return;
                  }
                  onSendChatMessage(message, replyingTo?.id);
                  setChatDraft("");
                  setReplyingTo(null);
                }}
              >
                {chatReplyPreview}
                <label className={styles.chatInputLabel} htmlFor="crew-chat-input">
                  Message your crew
                </label>
                <div className={styles.chatComposer}>
                  <textarea
                    id="crew-chat-input"
                    maxLength={MAX_CHAT_MESSAGE_LENGTH}
                    onChange={(event) => setChatDraft(event.currentTarget.value)}
                    onKeyDown={(event) => {
                      if (
                        event.key === "Enter" &&
                        !event.shiftKey &&
                        !event.nativeEvent.isComposing
                      ) {
                        event.preventDefault();
                        event.currentTarget.form?.requestSubmit();
                      }
                    }}
                    placeholder="Share a plan..."
                    rows={2}
                    value={chatDraft}
                  />
                  <button
                    aria-label="Send message"
                    className={styles.chatSend}
                    disabled={chatDraft.trim().length === 0}
                    type="submit"
                  >
                    <svg
                      aria-hidden="true"
                      fill="none"
                      height="17"
                      viewBox="0 0 18 18"
                      width="17"
                    >
                      <path
                        d="m3 8.8 11.6-5.1-3.1 11.4-2.2-4.1L3 8.8Z"
                        stroke="currentColor"
                        strokeLinejoin="round"
                        strokeWidth="1.5"
                      />
                      <path
                        d="m9.3 11 5.3-7.3"
                        stroke="currentColor"
                        strokeLinecap="round"
                        strokeWidth="1.5"
                      />
                    </svg>
                  </button>
                </div>
                <div className={styles.chatComposerFooter}>
                  <span>Enter sends · Shift+Enter for a new line</span>
                  <span>
                    {chatDraft.length}/{MAX_CHAT_MESSAGE_LENGTH}
                  </span>
                </div>
              </form>
            </motion.section>
          )}
        </AnimatePresence>
      </header>

      {activeWorldEvent &&
        (worldEventCollapsedKey === activeWorldEventKey ? (
          <button
            aria-expanded={false}
            aria-label={`Open island event: ${activeWorldEvent.title}`}
            className={styles.worldEventCollapsed}
            onClick={() => setWorldEventCollapsedKey(null)}
            type="button"
          >
            <span aria-hidden="true">✦</span>
          </button>
        ) : (
          <aside
            aria-label={`Island event: ${activeWorldEvent.title}`}
            aria-live="polite"
            className={styles.worldEventBanner}
          >
            <button
              aria-expanded={true}
              aria-label="Collapse island event"
              className={styles.worldEventCollapse}
              onClick={() => setWorldEventCollapsedKey(activeWorldEventKey)}
              type="button"
            >
              −
            </button>
            <div className={styles.worldEventTopline}>
              <span>ISLAND EVENT</span>
              <time>
                {Math.floor(worldEventSeconds / 60)}:
                {String(worldEventSeconds % 60).padStart(2, "0")}
              </time>
            </div>
            <strong>{activeWorldEvent.title}</strong>
            <span>
              {getIslandLocation(activeWorldEvent.locationId).name} · bonus{" "}
              {INVENTORY_ITEMS[activeWorldEvent.bonusItemId].name}
            </span>
            <p>{activeWorldEvent.description}</p>
            <p className={styles.worldEventTask}>
              Scout {activeWorldEventProgress?.scoutedBy.length ? "✓" : "○"} ·
              Supply {activeWorldEventProgress?.suppliedBy.length ? "✓" : "○"}{" "}
              {INVENTORY_ITEMS[activeWorldEvent.supportItemId].name} ·{" "}
              {activeWorldEventProgress?.completed
                ? `crew bonus +${GAMEPLAY_CONFIG.worldEvents.taskEscapeBonus}%`
                : activeWorldEvent.taskDescription}
            </p>
          </aside>
        ))}

      {mermaidEncounter &&
        (mermaidCollapsed ? (
          <button
            aria-expanded={false}
            aria-label="Open mermaid bargain"
            className={styles.mermaidCollapsed}
            onClick={() => setMermaidCollapsed(false)}
            type="button"
          >
            <span aria-hidden="true">✧</span>
          </button>
        ) : (
          <aside
            aria-label="Shared mermaid bargain"
            aria-live="polite"
            className={styles.mermaidBanner}
          >
            <button
              aria-expanded={true}
              aria-label="Collapse mermaid bargain"
              className={styles.mermaidCollapse}
              onClick={() => setMermaidCollapsed(true)}
              type="button"
            >
              −
            </button>
            <span className={styles.mermaidKicker}>
              <span aria-hidden="true">✧</span> SHARED CREW ENCOUNTER
            </span>
            <strong>A mermaid in the shallows</strong>
            <p>
              She asks the entire crew to bring the offerings below. You may
              bring them back to her one at a time.
            </p>
            <div className={styles.mermaidRequirements}>
              {Object.entries(mermaidEncounter.requirements).map(
                ([itemId, requiredQuantity]) => {
                  if (!isInventoryItemId(itemId)) {
                    return null;
                  }
                  const contributed =
                    mermaidEncounter.contributions[itemId] ?? 0;
                  const remaining = requiredQuantity - contributed;
                  const available = inventory
                    ? countInventoryItem(inventory, itemId)
                    : 0;
                  const quantityToContribute = Math.min(remaining, available);
                  const itemName = INVENTORY_ITEMS[itemId].name;
                  return (
                    <div
                      className={styles.mermaidRequirement}
                      data-complete={remaining === 0}
                      key={itemId}
                    >
                      <span className={styles.mermaidRequirementName}>
                        {itemName}
                      </span>
                      <span className={styles.mermaidRequirementProgress}>
                        {contributed}/{requiredQuantity}
                      </span>
                      <button
                        disabled={
                          !isAtMermaidLocation || quantityToContribute === 0
                        }
                        onClick={() =>
                          onContributeMermaid(itemId, quantityToContribute)
                        }
                        type="button"
                      >
                        {remaining === 0
                          ? "Complete"
                          : quantityToContribute > 0
                            ? `Contribute ${quantityToContribute}`
                            : `Need ${remaining}`}
                      </button>
                    </div>
                  );
                },
              )}
            </div>
            <p className={styles.mermaidOfferHint}>
              {isAtMermaidLocation
                ? "Choose any requested material you have to contribute."
                : `Return to ${getIslandLocation(mermaidEncounter.locationId).name} to contribute.`}
              {` Protection will add +${mermaidEncounter.escapeBonus} percentage points to escape chance.`}
            </p>
          </aside>
        ))}

      <div className={styles.inventoryDock}>
        <div className={styles.dockButtons}>
          <button
            aria-expanded={locationActionsOpen}
            aria-label={`${locationActionsOpen ? "Close" : "Open"} actions at ${currentLocation.name}`}
            className={styles.locationActionToggle}
            onClick={() =>
              setOpenMenu((current) =>
                current === "location-actions" ? null : "location-actions",
              )
            }
            type="button"
          >
            <span aria-hidden="true">✦</span>
            <span className={styles.dockButtonLabel}>ACTIONS</span>
            {locationDrops.length > 0 && (
              <span className={styles.actionDropCount}>
                {locationDrops.length}
              </span>
            )}
          </button>
          <button
            aria-expanded={boatOpen}
            aria-label={`${boatOpen ? "Close" : "Open"} shared boat builder`}
            className={`${styles.locationActionToggle} ${styles.boatToggle}`}
            onClick={() =>
              setOpenMenu((current) =>
                current === "boat" ? null : "boat",
              )
            }
            type="button"
          >
            <span aria-hidden="true">⚓</span>
            <span className={styles.dockButtonLabel}>BOAT</span>
            <span className={styles.boatProgressCount}>
              {boatAssessment.completedCategories}/4
            </span>
          </button>
        </div>
        <div
          aria-label="Quick actions"
          className={styles.quickActionBar}
          role="group"
        >
          <button
            aria-label={`Search this area, costs ${SURVIVAL_CONFIG.searchStaminaCost} stamina${searchCooldownSeconds > 0 ? `, ready in ${searchCooldownSeconds} seconds` : ""}`}
            className={styles.quickAction}
            disabled={
              !inventory ||
              playerIsDowned ||
              survival.stamina < SURVIVAL_CONFIG.searchStaminaCost ||
              searchCooldownMs > 0
            }
            onClick={onSearchLocation}
            type="button"
          >
            <span>SEARCH</span>
            <small>
              {playerIsDowned
                ? "DOWNED"
                : survival.stamina < SURVIVAL_CONFIG.searchStaminaCost
                  ? `NEED ${SURVIVAL_CONFIG.searchStaminaCost} STAMINA`
                  : searchCooldownSeconds > 0
                ? `READY IN ${searchCooldownSeconds}S`
                : "SCAVENGE"}
            </small>
          </button>
          {canFishHere && (
            <button
              aria-label={
                !hasFishingRod
                  ? "Fishing is available here, craft a fishing rod first"
                  : `Fish here${fishCooldownSeconds > 0 ? `, ready in ${fishCooldownSeconds} seconds` : ""}`
              }
              className={styles.quickAction}
              disabled={
                !inventory ||
                playerIsDowned ||
                !hasFishingRod ||
                fishCooldownMs > 0
              }
              onClick={onFishLocation}
              type="button"
            >
              <span>FISH</span>
              <small>
                {playerIsDowned
                  ? "DOWNED"
                  : !hasFishingRod
                  ? "NEED A ROD"
                  : fishCooldownSeconds > 0
                    ? `READY IN ${fishCooldownSeconds}S`
                    : "CAST A LINE"}
              </small>
            </button>
          )}
        </div>
        <button
          aria-expanded={inventoryOpen}
          aria-label={`${inventoryOpen ? "Close" : "Open"} personal pack`}
          className={styles.inventoryToggle}
          onClick={() => {
            setInventoryTab("pack");
            setOpenMenu((current) =>
              current === "inventory" ? null : "inventory",
            );
          }}
          type="button"
        >
          <span className={styles.packIcon} aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none">
              <path d="M7 8V6a5 5 0 0 1 10 0v2" />
              <path d="M5 8h14l1.5 12h-17L5 8Z" />
              <path d="M9 12h6m-3-3v6" />
            </svg>
          </span>
          <span className={styles.packLabel}>PACK</span>
          <span className={styles.packCount}>
            {inventory
              ? `${inventory.slots.filter(Boolean).length}/${INVENTORY_SLOT_COUNT}`
              : "--"}
          </span>
        </button>
        <AnimatePresence initial={false}>
          {locationActionsOpen && (
            <motion.section
              animate={{ opacity: 1, scale: 1, y: 0 }}
              aria-label={`Actions at ${currentLocation.name}`}
              className={styles.locationActionsPanel}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              initial={
                reducedMotion
                  ? false
                  : { opacity: 0, scale: 0.96, y: 8 }
              }
              transition={{
                duration: reducedMotion ? 0 : 0.17,
                ease: "easeOut",
              }}
            >
              <div className={styles.locationActionsHeading}>
                <div>
                  <span className={styles.inventoryEyebrow}>YOU&apos;RE HERE</span>
                  <h2>{currentLocation.name}</h2>
                </div>
                <button
                  aria-label="Close location actions"
                  className={styles.settingsClose}
                  onClick={() => setOpenMenu(null)}
                  type="button"
                >
                  ×
                </button>
              </div>
              <p className={styles.locationDescription}>
                {currentLocation.description}
              </p>
              <div className={styles.locationActionButtons}>
                <button
                  className={styles.searchAction}
                  disabled={
                    !inventory ||
                    playerIsDowned ||
                    survival.stamina < SURVIVAL_CONFIG.searchStaminaCost ||
                    searchCooldownMs > 0
                  }
                  onClick={onSearchLocation}
                  type="button"
                >
                  <span>Search this area</span>
                  <small>
                    {playerIsDowned
                      ? "Downed"
                      : survival.stamina < SURVIVAL_CONFIG.searchStaminaCost
                        ? `Need ${SURVIVAL_CONFIG.searchStaminaCost} stamina`
                        : searchCooldownSeconds > 0
                      ? `Ready in ${searchCooldownSeconds}s`
                      : "Scavenge for supplies"}
                  </small>
                </button>
                {canFishHere && (
                  hasFishingRod ? (
                    <button
                      className={styles.searchAction}
                      disabled={!inventory || playerIsDowned || fishCooldownMs > 0}
                      onClick={onFishLocation}
                      type="button"
                    >
                      <span>Fish with your rod</span>
                      <small>
                        {fishCooldownSeconds > 0
                          ? `Ready in ${fishCooldownSeconds}s`
                          : "Cast into the nearby water"}
                      </small>
                    </button>
                  ) : (
                    <button
                      className={styles.lockedAction}
                      onClick={() => {
                        setInventoryTab("recipes");
                        setOpenMenu("inventory");
                      }}
                      type="button"
                    >
                      <span>Fishing available here</span>
                      <small>Craft a fishing rod from the pack</small>
                    </button>
                  )
                )}
              </div>
              <div className={styles.locationDropsHeading}>
                <h3>Loose items here</h3>
                <span>{locationDrops.length}</span>
              </div>
              {locationDrops.length > 0 ? (
                <ul className={styles.locationDropList}>
                  {locationDrops.map((drop) => (
                    <li className={styles.locationDrop} key={drop.dropId}>
                      <span className={styles.locationDropIcon}>
                        <InventoryIcon itemId={drop.itemId} />
                      </span>
                      <span className={styles.locationDropInfo}>
                        <strong>
                          {INVENTORY_ITEMS[drop.itemId].name} ×{drop.quantity}
                        </strong>
                        <small>Left by {drop.droppedBy}</small>
                      </span>
                      <button
                        aria-label={`Pick up ${drop.quantity} ${INVENTORY_ITEMS[drop.itemId].name}`}
                        className={styles.pickUpAction}
                        disabled={!inventory || playerIsDowned}
                        onClick={() => onPickUpLocationItem(drop.dropId)}
                        type="button"
                      >
                        Take
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={styles.noLocationDrops}>
                  No loose supplies at this location.
                </p>
              )}
              <button
                className={styles.openCraftingAction}
                onClick={() => {
                  setInventoryTab("recipes");
                  setOpenMenu("inventory");
                }}
                type="button"
              >
                Open crafting recipes <span aria-hidden="true">→</span>
              </button>
            </motion.section>
          )}
        </AnimatePresence>
        <AnimatePresence initial={false}>
          {inventoryOpen && (
            <motion.section
              animate={{ opacity: 1, scale: 1, y: 0 }}
              aria-label="Personal inventory"
              className={styles.inventoryPanel}
              data-tab={inventoryTab}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              initial={
                reducedMotion
                  ? false
                  : { opacity: 0, scale: 0.96, y: 8 }
              }
              transition={{
                duration: reducedMotion ? 0 : 0.17,
                ease: "easeOut",
              }}
            >
              <div className={styles.inventoryHeading}>
                <div>
                  <span className={styles.inventoryEyebrow}>YOUR PACK</span>
                  <h2>Inventory</h2>
                </div>
                <span className={styles.inventoryCapacity}>
                  {inventory
                    ? `${inventory.slots.filter(Boolean).length} / ${INVENTORY_SLOT_COUNT}`
                    : `-- / ${INVENTORY_SLOT_COUNT}`}
                </span>
              </div>
              <div
                aria-label="Inventory views"
                className={styles.inventoryTabs}
                role="group"
              >
                <button
                  aria-pressed={inventoryTab === "pack"}
                  className={
                    inventoryTab === "pack"
                      ? styles.inventoryTabSelected
                      : styles.inventoryTab
                  }
                  onClick={() => setInventoryTab("pack")}
                  type="button"
                >
                  PACK
                </button>
                <button
                  aria-pressed={inventoryTab === "recipes"}
                  className={
                    inventoryTab === "recipes"
                      ? styles.inventoryTabSelected
                      : styles.inventoryTab
                  }
                  onClick={() => setInventoryTab("recipes")}
                  type="button"
                >
                  CRAFTING
                </button>
              </div>
              <div className={styles.inventoryBody}>
                {inventoryTab === "pack" && (
                  <div className={styles.inventorySlotsPane}>
                    <div
                      className={styles.inventoryGrid}
                      role="group"
                      aria-label="Inventory slots"
                    >
                      {Array.from(
                        { length: INVENTORY_SLOT_COUNT },
                        (_, slotIndex) => {
                          const slot = inventory?.slots[slotIndex] ?? null;
                          const item = slot
                            ? INVENTORY_ITEMS[slot.itemId]
                            : null;
                          const isMoveSource = moveSourceSlot === slotIndex;
                          return (
                            <button
                              aria-label={
                                moveSourceSlot !== null
                                  ? `Move item to ${getInventorySlotLabel(slot, slotIndex)}`
                                  : getInventorySlotLabel(slot, slotIndex)
                              }
                              aria-pressed={selectedInventorySlot === slotIndex}
                              className={`${styles.inventorySlot} ${selectedInventorySlot === slotIndex ? styles.inventorySlotSelected : ""} ${isMoveSource ? styles.inventorySlotMoveSource : ""}`}
                              data-rarity={item?.rarity}
                              disabled={!inventory || playerIsDowned}
                              key={slotIndex}
                              onClick={() => chooseInventorySlot(slotIndex)}
                              title={getInventorySlotTitle(slot)}
                              type="button"
                            >
                              {slot && (
                                <>
                                  <InventoryIcon itemId={slot.itemId} />
                                  <span className={styles.inventoryQuantity}>
                                    {slot.quantity}
                                  </span>
                                </>
                              )}
                            </button>
                          );
                        },
                      )}
                    </div>
                    <p className={styles.inventorySlotHelp}>
                      {moveSourceSlot === null
                        ? "Select an item to inspect it."
                        : "Choose another slot to move, swap, or merge."}
                    </p>
                  </div>
                )}
                {inventoryTab === "pack" ? (
                  <aside
                    aria-label="Selected item details"
                    aria-live="polite"
                    className={styles.itemDetails}
                    data-rarity={selectedItem?.rarity}
                  >
                    {selectedInventorySlot !== null &&
                      selectedStack &&
                      selectedItem &&
                      selectedRarity ? (
                      <>
                        <div className={styles.itemDetailsHeading}>
                          <span
                            className={styles.itemDetailsIcon}
                            data-rarity={selectedItem.rarity}
                          >
                            <InventoryIcon itemId={selectedStack.itemId} />
                          </span>
                          <div>
                            <div className={styles.itemDetailsHeadingMeta}>
                              <p className={styles.itemDetailsKicker}>ITEM</p>
                              <span
                                className={`${styles.itemRarity} ${styles.itemRarityInline}`}
                                data-rarity={selectedItem.rarity}
                              >
                                {selectedRarity.label}
                              </span>
                            </div>
                            <h3>{selectedItem.name}</h3>
                          </div>
                        </div>
                        <span
                          className={styles.itemRarity}
                          data-rarity={selectedItem.rarity}
                        >
                          {selectedRarity.label}
                        </span>
                        <p className={styles.itemDescription}>
                          {selectedItem.description}
                        </p>
                        <dl className={styles.itemFacts}>
                          <div>
                            <dt>QUANTITY</dt>
                            <dd>{selectedStack.quantity}</dd>
                          </div>
                        </dl>
                        {inventoryError && (
                          <p className={styles.itemError} role="alert">
                            {inventoryError}
                          </p>
                        )}
                        {selectedFoodEffects && (
                          <button
                            className={styles.foodAction}
                            disabled={!canEatSelectedFood || itemUseCooldown}
                            onClick={() => {
                              if (selectedInventorySlot !== null) {
                                guardSelectedItemUse(() =>
                                  onConsumeFood(selectedInventorySlot),
                                );
                              }
                            }}
                            type="button"
                          >
                            Eat · +{selectedFoodEffects.stamina} stamina
                            {selectedFoodEffects.health > 0
                              ? ` · +${selectedFoodEffects.health} heart`
                              : ""}
                          </button>
                        )}
                        {game?.crewProject &&
                          !game.crewProject.completed &&
                          selectedProjectRemaining > 0 && (
                            <button
                              className={styles.foodAction}
                              disabled={playerIsDowned || itemUseCooldown}
                              onClick={() =>
                                guardSelectedItemUse(() =>
                                  onContributeProject(selectedStack.itemId),
                                )
                              }
                              type="button"
                            >
                              Contribute up to{" "}
                              {Math.min(
                                selectedStack.quantity,
                                selectedProjectRemaining,
                              )}{" "}
                              to rescue beacon
                            </button>
                          )}
                        {selectedObjectiveTargets.map(
                          ({ objective, remaining }) => (
                            <button
                              className={styles.foodAction}
                              disabled={playerIsDowned || itemUseCooldown}
                              key={objective.id}
                              onClick={() =>
                                guardSelectedItemUse(() =>
                                  onContributeObjective(
                                    objective.id,
                                    selectedStack.itemId,
                                  ),
                                )
                              }
                              type="button"
                            >
                              Contribute up to{" "}
                              {Math.min(selectedStack.quantity, remaining)}{" "}
                              to{" "}
                              {CREW_OBJECTIVE_DEFINITIONS[objective.id].title}
                            </button>
                          ),
                        )}
                        {selectedEventSupply && (
                          <button
                            className={styles.foodAction}
                            disabled={
                              playerIsDowned ||
                              !selectedEventAtLocation ||
                              itemUseCooldown
                            }
                            onClick={() =>
                              guardSelectedItemUse(() =>
                                onContributeWorldEvent(selectedStack.itemId),
                              )
                            }
                            type="button"
                          >
                            {selectedEventAtLocation
                              ? `Supply event with 1 ${INVENTORY_ITEMS[selectedStack.itemId].name}`
                              : `Bring to ${getIslandLocation(activeWorldEvent?.locationId ?? currentLocationId).name}`}
                          </button>
                        )}
                        <div className={styles.inventoryActions}>
                          <button
                            className={styles.inventoryAction}
                            disabled={playerIsDowned}
                            onClick={() => {
                              if (moveSourceSlot === selectedInventorySlot) {
                                setMoveSourceSlot(null);
                              } else {
                                beginInventoryMove();
                              }
                            }}
                            type="button"
                          >
                            {moveSourceSlot === selectedInventorySlot
                              ? "Cancel move"
                              : "Move item"}
                          </button>
                          {moveSourceSlot !== selectedInventorySlot && (
                            <>
                              <button
                                className={styles.inventoryDropAction}
                                disabled={playerIsDowned}
                                onClick={() => {
                                  onDropInventoryItem(selectedInventorySlot, 1);
                                  setMoveSourceSlot(null);
                                }}
                                type="button"
                              >
                                {selectedStack.quantity === 1 ? "Drop item" : "Drop 1"}
                              </button>
                              {selectedStack.quantity > 1 && (
                                <button
                                  className={styles.inventoryDropAction}
                                  disabled={playerIsDowned}
                                  onClick={() => {
                                    onDropInventoryItem(
                                      selectedInventorySlot,
                                      selectedStack.quantity,
                                    );
                                    setMoveSourceSlot(null);
                                  }}
                                  type="button"
                                >
                                  Drop stack
                                </button>
                              )}
                            </>
                          )}
                        </div>
                        {nearbyCrew.length > 0 && (
                          <div
                            aria-label="Hand items to nearby crew"
                            className={styles.inventoryTransferActions}
                          >
                            {nearbyCrew.map((player) => (
                              <div key={player.clientId}>
                                <span>Give to {player.name}</span>
                                <button
                                  disabled={playerIsDowned}
                                  onClick={() =>
                                    onGiveInventoryItem(
                                      selectedInventorySlot,
                                      player.clientId,
                                      1,
                                    )
                                  }
                                  type="button"
                                >
                                  1
                                </button>
                                {selectedStack.quantity > 1 && (
                                  <button
                                    disabled={playerIsDowned}
                                    onClick={() =>
                                      onGiveInventoryItem(
                                        selectedInventorySlot,
                                        player.clientId,
                                        selectedStack.quantity,
                                      )
                                    }
                                    type="button"
                                  >
                                    Stack
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </>
                    ) : (
                      <div className={styles.itemDetailsEmpty}>
                        {inventoryError ? (
                          <p className={styles.itemError} role="alert">
                            {inventoryError}
                          </p>
                        ) : (
                          <>
                            <div className={styles.itemDetailsHeading}>
                              <span
                                className={`${styles.itemDetailsIcon} ${styles.itemDetailsPlaceholder}`}
                                aria-hidden="true"
                              >
                                ?
                              </span>
                              <div>
                                <p className={styles.itemDetailsKicker}>PACK</p>
                                <h3>{inventory ? "Select an item" : "Loading pack"}</h3>
                              </div>
                            </div>
                            <p className={styles.itemDescription}>
                              {inventory
                                ? "Choose a filled slot to inspect its item details."
                                : "Waiting for your inventory."}
                            </p>
                          </>
                        )}
                      </div>
                    )}
                    {moveSourceSlot !== null &&
                      moveSourceSlot === selectedInventorySlot && (
                        <p className={styles.itemMoveHelp}>
                          Choose a destination slot, or cancel to keep it here.
                        </p>
                      )}
                  </aside>
                ) : (
                  <aside
                    aria-label="Crafting recipes"
                    className={styles.recipePanel}
                  >
                    <div className={styles.recipePanelHeading}>
                      <p className={styles.itemDetailsKicker}>WORKBENCH</p>
                      <h3>Recipes</h3>
                    </div>
                    <p className={styles.recipePanelHelp}>
                      Combine materials in your pack to make useful gear.
                    </p>
                    {inventoryError && (
                      <p className={styles.itemError} role="alert">
                        {inventoryError}
                      </p>
                    )}
                    <div className={styles.recipeList}>
                      {INVENTORY_RECIPE_IDS.map((recipeId) => {
                        const recipe = INVENTORY_RECIPES[recipeId];
                        const canCraft = canCraftInventoryRecipe(
                          inventory,
                          recipe,
                        );
                        return (
                          <article className={styles.recipeCard} key={recipeId}>
                            <div className={styles.recipeCardHeading}>
                              <span className={styles.recipeItemIcon}>
                                <InventoryIcon itemId={recipe.result.itemId} />
                              </span>
                              <div>
                                <h4>{recipe.name}</h4>
                                <span>
                                  {recipe.result.quantity} ×{" "}
                                  {INVENTORY_ITEMS[recipe.result.itemId].name}
                                </span>
                              </div>
                            </div>
                            <p>{recipe.description}</p>
                            <div
                              aria-label="Recipe ingredients"
                              className={styles.recipeIngredients}
                            >
                              {recipe.ingredients.map((ingredient) => {
                                const available = inventory
                                  ? countInventoryItem(
                                    inventory,
                                    ingredient.itemId,
                                  )
                                  : 0;
                                return (
                                  <span
                                    className={styles.recipeIngredient}
                                    data-ready={
                                      available >= ingredient.quantity
                                    }
                                    key={ingredient.itemId}
                                  >
                                    {available}/{ingredient.quantity}{" "}
                                    {INVENTORY_ITEMS[ingredient.itemId].name}
                                  </span>
                                );
                              })}
                            </div>
                            <button
                              className={styles.inventoryAction}
                              disabled={!canCraft || playerIsDowned}
                              onClick={() => onCraftRecipe(recipeId)}
                              type="button"
                            >
                              Craft {recipe.name}
                            </button>
                          </article>
                        );
                      })}
                    </div>
                  </aside>
                )}
              </div>
            </motion.section>
          )}
        </AnimatePresence>
        <AnimatePresence initial={false}>
          {boatOpen && (
            <motion.section
              animate={{ opacity: 1, scale: 1, y: 0 }}
              aria-label="Shared boat builder"
              className={styles.boatPanel}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              initial={
                reducedMotion
                  ? false
                  : { opacity: 0, scale: 0.96, y: 8 }
              }
              role="region"
              transition={{
                duration: reducedMotion ? 0 : 0.17,
                ease: "easeOut",
              }}
            >
              <div className={styles.boatPanelHeading}>
                <div>
                  <span className={styles.inventoryEyebrow}>THE CREW&apos;S BOAT</span>
                  <h2>Boat yard</h2>
                </div>
                <button
                  aria-label="Close boat builder"
                  className={styles.settingsClose}
                  onClick={() => setOpenMenu(null)}
                  type="button"
                >
                  ×
                </button>
              </div>
              <p className={styles.boatPanelHelp}>
                Build and install boat parts from your pack.
              </p>
              <div className={styles.boatAssessment}>
                <div>
                  <span>SEAWORTHINESS</span>
                  <strong>{boatAssessment.seaworthiness}</strong>
                </div>
                <strong className={styles.boatEscapeEstimate}>
                  {displayedEscapeChance}% escape estimate
                </strong>
              </div>
              <div
                aria-label={`Seaworthiness ${boatAssessment.seaworthiness} out of 100`}
                aria-valuemax={100}
                aria-valuemin={0}
                aria-valuenow={boatAssessment.seaworthiness}
                className={styles.boatMeter}
                role="progressbar"
              >
                <span
                  style={{ width: `${boatAssessment.seaworthiness}%` }}
                />
              </div>
              <p className={styles.boatEstimateNote}>
                {boatAssessment.completedCategories}/4 parts installed.
                {launchReadiness &&
                  ` Supplies and crew tasks +${launchReadiness.supplyBonus}% · rough-sea penalty −${launchReadiness.complicationPenalty}%${launchReadiness.mermaidBonus ? ` · mermaid protection +${launchReadiness.mermaidBonus}%` : ""}.`}
              </p>
              {(crewProject || crewObjectives) && (
                <button
                  aria-expanded={crewBoardOpen}
                  aria-haspopup="dialog"
                  className={styles.crewBoardOpenButton}
                  onClick={() => setCrewBoardOpen(true)}
                  ref={crewBoardTriggerRef}
                  type="button"
                >
                  Crew projects &amp; objectives
                  <span aria-hidden="true">→</span>
                </button>
              )}
              <div className={styles.boatCategories}>
                {BOAT_COMPONENT_CATEGORIES.map((category) => {
                  const installed = currentBoat.components[category];
                  const installedRecipe = installed
                    ? BOAT_COMPONENT_RECIPES[installed.recipeId]
                    : null;
                  const inventoryAfterRefund =
                    installed && inventory !== null
                      ? refundBoatComponentMaterials(
                        inventory,
                        installed.recipeId,
                      )
                      : inventory;
                  return (
                    <section
                      aria-label={`${BOAT_CATEGORY_LABELS[category]} components`}
                      className={styles.boatCategory}
                      key={category}
                    >
                      <div className={styles.boatCategoryHeading}>
                        <h3>{BOAT_CATEGORY_LABELS[category]}</h3>
                        <span>
                          {installedRecipe
                            ? `${installedRecipe.quality} quality`
                            : "Not built"}
                        </span>
                      </div>
                      <p className={styles.boatInstalledPart}>
                        {installedRecipe
                          ? `${installedRecipe.name} · ${installed?.installedBy}`
                          : `No ${BOAT_CATEGORY_LABELS[category].toLowerCase()} part installed.`}
                      </p>
                      {installedRecipe && (
                        <button
                          className={styles.boatRemoveButton}
                          disabled={inventoryAfterRefund === null || playerIsDowned}
                          onClick={() => onRemoveBoatComponent(category)}
                          type="button"
                        >
                          <span>
                            <strong>Remove part</strong>
                            <small>
                              {inventoryAfterRefund === null
                                ? "Make room in your pack to recover materials."
                                : "Recover the materials used to build it."}
                            </small>
                          </span>
                          <span aria-hidden="true">−</span>
                        </button>
                      )}
                      <div className={styles.boatRecipeList}>
                        {BOAT_COMPONENT_RECIPE_IDS.filter(
                          (recipeId) =>
                            BOAT_COMPONENT_RECIPES[recipeId].category ===
                            category,
                        ).map((recipeId) => {
                          const recipe = BOAT_COMPONENT_RECIPES[recipeId];
                          const canReplace =
                            !installedRecipe ||
                            installed?.recipeId !== recipeId;
                          const canAfford =
                            inventoryAfterRefund !== null &&
                            countBoatRecipeIngredients(
                              inventoryAfterRefund,
                              recipe.ingredients,
                            );
                          return (
                            <button
                              className={styles.boatRecipeButton}
                              disabled={!canReplace || !canAfford || playerIsDowned}
                              key={recipeId}
                              onClick={() =>
                                onInstallBoatComponent(recipeId)
                              }
                              type="button"
                            >
                              <span className={styles.boatRecipeTopline}>
                                <strong>{recipe.name}</strong>
                                <b>{recipe.quality}</b>
                              </span>
                              <small>{recipe.description}</small>
                              <span className={styles.boatRecipeIngredients}>
                                {recipe.ingredients.map((ingredient) => (
                                  <span
                                    data-ready={
                                      inventoryAfterRefund !== null &&
                                      countInventoryItem(
                                        inventoryAfterRefund,
                                        ingredient.itemId,
                                      ) >= ingredient.quantity
                                    }
                                    key={ingredient.itemId}
                                  >
                                    {ingredient.quantity} ×{" "}
                                    {INVENTORY_ITEMS[ingredient.itemId].name}
                                  </span>
                                ))}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  );
                })}
              </div>
              <section
                aria-label="Crew launch decision"
                className={styles.launchVotePanel}
              >
                <div className={styles.launchVoteHeading}>
                  <div>
                    <span>CREW DECISION</span>
                    <strong>
                      {launchReadiness
                        ? `${launchReadiness.readyVotes}/${launchReadiness.requiredVotes} ready`
                        : "Ready to launch?"}
                    </strong>
                  </div>
                  <span>{displayedEscapeChance}%</span>
                </div>
                <p>
                  {canLaunch
                    ? "Everyone online must vote before the crew leaves. Offline crewmates can rejoin after the launch."
                    : "Build a hull to make the boat launch-ready. The other parts improve the crew's odds."}
                </p>
                <button
                  className={styles.launchVoteButton}
                  disabled={!canLaunch || !launchReadiness}
                  onClick={onLaunchVote}
                  type="button"
                >
                  {hasLaunchVote ? "Withdraw launch vote" : "Vote to launch"}
                </button>
              </section>
            </motion.section>
          )}
        </AnimatePresence>
      </div>

      {crewBoardOpen && (
        <motion.div
          animate={{ opacity: 1 }}
          aria-labelledby="crew-board-title"
          aria-modal="true"
          className={styles.crewBoardBackdrop}
          initial={reducedMotion ? false : { opacity: 0 }}
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              closeCrewBoard();
            }
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              closeCrewBoard();
            } else if (event.key === "Tab") {
              event.preventDefault();
              crewBoardCloseRef.current?.focus();
            }
          }}
          role="dialog"
          transition={{ duration: reducedMotion ? 0 : 0.18 }}
        >
          <section className={styles.crewBoardModal}>
            <header className={styles.crewBoardModalHeading}>
              <div>
                <span className={styles.inventoryEyebrow}>CREW PROGRESS</span>
                <h2 id="crew-board-title">Shared projects &amp; objectives</h2>
              </div>
              <button
                aria-label="Close crew projects and objectives"
                className={styles.howToPlayClose}
                onClick={closeCrewBoard}
                ref={crewBoardCloseRef}
                type="button"
              >
                ×
              </button>
            </header>
            <div className={styles.crewBoardContent}>
              {crewProject && (
                <section
                  aria-label="Shared rescue beacon project"
                  className={styles.crewProject}
                >
                  <div className={styles.crewProjectHeading}>
                    <div>
                      <span className={styles.inventoryEyebrow}>
                        OPTIONAL CREW PROJECT
                      </span>
                      <h3>Rescue beacon</h3>
                    </div>
                    <span>SHARED</span>
                  </div>
                  <p>
                    {crewProject.completed
                      ? `Ready to signal a ship. +${GAMEPLAY_CONFIG.crewProject.escapeBonus}% escape chance.`
                      : "One beacon for the whole crew. Everyone's contributions count toward the same materials."}
                  </p>
                  <div className={styles.crewProjectMaterials}>
                    {Object.entries(projectRequirements).map(
                      ([itemId, quantity]) => {
                        const projectItemId = itemId as InventoryItemId;
                        const contributed =
                          crewProject.contributions[projectItemId] ?? 0;
                        return (
                          <span key={itemId}>
                            {INVENTORY_ITEMS[projectItemId].name}
                            <strong>
                              {contributed}/{quantity}
                            </strong>
                          </span>
                        );
                      },
                    )}
                  </div>
                  {!crewProject.completed && (
                    <small>Select a needed item in your pack to contribute it.</small>
                  )}
                </section>
              )}
              {crewObjectives && (
                <section
                  aria-label="Shared crew objectives"
                  className={styles.crewObjectiveBoard}
                >
                  <div className={styles.crewProjectHeading}>
                    <div>
                      <span className={styles.inventoryEyebrow}>
                        OPTIONAL CREW OBJECTIVES
                      </span>
                      <h3>Choose a route</h3>
                    </div>
                    <span>
                      +{GAMEPLAY_CONFIG.crewObjectives.escapeBonus}% each
                    </span>
                  </div>
                  <p>
                    Split up to scout the landmark and gather its listed
                    materials. Anyone can contribute to either objective.
                  </p>
                  <div className={styles.crewObjectiveList}>
                    {crewObjectives.objectives.map((objective) => {
                      const definition =
                        CREW_OBJECTIVE_DEFINITIONS[objective.id];
                      return (
                        <article
                          className={styles.crewObjectiveCard}
                          data-complete={objective.completed}
                          key={objective.id}
                        >
                          <div className={styles.crewObjectiveHeading}>
                            <strong>{definition.title}</strong>
                            <span>
                              {objective.completed
                                ? "COMPLETE"
                                : objective.scoutedBy.length > 0
                                  ? "SCOUTED"
                                  : "SCOUT NEEDED"}
                            </span>
                          </div>
                          <p>{definition.description}</p>
                          <span className={styles.crewObjectiveLocation}>
                            Scout: {getIslandLocation(definition.locationId).name}
                          </span>
                          <div className={styles.crewObjectiveMaterials}>
                            {Object.entries(definition.requirements).map(
                              ([itemId, quantity]) => {
                                const materialId = itemId as InventoryItemId;
                                return (
                                  <span key={itemId}>
                                    {INVENTORY_ITEMS[materialId].name}
                                    <strong>
                                      {objective.contributions[materialId] ?? 0}
                                      /{quantity}
                                    </strong>
                                  </span>
                                );
                              },
                            )}
                          </div>
                          <small>
                            {objective.contributors.length} crew contributing
                          </small>
                        </article>
                      );
                    })}
                  </div>
                </section>
              )}
            </div>
          </section>
        </motion.div>
      )}

      {settings.showMapZoomControls && (
        <nav className={styles.mapControls} aria-label="Island map controls">
          <button
            aria-label="Zoom out"
            className={styles.controlButton}
            onClick={() =>
              zoomAt(viewportRef.current.width / 2, viewportRef.current.height / 2, 0.82)
            }
            type="button"
          >
            −
          </button>
          <span className={styles.zoomReadout} aria-live="polite">
            {Math.round(cameraView.zoom * 100)}%
          </span>
          <button
            aria-label="Zoom in"
            className={styles.controlButton}
            onClick={() =>
              zoomAt(viewportRef.current.width / 2, viewportRef.current.height / 2, 1.22)
            }
            type="button"
          >
            +
          </button>
          <button
            aria-label="Center map"
            className={styles.centerButton}
            onClick={resetMap}
            title="Center map"
            type="button"
          >
            <svg
              aria-hidden="true"
              className={styles.centerButtonIcon}
              fill="none"
              viewBox="0 0 20 20"
            >
              <circle cx="10" cy="10" r="4.5" />
              <path
                d="M10 1.5v3M10 15.5v3M1.5 10h3M15.5 10h3"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </nav>
      )}

      <AnimatePresence initial={false}>
        {mapTutorialOpen && (
          <motion.aside
            animate={{ opacity: 1, scale: 1, y: 0 }}
            aria-label="Map controls tutorial"
            className={styles.mapTutorialToast}
            exit={{ opacity: 0, scale: 0.96, y: -8 }}
            initial={
              reducedMotion
                ? false
                : { opacity: 0, scale: 0.96, y: -8 }
            }
            role="status"
            transition={{
              duration: reducedMotion ? 0 : 0.18,
              ease: "easeOut",
            }}
          >
            <span className={styles.mapTutorialKicker}>MAP TIP</span>
            <p>
              Click a nearby pin to travel. Drag to pan; pinch to zoom on touchscreens.
            </p>
            <button
              aria-label="Dismiss map controls tip"
              className={styles.mapTutorialDismiss}
              onClick={() => setMapTutorialOpen(false)}
              type="button"
            >
              ×
            </button>
          </motion.aside>
        )}
      </AnimatePresence>
      {(actionError || actionMessage) && (
        <div
          aria-atomic="true"
          aria-live={actionError ? "assertive" : "polite"}
          className={`${styles.gameToast} ${actionError ? styles.gameToastError : ""} ${actionMessage.startsWith("You received ") ? styles.gameToastGift : ""}`}
          key={`${actionMessageVersion}:${actionError ? "error" : "success"}:${actionError || actionMessage}`}
          role={actionError ? "alert" : "status"}
        >
          <span aria-hidden="true" className={styles.gameToastMark}>
            {actionError ? "!" : actionMessage.startsWith("You received ") ? "+" : "✦"}
          </span>
          <p>{actionError || actionMessage}</p>
        </div>
      )}
      {activeScavengeChallenge &&
        challengeClock <= activeScavengeChallenge.expiresAt && (
          <motion.section
            animate={{ opacity: 1, scale: 1, y: 0 }}
            aria-label="Scavenging timing challenge"
            className={styles.scavengeChallenge}
            initial={reducedMotion ? false : { opacity: 0, scale: 0.96, y: 10 }}
            role="status"
            transition={{ duration: reducedMotion ? 0 : 0.16 }}
          >
            <div className={styles.scavengeChallengeCard}>
              <div className={styles.scavengeChallengeHeading}>
                <span>
                  {activeScavengeChallenge.kind === "forest"
                    ? "IN THE UNDERGROWTH"
                    : activeScavengeChallenge.kind === "rocky" ||
                        activeScavengeChallenge.kind === "cave"
                      ? "AMONG THE ROCKS"
                      : activeScavengeChallenge.kind === "freshwater"
                        ? "BY THE SPRING"
                        : "ALONG THE SHORE"}
                </span>
                <strong>
                  {getIslandLocation(activeScavengeChallenge.locationId).name}
                </strong>
              </div>
              <h2>Grab the supply</h2>
              <p>
                Gold: loot · amber: +1 · pale: +2, no complication. Cost: gold{" "}
                {SCAVENGE_STAMINA_COSTS.normal}, amber{" "}
                {SCAVENGE_STAMINA_COSTS.bonus}, pale{" "}
                {SCAVENGE_STAMINA_COSTS.perfect}; miss{" "}
                {SCAVENGE_STAMINA_COSTS.miss} with no loot.
              </p>
              <div
                aria-label="Timing meter: wide gold band gives normal loot, narrow amber band gives one bonus item, and the pale center gives two bonus items."
                className={styles.scavengeMeter}
                role="progressbar"
                aria-valuemax={100}
                aria-valuemin={0}
                aria-valuenow={Math.round(challengePosition)}
              >
                <span
                  className={styles.scavengeTargetBand}
                  style={{
                    left: `${Math.max(
                      0,
                      Math.min(
                        100 - challengeWindowWidth,
                        challengeTargetPosition - challengeWindowWidth / 2,
                      ),
                    )}%`,
                    width: `${challengeWindowWidth}%`,
                  }}
                />
                <span
                  className={styles.scavengeBonusBand}
                  style={{
                    left: `${challengeTargetPosition - challengeBonusWindowWidth / 2}%`,
                    width: `${challengeBonusWindowWidth}%`,
                  }}
                />
                <span
                  className={styles.scavengePerfectBand}
                  style={{
                    left: `${challengeTargetPosition - challengePerfectWindowWidth / 2}%`,
                    width: `${challengePerfectWindowWidth}%`,
                  }}
                />
                <span
                  className={styles.scavengeMarker}
                  style={{ left: `${challengePosition}%` }}
                />
              </div>
              <button
                className={styles.scavengeGrabButton}
                onClick={() => resolveScavengeChallenge(activeChallengeId)}
                type="button"
              >
                {challengePerfectInWindow
                  ? "PERFECT · +2"
                  : challengeBonusInWindow
                    ? "GREAT · +1"
                    : challengeInWindow
                      ? "GRAB IT"
                      : "WAIT FOR THE OPENING"}
              </button>
            </div>
          </motion.section>
        )}
      {canvasError && (
        <p className={styles.canvasError} role="alert">
          {canvasError}
        </p>
      )}
      {confirmLeave && (
        <LeaveRoomConfirmModal
          onCancel={() => {
            setConfirmLeave(false);
            settingsTriggerRef.current?.focus();
          }}
          onConfirm={onLeaveRoom}
          reducedMotion={Boolean(reducedMotion)}
        />
      )}
      {howToPlayOpen && (
        <HowToPlayModal
          onClose={closeHowToPlay}
          reducedMotion={Boolean(reducedMotion)}
        />
      )}
      {developerMenuOpen && process.env.NODE_ENV === "development" && (
        <DeveloperMenuModal
          onClose={closeDeveloperMenu}
          onSpawnMermaid={() => {
            onDevSpawnMermaid();
            closeDeveloperMenu();
          }}
          onGiveItem={onDevGiveItem}
          players={players}
          reducedMotion={Boolean(reducedMotion)}
        />
      )}
      {game?.phase === "active" && (
        <GameIntroCutscene
          key={`${roomCode}:${clientId}:${layoutSeed}`}
          clientId={clientId}
          players={players}
          reducedMotion={Boolean(reducedMotion)}
          roomCode={roomCode}
          seed={layoutSeed}
        />
      )}
    </main>
  );
}

const INTRO_SCENE_DURATION_MS = 4_300;
const INTRO_SCENE_COUNT = 4;

function getIntroLines(seed: number): string[] {
  const variations = [
    [
      "You were crossing open water aboard a ship bound for a new life.",
      "Your crew was days into a quiet voyage across the open sea.",
      "A distant shore was the only thing on the horizon.",
    ],
    [
      "Then the sky broke open. Wind and waves swallowed the ship.",
      "Without warning, a violent storm tore across the sea.",
      "Lightning struck. The waves rose higher than the mast.",
    ],
    [
      "The ship split apart. You made it to shore with the others.",
      "Wood cracked beneath the waves. Somehow, your crew survived.",
      "By morning, the ship was gone. You washed up together.",
    ],
    [
      "Stranded on an island, your crew must gather, craft, and build a boat to escape.",
      "The wreck is lost. Search the island, craft what you need, and build a way home.",
      "You are stranded, but not alone. Build a boat together and sail for home.",
    ],
  ] as const;
  let state = seed >>> 0;
  return variations.map((choices) => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return choices[state % choices.length] ?? choices[0];
  });
}

function GameIntroCutscene({
  clientId,
  players,
  roomCode,
  seed,
  reducedMotion,
}: {
  clientId: string;
  players: RoomPlayer[];
  roomCode: string;
  seed: number;
  reducedMotion: boolean;
}) {
  const [scene, setScene] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [playback, setPlayback] = useState<"pending" | "play" | "seen">(
    "pending",
  );
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const playersRef = useRef(players);
  const skipButtonRef = useRef<HTMLButtonElement>(null);
  const lines = getIntroLines(seed);
  const line = lines[scene] ?? "";
  const storageKey = `${INTRO_CUTSCENE_STORAGE_PREFIX}:${roomCode}:${clientId}:${seed}`;
  const isHydrated = useSyncExternalStore(
    subscribeToNothing,
    getClientSnapshot,
    getServerSnapshot,
  );
  const isOpen = isHydrated && playback === "play" && !dismissed;

  useEffect(() => {
    if (!isHydrated || playback !== "pending") {
      return;
    }
    const timer = window.setTimeout(() => {
      let hasPlayed = false;
      try {
        hasPlayed = window.localStorage.getItem(storageKey) === "shown";
      } catch (storageError) {
        console.error("Could not read the intro cutscene state.", storageError);
      }

      if (hasPlayed) {
        setPlayback("seen");
        return;
      }

      try {
        window.localStorage.setItem(storageKey, "shown");
      } catch (storageError) {
        console.error("Could not save the intro cutscene state.", storageError);
      }
      setPlayback("play");
    }, 0);
    return () => window.clearTimeout(timer);
  }, [isHydrated, playback, storageKey]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const timer = window.setTimeout(() => {
      if (scene >= INTRO_SCENE_COUNT - 1) {
        setDismissed(true);
      } else {
        setScene((current) => current + 1);
      }
    }, INTRO_SCENE_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [isOpen, scene]);

  useEffect(() => {
    playersRef.current = players;
  }, [players]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) {
      return;
    }

    let frameId = 0;
    let startedAt: number | null = null;
    let width = 0;
    let height = 0;
    let pixelRatio = 1;
    const paint = (elapsed: number) => {
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      drawIntroScene(
        context,
        width,
        height,
        scene,
        seed,
        elapsed,
        line,
        playersRef.current,
      );
    };
    const resizeObserver = new ResizeObserver(([entry]) => {
      if (!entry) {
        return;
      }
      width = entry.contentRect.width;
      height = entry.contentRect.height;
      pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * pixelRatio);
      canvas.height = Math.round(height * pixelRatio);
      paint(
        reducedMotion || startedAt === null
          ? 0
          : performance.now() - startedAt,
      );
    });
    const renderFrame = (now: number) => {
      startedAt ??= now;
      paint(reducedMotion ? 0 : now - startedAt);
      if (!reducedMotion) {
        frameId = window.requestAnimationFrame(renderFrame);
      }
    };

    resizeObserver.observe(canvas);
    frameId = window.requestAnimationFrame(renderFrame);
    return () => {
      resizeObserver.disconnect();
      window.cancelAnimationFrame(frameId);
    };
  }, [isOpen, line, reducedMotion, scene, seed]);

  if (!isOpen) {
    return null;
  }

  return (
    <motion.div
      animate={{ opacity: 1 }}
      aria-describedby="game-intro-line"
      aria-labelledby="game-intro-label"
      aria-modal="true"
      className={styles.storyCutscene}
      initial={reducedMotion ? false : { opacity: 0 }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          setDismissed(true);
        } else if (event.key === "Tab") {
          event.preventDefault();
          skipButtonRef.current?.focus();
        }
      }}
      role="dialog"
      transition={{ duration: reducedMotion ? 0 : 0.35 }}
    >
      <canvas
        aria-label={line}
        className={styles.storyCanvas}
        ref={canvasRef}
        role="img"
      />
      <span className={styles.cutsceneScreenReaderText} id="game-intro-label">
        The crew&apos;s shipwreck story
      </span>
      <p
        aria-atomic="true"
        aria-live="polite"
        className={styles.cutsceneScreenReaderText}
        id="game-intro-line"
      >
        {line}
      </p>
      <button
        autoFocus
        className={styles.cutsceneSkip}
        onClick={() => setDismissed(true)}
        ref={skipButtonRef}
        type="button"
      >
        Skip
      </button>
    </motion.div>
  );
}

function drawIntroScene(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  scene: number,
  seed: number,
  elapsed: number,
  line: string,
  players: RoomPlayer[],
): void {
  const storm = scene === 1;
  const dusk = scene === 2;
  const sky = context.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, storm ? "#314b5b" : dusk ? "#e9a47d" : "#79c6c2");
  sky.addColorStop(0.58, storm ? "#657b80" : dusk ? "#f5d2a3" : "#d8d4a9");
  context.fillStyle = sky;
  context.fillRect(0, 0, width, height);

  const horizon = height * (storm ? 0.54 : 0.57);
  const sea = context.createLinearGradient(0, horizon, 0, height);
  sea.addColorStop(0, storm ? "#315c68" : "#4b8e8d");
  sea.addColorStop(1, storm ? "#183f52" : "#1d5966");
  context.fillStyle = sea;
  context.fillRect(0, horizon, width, height - horizon);

  if (!storm && scene !== 2) {
    context.fillStyle = "#f4d28a";
    context.beginPath();
    context.arc(width * 0.78, height * 0.2, Math.min(width, height) * 0.075, 0, Math.PI * 2);
    context.fill();
  }

  drawStoryClouds(context, width, height, elapsed, storm, seed);
  drawIntroWaves(context, width, height, horizon, elapsed, storm);
  if (scene >= 2) {
    const painting = getIslandPainting(seed);
    const scale = Math.min((width * 0.92) / painting.width, (height * 0.92) / painting.height);
    const paintingWidth = painting.width * scale;
    const paintingHeight = painting.height * scale;
    const paintingLeft = width * 0.76 - paintingWidth / 2;
    const paintingTop = height * 0.57 - paintingHeight / 2;
    context.drawImage(
      painting,
      paintingLeft,
      paintingTop,
      paintingWidth,
      paintingHeight,
    );
    drawWreckage(
      context,
      width * 0.4,
      height * 0.62,
      elapsed,
      clamp(Math.min(width / 900, height / 620), 0.55, 1.1),
    );
    if (scene === 3) {
      drawStrandedCrew(
        context,
        paintingLeft + (MAP_WIDTH / 2) * scale,
        paintingTop + (MAP_HEIGHT * 0.64) * scale,
        players,
        width,
      );
    }
  } else {
    drawDistantIsland(context, width, height);
    drawStoryShip(context, width, height, elapsed, storm);
  }

  drawCutsceneCaption(context, width, height, line);
}

function drawStoryClouds(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  elapsed: number,
  storm: boolean,
  seed: number,
): void {
  const random = createMapRandom(seed + 47);
  context.save();
  for (let index = 0; index < 8; index += 1) {
    const x = random() * width;
    const y = height * (0.12 + random() * 0.22);
    const drift = storm ? Math.sin(elapsed * 0.00015 + index) * 18 : 0;
    context.fillStyle = storm ? "rgba(35, 57, 67, 0.72)" : "rgba(255, 247, 215, 0.46)";
    context.beginPath();
    context.ellipse(x + drift, y, width * 0.08, height * 0.035, 0, 0, Math.PI * 2);
    context.ellipse(x + width * 0.045 + drift, y - height * 0.018, width * 0.06, height * 0.05, 0, 0, Math.PI * 2);
    context.ellipse(x - width * 0.045 + drift, y - height * 0.008, width * 0.05, height * 0.04, 0, 0, Math.PI * 2);
    context.fill();
  }
  if (storm) {
    const flash = Math.sin(elapsed * 0.004) > 0.985;
    if (flash) {
      context.strokeStyle = "rgba(255, 241, 184, 0.88)";
      context.lineWidth = Math.max(2, width * 0.002);
      context.beginPath();
      context.moveTo(width * 0.73, height * 0.16);
      context.lineTo(width * 0.69, height * 0.32);
      context.lineTo(width * 0.74, height * 0.3);
      context.lineTo(width * 0.68, height * 0.48);
      context.stroke();
    }
  }
  context.restore();
}

function drawDistantIsland(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
): void {
  context.save();
  context.fillStyle = "#4d7567";
  context.beginPath();
  context.moveTo(width * 0.62, height * 0.57);
  context.quadraticCurveTo(width * 0.68, height * 0.48, width * 0.75, height * 0.53);
  context.quadraticCurveTo(width * 0.82, height * 0.45, width * 0.89, height * 0.57);
  context.closePath();
  context.fill();
  context.restore();
}

function drawStoryShip(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  elapsed: number,
  storm: boolean,
): void {
  const scale = clamp(Math.min(width / 880, height / 560), 0.38, 1.2);
  const x = width * (storm ? 0.5 : 0.42);
  const y = height * 0.58 + Math.sin(elapsed * 0.0015) * (storm ? 13 : 4);
  context.save();
  context.translate(x, y);
  context.scale(scale, scale);
  context.rotate(storm ? Math.sin(elapsed * 0.0017) * 0.055 : 0);
  context.lineJoin = "round";
  context.lineWidth = 7;
  context.strokeStyle = "#183a36";
  context.fillStyle = "#9c5b3e";
  context.beginPath();
  context.moveTo(-210, 8);
  context.lineTo(200, 8);
  context.lineTo(148, 80);
  context.lineTo(-158, 80);
  context.closePath();
  context.fill();
  context.stroke();
  context.strokeStyle = "#183a36";
  context.lineWidth = 7;
  context.beginPath();
  context.moveTo(-20, 7);
  context.lineTo(-20, -190);
  context.moveTo(65, 7);
  context.lineTo(65, -145);
  context.stroke();
  context.fillStyle = "#f6e8c5";
  context.beginPath();
  context.moveTo(-12, -178);
  context.lineTo(-12, -25);
  context.lineTo(-155, -25);
  context.closePath();
  context.fill();
  context.stroke();
  context.beginPath();
  context.moveTo(73, -138);
  context.lineTo(73, -27);
  context.lineTo(176, -27);
  context.closePath();
  context.fill();
  context.stroke();
  if (storm) {
    context.strokeStyle = "#dcae77";
    context.lineWidth = 6;
    context.beginPath();
    context.moveTo(-20, -25);
    context.lineTo(16, 15);
    context.lineTo(-3, 43);
    context.stroke();
  }
  context.restore();
}

function drawWreckage(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  elapsed: number,
  scale: number,
): void {
  context.save();
  context.translate(x, y + Math.sin(elapsed * 0.0012) * 5);
  context.scale(scale, scale);
  context.rotate(-0.13);
  context.fillStyle = "#9d593c";
  context.strokeStyle = "#183a36";
  context.lineWidth = 6;
  context.beginPath();
  context.moveTo(-128, -8);
  context.lineTo(112, -5);
  context.lineTo(87, 42);
  context.lineTo(-96, 37);
  context.closePath();
  context.fill();
  context.stroke();
  context.strokeStyle = "#6d4435";
  context.lineWidth = 3;
  context.beginPath();
  context.moveTo(-103, 1);
  context.lineTo(87, 5);
  context.moveTo(-84, 19);
  context.lineTo(73, 24);
  context.stroke();
  context.strokeStyle = "#4b4136";
  context.lineWidth = 9;
  context.beginPath();
  context.moveTo(-9, -9);
  context.lineTo(-54, -106);
  context.lineTo(-34, -72);
  context.lineTo(-3, -44);
  context.stroke();
  context.fillStyle = "#f3e8c8";
  context.beginPath();
  context.moveTo(-49, -100);
  context.lineTo(-115, -29);
  context.lineTo(-57, -38);
  context.lineTo(-37, -71);
  context.closePath();
  context.fill();
  context.strokeStyle = "#183a36";
  context.lineWidth = 4;
  context.stroke();
  context.strokeStyle = "#8b5a3f";
  context.lineWidth = 11;
  context.beginPath();
  context.moveTo(-120, 27);
  context.lineTo(-154, 39);
  context.moveTo(92, 23);
  context.lineTo(130, 32);
  context.stroke();
  context.restore();
}

function drawStrandedCrew(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  players: RoomPlayer[],
  width: number,
): void {
  const gap = Math.min(9, width * 0.012);
  const availableWidth = width * 0.84 - gap * Math.max(0, players.length - 1);
  const size = clamp(
    Math.min(width * 0.055, 60, availableWidth / Math.max(1, players.length)),
    24,
    60,
  );
  const totalWidth = players.length * size + Math.max(0, players.length - 1) * gap;
  let crewX = x - totalWidth / 2 + size / 2;
  for (const player of players) {
    drawAvatarLogo(context, crewX, y, size, player.avatar, player.skinTone);
    crewX += size + gap;
  }
}

const CUTSCENE_AVATAR_PALETTE: Record<
  PlayerAvatar,
  { background: string; water: string; clothes: string; accent: string; hair: string }
> = {
  captain: { background: "#d8f0e5", water: "#58aaa0", clothes: "#246d68", accent: "#f2c653", hair: "#302b2a" },
  navigator: { background: "#f8e6bf", water: "#dc8069", clothes: "#2d817d", accent: "#f27a59", hair: "#49332f" },
  shipwright: { background: "#c5e1c8", water: "#82bdb0", clothes: "#d8845f", accent: "#f2c653", hair: "#332d2a" },
  scout: { background: "#d8e9dc", water: "#73aaa0", clothes: "#557a5f", accent: "#f2c653", hair: "#332a27" },
  diver: { background: "#c6e8e4", water: "#529ca4", clothes: "#397585", accent: "#f27a59", hair: "#3a302d" },
  tinkerer: { background: "#f3e5b9", water: "#9bbd91", clothes: "#537365", accent: "#f27a59", hair: "#49332f" },
};

function drawAvatarLogo(
  context: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  size: number,
  avatar: PlayerAvatar,
  skinTone: PlayerSkinTone,
): void {
  const palette = CUTSCENE_AVATAR_PALETTE[avatar];
  const skin =
    PLAYER_SKIN_TONES.find((tone) => tone.id === skinTone)?.color ?? "#d99b72";
  context.save();
  context.translate(centerX - size / 2, centerY - size / 2);
  context.scale(size / 128, size / 128);
  context.fillStyle = "#183a36";
  context.beginPath();
  context.arc(64, 64, 62, 0, Math.PI * 2);
  context.fill();
  context.save();
  context.beginPath();
  context.arc(64, 64, 58, 0, Math.PI * 2);
  context.clip();
  context.fillStyle = palette.background;
  context.fillRect(0, 0, 128, 128);
  context.fillStyle = palette.water;
  context.beginPath();
  context.moveTo(0, 82);
  context.quadraticCurveTo(25, 70, 51, 82);
  context.quadraticCurveTo(82, 98, 128, 78);
  context.lineTo(128, 128);
  context.lineTo(0, 128);
  context.closePath();
  context.fill();
  context.fillStyle = palette.clothes;
  context.beginPath();
  context.moveTo(17, 132);
  context.quadraticCurveTo(20, 98, 48, 94);
  context.lineTo(64, 90);
  context.lineTo(80, 94);
  context.quadraticCurveTo(108, 98, 111, 132);
  context.closePath();
  context.fill();
  context.fillStyle = palette.accent;
  context.beginPath();
  context.moveTo(48, 95);
  context.lineTo(64, 109);
  context.lineTo(80, 95);
  context.lineTo(89, 103);
  context.lineTo(64, 126);
  context.lineTo(39, 103);
  context.closePath();
  context.fill();
  context.fillStyle = skin;
  context.fillRect(52, 83, 24, 20);
  context.fillStyle = palette.hair;
  context.beginPath();
  context.ellipse(64, 52, 29, 34, 0, Math.PI, Math.PI * 2);
  context.fill();
  context.fillStyle = skin;
  context.beginPath();
  context.ellipse(64, 61, 22, 29, 0, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = palette.hair;
  context.beginPath();
  context.moveTo(41, 48);
  context.quadraticCurveTo(44, 27, 64, 26);
  context.quadraticCurveTo(86, 27, 88, 49);
  context.quadraticCurveTo(72, 47, 64, 36);
  context.quadraticCurveTo(55, 47, 41, 48);
  context.fill();
  context.fillStyle = "#183a36";
  context.beginPath();
  context.arc(55, 64, 2.4, 0, Math.PI * 2);
  context.arc(74, 64, 2.4, 0, Math.PI * 2);
  context.fill();
  context.strokeStyle = "#87513e";
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(57, 78);
  context.quadraticCurveTo(64, 84, 72, 78);
  context.stroke();
  drawAvatarAccessory(context, avatar, palette.accent, palette.hair);
  context.restore();
  context.strokeStyle = "#183a36";
  context.lineWidth = 4;
  context.beginPath();
  context.arc(64, 64, 60, 0, Math.PI * 2);
  context.stroke();
  context.restore();
}

function drawAvatarAccessory(
  context: CanvasRenderingContext2D,
  avatar: PlayerAvatar,
  accent: string,
  hair: string,
): void {
  if (avatar === "captain") {
    context.fillStyle = "#f2c653";
    context.beginPath();
    context.moveTo(38, 42);
    context.quadraticCurveTo(44, 22, 64, 22);
    context.quadraticCurveTo(84, 22, 90, 42);
    context.quadraticCurveTo(64, 50, 38, 42);
    context.fill();
    context.strokeStyle = hair;
    context.lineWidth = 4;
    context.beginPath();
    context.moveTo(35, 44);
    context.quadraticCurveTo(64, 52, 93, 44);
    context.stroke();
  } else if (avatar === "navigator") {
    context.fillStyle = accent;
    context.fillRect(40, 40, 48, 8);
    context.beginPath();
    context.moveTo(80, 43);
    context.lineTo(96, 57);
    context.lineTo(82, 55);
    context.fill();
  } else if (avatar === "shipwright" || avatar === "diver") {
    context.strokeStyle = avatar === "diver" ? hair : accent;
    context.lineWidth = 5;
    context.beginPath();
    context.arc(53, 63, 9, 0, Math.PI * 2);
    context.arc(76, 63, 9, 0, Math.PI * 2);
    context.moveTo(62, 63);
    context.lineTo(67, 63);
    context.stroke();
  } else if (avatar === "scout") {
    context.fillStyle = accent;
    context.beginPath();
    context.moveTo(44, 40);
    context.quadraticCurveTo(40, 22, 60, 17);
    context.quadraticCurveTo(58, 34, 48, 43);
    context.fill();
  } else {
    context.fillStyle = accent;
    context.beginPath();
    context.arc(64, 24, 8, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = hair;
    context.lineWidth = 4;
    context.beginPath();
    context.arc(64, 28, 22, Math.PI, 0);
    context.stroke();
  }
}

function drawIntroWaves(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  horizon: number,
  elapsed: number,
  storm: boolean,
): void {
  context.save();
  for (let row = 0; row < 12; row += 1) {
    const baseY = horizon + height * (0.035 + row * 0.042);
    context.beginPath();
    for (let x = -30; x <= width + 30; x += 16) {
      const y =
        baseY +
        Math.sin(x * 0.012 + elapsed * (storm ? 0.003 : 0.001) + row) *
          (storm ? 11 : 5);
      if (x === -30) {
        context.moveTo(x, y);
      } else {
        context.lineTo(x, y);
      }
    }
    context.strokeStyle =
      row % 3 === 0 ? "rgba(237, 236, 201, 0.5)" : "rgba(31, 74, 81, 0.26)";
    context.lineWidth = row % 3 === 0 ? 2 : 1;
    context.stroke();
  }
  context.restore();
}

function drawCutsceneCaption(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  line: string,
  title?: string,
): void {
  const shade = context.createLinearGradient(0, height * 0.66, 0, height);
  shade.addColorStop(0, "rgba(17, 47, 50, 0)");
  shade.addColorStop(1, "rgba(17, 47, 50, 0.72)");
  context.fillStyle = shade;
  context.fillRect(0, height * 0.64, width, height * 0.36);
  const fontSize = clamp(width * 0.025, 17, 25);
  context.save();
  context.fillStyle = "#fff8df";
  context.textBaseline = "top";
  context.shadowColor = "rgba(18, 39, 39, 0.82)";
  context.shadowBlur = 7;
  context.shadowOffsetY = 2;
  if (title) {
    context.font = `900 ${Math.round(fontSize * 0.78)}px "Trebuchet MS", Arial, sans-serif`;
    context.fillText(title, width * 0.075, height * 0.75);
  }
  context.font = `700 ${Math.round(fontSize)}px "Trebuchet MS", Arial, sans-serif`;
  const captionY = title ? height * 0.79 : height * 0.78;
  const lines = wrapCanvasText(context, line, width * 0.82);
  lines.forEach((text, index) => {
    context.fillText(text, width * 0.075, captionY + index * fontSize * 1.35);
  });
  context.restore();
}

function wrapCanvasText(
  context: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (current && context.measureText(candidate).width > maxWidth) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) {
    lines.push(current);
  }
  return lines;
}

function createMapRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 4_294_967_296;
  };
}

function LeaveRoomConfirmModal({
  onCancel,
  onConfirm,
  reducedMotion,
}: {
  onCancel: () => void;
  onConfirm: () => void;
  reducedMotion: boolean;
}) {
  const stayButtonRef = useRef<HTMLButtonElement>(null);
  const leaveButtonRef = useRef<HTMLButtonElement>(null);

  return (
    <motion.div
      animate={{ opacity: 1 }}
      aria-describedby="leave-room-description"
      aria-labelledby="leave-room-title"
      aria-modal="true"
      className={styles.leaveRoomModalBackdrop}
      initial={reducedMotion ? false : { opacity: 0 }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          onCancel();
        } else if (event.key === "Tab") {
          if (
            event.shiftKey &&
            document.activeElement === stayButtonRef.current
          ) {
            event.preventDefault();
            leaveButtonRef.current?.focus();
          } else if (
            !event.shiftKey &&
            document.activeElement === leaveButtonRef.current
          ) {
            event.preventDefault();
            stayButtonRef.current?.focus();
          }
        }
      }}
      role="alertdialog"
      transition={{ duration: reducedMotion ? 0 : 0.18 }}
    >
      <section className={styles.leaveRoomModal}>
        <p className={styles.leaveRoomModalKicker}>LEAVE CREW</p>
        <h2 id="leave-room-title">Leave this room?</h2>
        <p id="leave-room-description">
          Your crew will see you as disconnected. You can rejoin using the room
          link.
        </p>
        <div className={styles.leaveRoomModalActions}>
          <button
            autoFocus
            className={styles.leaveRoomStay}
            onClick={onCancel}
            ref={stayButtonRef}
            type="button"
          >
            Stay with crew
          </button>
          <button
            className={styles.leaveRoomConfirm}
            onClick={onConfirm}
            ref={leaveButtonRef}
            type="button"
          >
            Leave room
          </button>
        </div>
      </section>
    </motion.div>
  );
}

function DeveloperMenuModal({
  onClose,
  onSpawnMermaid,
  onGiveItem,
  players,
  reducedMotion,
}: {
  onClose: () => void;
  onSpawnMermaid: () => void;
  onGiveItem: (
    targetClientId: string,
    itemId: InventoryItemId,
    quantity: number,
  ) => void;
  players: RoomPlayer[];
  reducedMotion: boolean;
}) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const giveItemButtonRef = useRef<HTMLButtonElement>(null);
  const [targetClientId, setTargetClientId] = useState(
    players[0]?.clientId ?? "",
  );
  const [itemId, setItemId] = useState<InventoryItemId>("coconut");
  const [quantity, setQuantity] = useState("1");
  const maxQuantity = INVENTORY_SLOT_COUNT * INVENTORY_STACK_LIMIT;
  const parsedQuantity = Number(quantity);
  const selectedTargetClientId = players.some(
    (player) => player.clientId === targetClientId,
  )
    ? targetClientId
    : (players[0]?.clientId ?? "");
  const canGiveItem =
    selectedTargetClientId.length > 0 &&
    Number.isSafeInteger(parsedQuantity) &&
    parsedQuantity >= 1 &&
    parsedQuantity <= maxQuantity;

  return (
    <motion.div
      animate={{ opacity: 1 }}
      aria-describedby="developer-menu-description"
      aria-labelledby="developer-menu-title"
      aria-modal="true"
      className={styles.howToPlayBackdrop}
      initial={reducedMotion ? false : { opacity: 0 }}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          onClose();
        } else if (event.key === "Tab") {
          if (
            event.shiftKey &&
            document.activeElement === closeButtonRef.current
          ) {
            event.preventDefault();
            giveItemButtonRef.current?.focus();
          } else if (
            !event.shiftKey &&
            document.activeElement === giveItemButtonRef.current
          ) {
            event.preventDefault();
            closeButtonRef.current?.focus();
          }
        }
      }}
      role="dialog"
      transition={{ duration: reducedMotion ? 0 : 0.18 }}
    >
      <section className={styles.developerMenuModal}>
        <header className={styles.howToPlayHeading}>
          <div>
            <p className={styles.settingsKicker}>DEVELOPER TOOLS</p>
            <h2 id="developer-menu-title">Developer menu</h2>
          </div>
          <button
            aria-label="Close developer menu"
            autoFocus
            className={styles.howToPlayClose}
            onClick={onClose}
            ref={closeButtonRef}
            type="button"
          >
            ×
          </button>
        </header>
        <p
          className={styles.developerMenuDescription}
          id="developer-menu-description"
        >
          Test hidden encounters and grant inventory items to any crew member.
        </p>
        <button
          className={styles.developerMenuAction}
          onClick={onSpawnMermaid}
          type="button"
        >
          Spawn / reveal mermaid
        </button>
        <form
          className={styles.developerMenuGiveForm}
          onSubmit={(event) => {
            event.preventDefault();
            if (canGiveItem) {
              onGiveItem(selectedTargetClientId, itemId, parsedQuantity);
            }
          }}
        >
          <label className={styles.developerMenuField}>
            Player
            <select
              onChange={(event) => setTargetClientId(event.currentTarget.value)}
              value={selectedTargetClientId}
            >
              {players.map((player) => (
                <option key={player.clientId} value={player.clientId}>
                  {player.name}
                  {player.connected ? "" : " (offline)"}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.developerMenuField}>
            Item
            <select
              onChange={(event) => {
                if (isInventoryItemId(event.currentTarget.value)) {
                  setItemId(event.currentTarget.value);
                }
              }}
              value={itemId}
            >
              {Object.keys(INVENTORY_ITEMS).map((itemKey) => {
                if (!isInventoryItemId(itemKey)) {
                  return null;
                }
                return (
                  <option key={itemKey} value={itemKey}>
                    {INVENTORY_ITEMS[itemKey].name}
                  </option>
                );
              })}
            </select>
          </label>
          <label className={styles.developerMenuField}>
            Amount
            <input
              max={maxQuantity}
              min={1}
              onChange={(event) => setQuantity(event.currentTarget.value)}
              step={1}
              type="number"
              value={quantity}
            />
          </label>
          <button
            className={styles.developerMenuAction}
            disabled={!canGiveItem}
            ref={giveItemButtonRef}
            type="submit"
          >
            Give item
          </button>
        </form>
      </section>
    </motion.div>
  );
}

function HowToPlayModal({
  onClose,
  reducedMotion,
}: {
  onClose: () => void;
  reducedMotion: boolean;
}) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const footerCloseButtonRef = useRef<HTMLButtonElement>(null);

  return (
    <motion.div
      animate={{ opacity: 1 }}
      aria-labelledby="how-to-play-title"
      aria-modal="true"
      className={styles.howToPlayBackdrop}
      initial={reducedMotion ? false : { opacity: 0 }}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          onClose();
        } else if (event.key === "Tab") {
          if (
            event.shiftKey &&
            document.activeElement === closeButtonRef.current
          ) {
            event.preventDefault();
            footerCloseButtonRef.current?.focus();
          } else if (
            !event.shiftKey &&
            document.activeElement === footerCloseButtonRef.current
          ) {
            event.preventDefault();
            closeButtonRef.current?.focus();
          }
        }
      }}
      role="dialog"
      transition={{ duration: reducedMotion ? 0 : 0.18 }}
    >
      <section className={styles.howToPlayModal}>
        <header className={styles.howToPlayHeading}>
          <div>
            <p className={styles.settingsKicker}>SURVIVAL GUIDE</p>
            <h2 id="how-to-play-title">How to play</h2>
          </div>
          <button
            aria-label="Close How to play"
            className={styles.howToPlayClose}
            onClick={onClose}
            ref={closeButtonRef}
            type="button"
            autoFocus
          >
            ×
          </button>
        </header>

        <div className={styles.howToPlaySections}>
          <section className={styles.howToPlaySection}>
            <h3>Explore and search</h3>
            <ul>
              <li>
                Select a connected map pin to travel there. Travel costs{" "}
                {SURVIVAL_CONFIG.travelStaminaCost} stamina.
              </li>
              <li>
                Search your current location. The marker sweeps the meter 3
                times; the target bands shift each attempt.
              </li>
              <li>
                Search stamina (rounded down): miss{" "}
                {GAMEPLAY_CONFIG.scavenging.challengeStaminaCostPercent.miss}%
                ({SCAVENGE_STAMINA_COSTS.miss}), gold{" "}
                {GAMEPLAY_CONFIG.scavenging.challengeStaminaCostPercent.normal}%
                ({SCAVENGE_STAMINA_COSTS.normal}), amber{" "}
                {GAMEPLAY_CONFIG.scavenging.challengeStaminaCostPercent.bonus}%
                ({SCAVENGE_STAMINA_COSTS.bonus}), pale center{" "}
                {GAMEPLAY_CONFIG.scavenging.challengeStaminaCostPercent.perfect}%
                ({SCAVENGE_STAMINA_COSTS.perfect}).
              </li>
              <li>
                Gold gives a normal find. Amber adds 1 item. The pale center
                adds 2 and avoids complications. Clicking outside gold gives
                nothing and costs the full miss amount.
              </li>
              <li>
                Landmark events repeat every{" "}
                {GAMEPLAY_CONFIG.worldEvents.cycleDurationMs / 60_000} minutes
                and last{" "}
                {GAMEPLAY_CONFIG.worldEvents.activeDurationMs / 1_000} seconds.
                Search the marked location for its bonus supply. A successful
                search plus the listed support item completes the optional
                crew task for +{GAMEPLAY_CONFIG.worldEvents.taskEscapeBonus}%
                escape chance.
              </li>
            </ul>
          </section>

          <section
            className={`${styles.howToPlaySection} ${styles.howToPlayLocationGuide}`}
          >
            <h3>Scout the island</h3>
            <p className={styles.howToPlayLocationHint}>
              Search finds are listed from most likely to least likely; the
              last few may take a bit of luck. Bring a fishing rod to
              freshwater and water-side spots.
            </p>
            <div className={styles.howToPlayTableScroller}>
              <table
                aria-label="Possible search and fishing finds at each island location"
                className={styles.howToPlayLootTable}
              >
                <thead>
                  <tr>
                    <th scope="col">Location</th>
                    <th scope="col">Search</th>
                    <th scope="col">Fishing</th>
                  </tr>
                </thead>
                <tbody>
                  {ISLAND_LOCATIONS.map((location) => {
                    const canFish = location.features.some(
                      (feature) =>
                        feature === "water" || feature === "freshwater",
                    );

                    return (
                      <tr key={location.id}>
                        <th scope="row">{location.name}</th>
                        <td>
                          {describeWeightedLoot(
                            LOCATION_SEARCH_LOOT[location.id],
                          )}
                        </td>
                        <td>
                          {canFish
                            ? describeWeightedLoot(FISHING_LOOT)
                            : "Not available"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className={styles.howToPlaySection}>
            <h3>Stay alive</h3>
            <ul>
              <li>
                You have {SURVIVAL_CONFIG.maxHealth} hearts. Below{" "}
                {EXHAUSTION_STAMINA_THRESHOLD} stamina, you lose{" "}
                {SURVIVAL_CONFIG.exhaustionDamage} heart every{" "}
                {SURVIVAL_CONFIG.exhaustionDamageIntervalMs / 1_000} seconds.
                Eat food to recover stamina; if you run out, you respawn with
                full stamina.
              </li>
              <li>
                Death drops your carried items at your location. You respawn
                after {SURVIVAL_CONFIG.respawnDelayMs / 1_000} seconds with 1
                heart and full stamina.
              </li>
              <li>
                Eat coconuts for +{SURVIVAL_CONFIG.food.coconut.stamina} stamina.
                Cook fresh fish with 1 driftwood; cooked fish restores +
                {SURVIVAL_CONFIG.food.cooked_fish.stamina} stamina and +
                {SURVIVAL_CONFIG.food.cooked_fish.health} heart.
              </li>
            </ul>
          </section>

          <section className={styles.howToPlaySection}>
            <h3>Fish and craft</h3>
            <ul>
              <li>
                Craft a fishing rod with 2 sticks and 3 vine fibers in Pack →
                Recipes. Use it at water-side locations.
              </li>
              <li>
                Craft tools, food, and boat materials from Pack → Recipes.
                Select an item to eat, drop, or contribute to a crew objective.
                When another player is with you, give them one item or the full
                stack from your pack.
              </li>
              <li>
                Use chat quick signals to share your location, scouting target,
                or the material the crew needs next.
              </li>
            </ul>
          </section>

          <section className={styles.howToPlaySection}>
            <h3>Build and escape</h3>
            <ul>
              <li>
                Install a hull in the shared Boat builder to enable launch
                voting. Steering, propulsion, and safety parts improve the
                boat.
              </li>
              <li>
                Every connected player must vote to launch. Offline players do
                not block the launch.
              </li>
              <li>
                Two optional crew objectives are chosen for each round. Search
                each marked landmark successfully, then contribute its listed
                materials; completing one adds{" "}
                {GAMEPLAY_CONFIG.crewObjectives.escapeBonus}% escape chance.
              </li>
              <li>
                The shared rescue beacon needs 3 driftwood, 2 rope, and 1 shell.
                Completing it adds 8% to the crew&apos;s escape chance.
              </li>
            </ul>
          </section>
        </div>

        <footer className={styles.howToPlayFooter}>
          <button
            className={styles.howToPlayDone}
            onClick={onClose}
            ref={footerCloseButtonRef}
            type="button"
          >
            Close guide
          </button>
        </footer>
      </section>
    </motion.div>
  );
}

function describeWeightedLoot(loot: readonly WeightedLoot[]): string {
  const sortedLoot = [...loot].sort(
    (first, second) => second.weight - first.weight,
  );
  const strongestFind = sortedLoot[0];
  if (!strongestFind) {
    throw new Error("Location loot must include at least one item.");
  }

  const likelyFinds = sortedLoot.filter(
    (entry) => entry.weight >= strongestFind.weight * 0.25,
  );
  const luckyFinds = sortedLoot.filter(
    (entry) => entry.weight < strongestFind.weight * 0.25,
  );
  const likelyNames = likelyFinds.map(
    (entry) => INVENTORY_ITEMS[entry.itemId].name,
  );
  const luckyNames = luckyFinds.map(
    (entry) => INVENTORY_ITEMS[entry.itemId].name,
  );

  return luckyNames.length > 0
    ? `${likelyNames.join(", ")}, and maybe ${luckyNames.join(", ")}`
    : likelyNames.join(", ");
}

const LAUNCH_CUTSCENE_DURATION_MS = 8_500;
const LAUNCH_CUTSCENE_COPY: Record<
  LaunchOutcome,
  { title: string; line: string }
> = {
  safe_escape: {
    title: "A NEW HORIZON",
    line: "A clean wind catches the rigging as the island falls behind.",
  },
  costly_escape: {
    title: "THROUGH THE BREAKERS",
    line: "The crew holds the patched vessel together through heavy seas.",
  },
  failed_escape: {
    title: "THE SEA TURNS",
    line: "A punishing swell breaks over the boat. The crew stays together.",
  },
};

function LaunchCutscene({
  boat,
  outcome,
  players,
  reducedMotion,
  seed,
}: {
  boat: BoatState;
  outcome: LaunchOutcome;
  players: RoomPlayer[];
  reducedMotion: boolean;
  seed: number;
}) {
  const [isOpen, setIsOpen] = useState(true);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const skipButtonRef = useRef<HTMLButtonElement>(null);
  const playersRef = useRef(players);
  const copy = LAUNCH_CUTSCENE_COPY[outcome];

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const timer = window.setTimeout(
      () => setIsOpen(false),
      LAUNCH_CUTSCENE_DURATION_MS,
    );
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  useEffect(() => {
    playersRef.current = players;
  }, [players]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const canvas = canvasRef.current;
    if (canvas === null) {
      return;
    }
    const context = canvas.getContext("2d");
    if (context === null) {
      return;
    }
    const drawingContext: CanvasRenderingContext2D = context;
    let frameId = 0;
    let startedAt: number | null = null;
    let width = 0;
    let height = 0;
    let pixelRatio = 1;

    function renderFrame(now: number): void {
      if (startedAt === null) {
        startedAt = now;
      }
      const elapsed = Math.min(now - startedAt, LAUNCH_CUTSCENE_DURATION_MS);
      drawingContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      drawingContext.clearRect(0, 0, width, height);
      drawLaunchWaves(
        drawingContext,
        width,
        height,
        elapsed,
        outcome,
        seed,
      );
      drawLaunchBoat(
        drawingContext,
        width,
        height,
        boat,
        playersRef.current,
        reducedMotion ? 4_000 : elapsed,
        outcome,
      );
      drawLaunchCaption(drawingContext, width, height, copy);
      if (!reducedMotion && elapsed < LAUNCH_CUTSCENE_DURATION_MS) {
        frameId = window.requestAnimationFrame(renderFrame);
      }
    }

    const resizeObserver = new ResizeObserver(([entry]) => {
      if (!entry) {
        return;
      }
      width = entry.contentRect.width;
      height = entry.contentRect.height;
      pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * pixelRatio);
      canvas.height = Math.round(height * pixelRatio);
      if (reducedMotion) {
        renderFrame(startedAt ?? performance.now());
      }
    });
    resizeObserver.observe(canvas);
    frameId = window.requestAnimationFrame(renderFrame);
    return () => {
      resizeObserver.disconnect();
      window.cancelAnimationFrame(frameId);
    };
  }, [boat, copy, isOpen, outcome, reducedMotion, seed]);

  if (!isOpen) {
    return null;
  }

  return (
    <motion.div
      animate={{ opacity: 1 }}
      aria-describedby="launch-cutscene-line"
      aria-labelledby="launch-cutscene-label"
      aria-modal="true"
      className={styles.launchCutscene}
      data-outcome={outcome}
      initial={reducedMotion ? false : { opacity: 0 }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          setIsOpen(false);
        } else if (event.key === "Tab") {
          event.preventDefault();
          skipButtonRef.current?.focus();
        }
      }}
      role="dialog"
      transition={{ duration: reducedMotion ? 0 : 0.45 }}
    >
      <canvas
        aria-label={`${copy.title}. ${copy.line}`}
        className={styles.launchCanvas}
        ref={canvasRef}
        role="img"
      />
      <span className={styles.cutsceneScreenReaderText} id="launch-cutscene-label">
        {copy.title}
      </span>
      <p
        aria-atomic="true"
        aria-live="polite"
        className={styles.cutsceneScreenReaderText}
        id="launch-cutscene-line"
      >
        {copy.line}
      </p>
      <button
        autoFocus
        className={styles.cutsceneSkip}
        onClick={() => setIsOpen(false)}
        ref={skipButtonRef}
        type="button"
      >
        Skip
      </button>
    </motion.div>
  );
}

function drawLaunchWaves(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  elapsed: number,
  outcome: LaunchOutcome,
  seed: number,
): void {
  const progress = clamp(elapsed / LAUNCH_CUTSCENE_DURATION_MS, 0, 1);
  const sky = context.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, outcome === "failed_escape" ? "#536d79" : "#7dc3c1");
  sky.addColorStop(0.55, outcome === "failed_escape" ? "#a4a493" : "#e4d5a5");
  context.fillStyle = sky;
  context.fillRect(0, 0, width, height);

  const horizon = height * 0.54;
  const sea = context.createLinearGradient(0, horizon, 0, height);
  sea.addColorStop(0, "#4b8e8d");
  sea.addColorStop(1, "#1a5566");
  context.fillStyle = sea;
  context.fillRect(0, horizon, width, height - horizon);

  const painting = getIslandPainting(seed);
  const paintingScale = Math.min(
    (width * 0.78) / painting.width,
    (height * 0.7) / painting.height,
  );
  const paintingWidth = painting.width * paintingScale;
  const paintingHeight = painting.height * paintingScale;
  context.drawImage(
    painting,
    -paintingWidth * 0.47 - progress * width * 0.16,
    horizon - paintingHeight * 0.63,
    paintingWidth,
    paintingHeight,
  );

  context.save();
  for (let row = 0; row < 13; row += 1) {
    const baseY = horizon + height * (0.035 + row * 0.039);
    context.beginPath();
    for (let x = -24; x <= width + 24; x += 16) {
      const y =
        baseY +
        Math.sin(x * 0.009 + elapsed * 0.0014 + row * 0.8) *
        (outcome === "failed_escape" ? 9 : 5);
      if (x === -24) {
        context.moveTo(x, y);
      } else {
        context.lineTo(x, y);
      }
    }
    context.strokeStyle =
      row % 3 === 0
        ? "rgba(220, 237, 211, 0.4)"
        : "rgba(45, 98, 103, 0.3)";
    context.lineWidth = row % 3 === 0 ? 2 : 1;
    context.stroke();
  }
  context.restore();
}

function drawLaunchCaption(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  copy: { title: string; line: string },
): void {
  const shade = context.createLinearGradient(0, 0, width * 0.8, 0);
  shade.addColorStop(0, "rgba(21, 54, 57, 0.45)");
  shade.addColorStop(1, "rgba(21, 54, 57, 0)");
  context.fillStyle = shade;
  context.fillRect(0, 0, width * 0.8, height * 0.4);
  const fontSize = clamp(width * 0.024, 17, 26);
  context.save();
  context.fillStyle = "#fff8df";
  context.textBaseline = "top";
  context.shadowColor = "rgba(18, 39, 39, 0.82)";
  context.shadowBlur = 7;
  context.shadowOffsetY = 2;
  context.font = `900 ${Math.round(fontSize * 0.88)}px "Trebuchet MS", Arial, sans-serif`;
  context.fillText(copy.title, width * 0.075, height * 0.14);
  context.font = `700 ${Math.round(fontSize)}px "Trebuchet MS", Arial, sans-serif`;
  wrapCanvasText(context, copy.line, width * 0.58).forEach((line, index) => {
    context.fillText(line, width * 0.075, height * 0.2 + index * fontSize * 1.35);
  });
  context.restore();
}

function drawLaunchBoat(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  boat: BoatState,
  players: RoomPlayer[],
  elapsed: number,
  outcome: LaunchOutcome,
): void {
  const progress = clamp(elapsed / LAUNCH_CUTSCENE_DURATION_MS, 0, 1);
  const scale = clamp(Math.min(width / 850, height / 560), 0.42, 1.35);
  const failed = outcome === "failed_escape";
  const x = width * (0.2 + progress * (failed ? 0.23 : 0.58));
  const y = height * 0.7 + Math.sin(elapsed * 0.0018) * (failed ? 10 : 5);
  const lurch =
    failed && progress > 0.68
      ? Math.sin((progress - 0.68) * 18) * (progress - 0.68) * 2.5
      : 0;

  context.save();
  context.translate(x, y);
  context.scale(scale, scale);
  context.rotate(lurch);
  context.fillStyle = "rgba(18, 54, 60, 0.32)";
  context.beginPath();
  context.ellipse(0, 91, 310, 24, 0, 0, Math.PI * 2);
  context.fill();

  const hullRecipe = boat.components.hull?.recipeId;
  const steeringRecipe = boat.components.steering?.recipeId;
  const propulsionRecipe = boat.components.propulsion?.recipeId;
  const safetyRecipe = boat.components.safety?.recipeId;

  if (safetyRecipe === "outrigger_safety" || safetyRecipe === "storm_bracing") {
    context.strokeStyle = "#79583c";
    context.lineWidth = 13;
    context.beginPath();
    context.moveTo(-92, -6);
    context.lineTo(-335, -26);
    context.moveTo(92, -6);
    context.lineTo(335, -26);
    context.stroke();
    drawLaunchLog(context, -365, -26, 78, "#8c6743");
    drawLaunchLog(context, 365, -26, 78, "#8c6743");
  }

  if (hullRecipe === "log_raft" || !hullRecipe) {
    for (let row = 0; row < 5; row += 1) {
      drawLaunchLog(
        context,
        row % 2 === 0 ? 0 : 8,
        27 + row * 12,
        490 - (row % 2) * 16,
        row % 2 === 0 ? "#9a6840" : "#805333",
      );
    }
    context.fillStyle = "#b7814c";
    context.fillRect(-190, 8, 380, 11);
  } else {
    const hullGradient = context.createLinearGradient(0, -30, 0, 69);
    hullGradient.addColorStop(0, "#c58d56");
    hullGradient.addColorStop(0.52, "#91603d");
    hullGradient.addColorStop(1, "#5e4435");
    context.beginPath();
    context.moveTo(-260, -18);
    context.lineTo(258, -18);
    context.lineTo(205, 38);
    context.quadraticCurveTo(0, 104, -208, 38);
    context.closePath();
    context.fillStyle = hullGradient;
    context.fill();
    context.strokeStyle = "#493a31";
    context.lineWidth = 8;
    context.stroke();
    for (let board = -2; board <= 2; board += 1) {
      context.beginPath();
      context.moveTo(-222, board * 10);
      context.quadraticCurveTo(0, board * 12 + 37, 220, board * 10);
      context.strokeStyle = "rgba(238, 190, 126, 0.55)";
      context.lineWidth = 3;
      context.stroke();
    }
    if (hullRecipe === "keel_hull" || hullRecipe === "reinforced_hull") {
      context.beginPath();
      context.moveTo(-118, 54);
      context.lineTo(0, 84);
      context.lineTo(150, 51);
      context.strokeStyle = "#4a3e34";
      context.lineWidth = hullRecipe === "reinforced_hull" ? 15 : 10;
      context.stroke();
      for (let bolt = -190; bolt <= 190; bolt += 38) {
        context.beginPath();
        context.arc(bolt, 4, 3.5, 0, Math.PI * 2);
        context.fillStyle = "#d4b37b";
        context.fill();
      }
    }
  }

  context.fillStyle = "#c18a51";
  context.fillRect(-174, -29, 348, 13);
  for (let board = -130; board <= 130; board += 43) {
    context.beginPath();
    context.moveTo(board, -27);
    context.lineTo(board + 28, -18);
    context.strokeStyle = "rgba(76, 52, 36, 0.65)";
    context.lineWidth = 2;
    context.stroke();
  }

  if (propulsionRecipe === "patched_sail" || propulsionRecipe === "reefed_sail") {
    context.strokeStyle = "#4d3e31";
    context.lineWidth = 10;
    context.beginPath();
    context.moveTo(-5, -28);
    context.lineTo(-5, -266);
    context.stroke();
    context.beginPath();
    context.moveTo(0, -246);
    context.lineTo(142, -76);
    context.lineTo(0, -60);
    context.closePath();
    context.fillStyle = "#e7d8b8";
    context.fill();
    context.strokeStyle = "#f5e8ce";
    context.lineWidth = 4;
    context.stroke();
    if (propulsionRecipe === "reefed_sail") {
      for (let stripe = 0; stripe < 3; stripe += 1) {
        const stripeY = -204 + stripe * 42;
        context.beginPath();
        context.moveTo(17, stripeY);
        context.lineTo(106 - stripe * 19, stripeY + 27);
        context.strokeStyle = "#c28b56";
        context.lineWidth = 5;
        context.stroke();
      }
    } else {
      context.beginPath();
      context.moveTo(36, -204);
      context.lineTo(83, -148);
      context.lineTo(53, -143);
      context.closePath();
      context.fillStyle = "#ad7651";
      context.fill();
    }
    context.strokeStyle = "#7a6045";
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(-5, -245);
    context.lineTo(142, -76);
    context.stroke();
  } else if (propulsionRecipe === "motor_propulsion") {
    context.fillStyle = "#465458";
    context.fillRect(194, -59, 49, 64);
    context.fillStyle = "#b2b8ab";
    context.fillRect(202, -52, 33, 22);
    context.fillStyle = "#2d4144";
    context.fillRect(212, 4, 15, 55);
    context.strokeStyle = "#33494b";
    context.lineWidth = 6;
    context.beginPath();
    context.moveTo(219, 55);
    context.lineTo(203, 70);
    context.moveTo(219, 55);
    context.lineTo(235, 70);
    context.stroke();
  } else if (
    propulsionRecipe === "oar_propulsion" ||
    propulsionRecipe === "twin_oar_propulsion"
  ) {
    const oarYPositions =
      propulsionRecipe === "twin_oar_propulsion" ? [-7, 37] : [15];
    for (const oarY of oarYPositions) {
      context.save();
      context.translate(18, oarY);
      context.rotate(-0.2);
      context.strokeStyle = "#bd8a52";
      context.lineWidth = 8;
      context.beginPath();
      context.moveTo(-45, -2);
      context.lineTo(212, -2);
      context.stroke();
      context.fillStyle = "#d1a26d";
      context.beginPath();
      context.ellipse(222, -2, 22, 9, 0, 0, Math.PI * 2);
      context.fill();
      context.restore();
    }
  }

  if (
    steeringRecipe === "rudder_steering" ||
    steeringRecipe === "braced_rudder" ||
    steeringRecipe === "compass_steering"
  ) {
    context.fillStyle = "#7a5137";
    context.beginPath();
    context.moveTo(238, -9);
    context.lineTo(279, 9);
    context.lineTo(263, 79);
    context.lineTo(240, 56);
    context.closePath();
    context.fill();
    if (steeringRecipe === "braced_rudder") {
      context.strokeStyle = "#493c33";
      context.lineWidth = 8;
      context.beginPath();
      context.moveTo(219, -5);
      context.lineTo(253, 47);
      context.stroke();
    }
    if (steeringRecipe === "compass_steering") {
      context.beginPath();
      context.arc(-116, -41, 15, 0, Math.PI * 2);
      context.fillStyle = "#d9c38b";
      context.fill();
      context.strokeStyle = "#594a36";
      context.lineWidth = 3;
      context.stroke();
      context.beginPath();
      context.moveTo(-116, -52);
      context.lineTo(-112, -38);
      context.lineTo(-122, -41);
      context.closePath();
      context.fillStyle = "#a34f3a";
      context.fill();
    }
  } else if (steeringRecipe === "paddle_steering") {
    context.strokeStyle = "#9d7045";
    context.lineWidth = 10;
    context.beginPath();
    context.moveTo(195, -34);
    context.lineTo(289, 46);
    context.stroke();
    context.fillStyle = "#c0915d";
    context.beginPath();
    context.ellipse(299, 54, 27, 11, 0.7, 0, Math.PI * 2);
    context.fill();
  }

  if (
    safetyRecipe === "lifeline_safety" ||
    safetyRecipe === "storm_bracing"
  ) {
    context.strokeStyle = "#d5b577";
    context.lineWidth = 4;
    context.beginPath();
    context.moveTo(-168, -44);
    context.quadraticCurveTo(0, -67, 175, -43);
    context.stroke();
    for (let post = -150; post <= 150; post += 50) {
      context.beginPath();
      context.moveTo(post, -30);
      context.lineTo(post, -49);
      context.stroke();
    }
  }

  const portraitSize = clamp(44 - Math.max(0, players.length - 1) * 5, 32, 44);
  const portraitGap = portraitSize + 8;
  const firstPortraitX = -((players.length - 1) * portraitGap) / 2;
  players.forEach((player, index) => {
    drawAvatarLogo(
      context,
      firstPortraitX + index * portraitGap,
      -57,
      portraitSize,
      player.avatar,
      player.skinTone,
    );
  });
  context.restore();
}

function drawLaunchLog(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  color: string,
): void {
  context.save();
  context.fillStyle = color;
  context.beginPath();
  context.ellipse(x, y, width / 2, 11, 0, 0, Math.PI * 2);
  context.fill();
  context.strokeStyle = "rgba(65, 47, 34, 0.7)";
  context.lineWidth = 3;
  context.stroke();
  context.beginPath();
  context.ellipse(x - width / 2 + 5, y, 7, 8, 0, 0, Math.PI * 2);
  context.fillStyle = "#d0a06a";
  context.fill();
  context.restore();
}

function getInventorySlotLabel(
  slot: InventorySlot,
  slotIndex: number,
): string {
  return slot
    ? `${getInventoryItemName(slot)} x${slot.quantity}, slot ${slotIndex + 1}`
    : `Empty inventory slot ${slotIndex + 1}`;
}

function canCraftInventoryRecipe(
  inventory: PlayerInventory | null,
  recipe: InventoryRecipe,
): boolean {
  if (!inventory) {
    return false;
  }

  const consumed = consumeInventoryItems(inventory, recipe.ingredients);
  return (
    consumed !== null &&
    addInventoryItems(
      consumed,
      recipe.result.itemId,
      recipe.result.quantity,
    ).remaining === 0
  );
}

function getInventoryItemName(slot: InventorySlot): string {
  return slot ? INVENTORY_ITEMS[slot.itemId].name : "empty slot";
}

function getInventorySlotTitle(slot: InventorySlot): string {
  return slot
    ? `${getInventoryItemName(slot)} x${slot.quantity} (${INVENTORY_RARITIES[INVENTORY_ITEMS[slot.itemId].rarity].label})`
    : "Empty inventory slot";
}

function InventoryIcon({ itemId }: { itemId: InventoryItemId }) {
  return (
    <Image
      aria-hidden="true"
      alt=""
      className={styles.inventoryItemIcon}
      draggable={false}
      height={128}
      src={`/items/${INVENTORY_ITEMS[itemId].icon}.png`}
      width={128}
    />
  );
}

function getIslandPainting(layoutSeed: number): HTMLCanvasElement {
  if (
    cachedIslandPainting &&
    cachedIslandPaintingSeed === layoutSeed
  ) {
    return cachedIslandPainting;
  }

  const noiseOffset = getLayoutNoiseOffset(layoutSeed);
  const texture = document.createElement("canvas");
  texture.width = TEXTURE_WIDTH;
  texture.height = TEXTURE_HEIGHT;
  const textureContext = texture.getContext("2d", { willReadFrequently: true });
  if (!textureContext) {
    throw new Error("Could not create the island terrain texture.");
  }

  const pixels = textureContext.createImageData(TEXTURE_WIDTH, TEXTURE_HEIGHT);
  for (let y = 0; y < TEXTURE_HEIGHT; y += 1) {
    for (let x = 0; x < TEXTURE_WIDTH; x += 1) {
      const worldX = x * (MAP_WIDTH / TEXTURE_WIDTH);
      const worldY = y * (MAP_HEIGHT / TEXTURE_HEIGHT);
      const noiseX = worldX + noiseOffset.x;
      const noiseY = worldY + noiseOffset.y;
      const broadNoise = valueNoise(noiseX * 0.0025, noiseY * 0.0028);
      const shoreNoise = valueNoise(noiseX * 0.009, noiseY * 0.011);
      const detailNoise = valueNoise(noiseX * 0.043, noiseY * 0.043);
      const biomeNoise = valueNoise(noiseX * 0.0038, noiseY * 0.0043);
      const edge = islandField(
        worldX,
        worldY,
        broadNoise,
        shoreNoise,
        detailNoise,
        layoutSeed,
      );
      const grain = (hashNoise(x + layoutSeed, y - layoutSeed) - 0.5) * 5;
      let color: readonly [number, number, number];

      if (edge < 0) {
        const depth = clamp(-edge / 0.36, 0, 1);
        const wave = Math.sin(worldX * 0.018 + worldY * 0.009) * 4;
        color = mixColor([66, 145, 143], [23, 63, 78], depth);
        color = addColor(color, grain + wave);
      } else if (edge < 0.045) {
        const sandVariation = detailNoise > 0.54 ? 10 : -7;
        color = addColor([203, 184, 132], grain + sandVariation);
      } else {
        const peakOne = gaussian(
          worldX,
          worldY,
          1300 + noiseOffset.x * 0.32,
          660 + noiseOffset.y * 0.32,
          245,
          175,
        );
        const peakTwo = gaussian(
          worldX,
          worldY,
          1030 - noiseOffset.x * 0.22,
          805 + noiseOffset.y * 0.24,
          155,
          125,
        );
        const peakThree = gaussian(
          worldX,
          worldY,
          1545 + noiseOffset.x * 0.2,
          800 - noiseOffset.y * 0.28,
          205,
          140,
        );
        const ridge = clamp(
          peakOne * 0.62 + peakTwo * 0.48 + peakThree * 0.34,
          0,
          1,
        );
        const terrainNoise =
          (broadNoise - 0.5) * 0.13 + (shoreNoise - 0.5) * 0.06;
        const height = clamp(ridge + terrainNoise, 0, 1);
        const vegetation = mixColor(
          [42, 79, 55],
          [119, 137, 82],
          smoothstep(0.2, 0.82, biomeNoise),
        );
        const rock = mixColor(
          [115, 119, 89],
          [167, 153, 119],
          smoothstep(0.55, 0.94, height),
        );
        color = mixColor(
          vegetation,
          rock,
          smoothstep(0.44, 0.8, height) * 0.76,
        );
        if (height > 0.76) {
          color = mixColor(color, [197, 184, 153], smoothstep(0.76, 0.98, height));
        }
        color = addColor(color, grain);
      }

      const index = (y * TEXTURE_WIDTH + x) * 4;
      pixels.data[index] = color[0];
      pixels.data[index + 1] = color[1];
      pixels.data[index + 2] = color[2];
      pixels.data[index + 3] =
        edge < -0.16
          ? 0
          : edge < -0.025
            ? Math.round(smoothstep(-0.16, -0.025, edge) * 255)
            : 255;
    }
  }
  textureContext.putImageData(pixels, 0, 0);

  const painting = document.createElement("canvas");
  painting.width = MAP_WIDTH;
  painting.height = MAP_HEIGHT;
  const context = painting.getContext("2d");
  if (!context) {
    throw new Error("Could not create the island painting.");
  }
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(texture, 0, 0, MAP_WIDTH, MAP_HEIGHT);
  paintShoreline(context, layoutSeed);
  paintMountains(context, layoutSeed);
  paintRockOutcrops(context, layoutSeed);
  paintForest(context, layoutSeed);
  paintShrubs(context, layoutSeed);
  paintCaves(context, layoutSeed);

  cachedIslandPainting = painting;
  cachedIslandPaintingSeed = layoutSeed;
  return painting;
}

function islandField(
  x: number,
  y: number,
  broadNoise: number,
  shoreNoise: number,
  detailNoise: number,
  layoutSeed = 0,
): number {
  const variation = getLayoutNoiseOffset(layoutSeed);
  const warpedX = x + (broadNoise - 0.5) * 95;
  const warpedY = y + (shoreNoise - 0.5) * 80;
  const dx =
    (warpedX - MAP_WIDTH / 2) / (910 + variation.x * 0.08);
  const dy =
    (warpedY - MAP_HEIGHT / 2) / (585 + variation.y * 0.08);
  const headlands =
    gaussian(
      x,
      y,
      620 + variation.x * 0.28,
      750 + variation.y * 0.28,
      250,
      220,
    ) *
    0.14 +
    gaussian(
      x,
      y,
      1760 - variation.x * 0.24,
      970 + variation.y * 0.24,
      220,
      260,
    ) *
    0.12 +
    gaussian(
      x,
      y,
      1270 + variation.x * 0.2,
      1320 - variation.y * 0.2,
      300,
      160,
    ) *
    0.09;
  const coves =
    gaussian(
      x,
      y,
      1810 + variation.x * 0.24,
      1100 - variation.y * 0.24,
      220,
      180,
    ) *
    0.26 +
    gaussian(
      x,
      y,
      820 - variation.x * 0.2,
      1160 + variation.y * 0.2,
      180,
      160,
    ) *
    0.13;
  return (
    1 -
    Math.sqrt(dx * dx + dy * dy) +
    (shoreNoise - 0.5) * 0.085 +
    (detailNoise - 0.5) * 0.04 -
    coves +
    headlands
  );
}

function getLayoutNoiseOffset(seed: number): { x: number; y: number } {
  const value = seed >>> 0;
  return {
    x: ((value & 0xff) / 255 - 0.5) * 170,
    y: (((value >>> 8) & 0xff) / 255 - 0.5) * 130,
  };
}

function drawInfiniteWater(
  context: CanvasRenderingContext2D,
  pattern: CanvasPattern,
  viewportWidth: number,
  viewportHeight: number,
  camera: Camera,
  timestamp: number,
): void {
  const viewWidth = viewportWidth / camera.zoom;
  const viewHeight = viewportHeight / camera.zoom;
  const left = camera.x - viewWidth / 2 - WATER_TILE_SIZE;
  const top = camera.y - viewHeight / 2 - WATER_TILE_SIZE;
  const driftX = ((timestamp / 1000) * 12) % WATER_TILE_SIZE;
  const driftY = ((timestamp / 1000) * 4) % WATER_TILE_SIZE;

  context.save();
  context.translate(driftX, driftY);
  context.fillStyle = pattern;
  context.fillRect(
    left - driftX,
    top - driftY,
    viewWidth + WATER_TILE_SIZE * 2,
    viewHeight + WATER_TILE_SIZE * 2,
  );
  context.restore();
}

function createWaterPattern(context: CanvasRenderingContext2D): CanvasPattern {
  if (!cachedWaterTile) {
    const tile = document.createElement("canvas");
    tile.width = WATER_TILE_SIZE;
    tile.height = WATER_TILE_SIZE;
    const tileContext = tile.getContext("2d");
    if (!tileContext) {
      throw new Error("Could not create the animated water texture.");
    }

    const random = randomGenerator(9341);
    tileContext.lineCap = "round";
    for (let index = 0; index < 720; index += 1) {
      const x = random() * WATER_TILE_SIZE;
      const y = random() * WATER_TILE_SIZE;
      const length = 18 + random() * 100;
      const bend = (random() - 0.5) * 14;
      tileContext.globalAlpha = 0.045 + random() * 0.1;
      tileContext.strokeStyle =
        random() > 0.52 ? "#c5e0d0" : "#0d3d4d";
      tileContext.lineWidth = 1 + random() * 2.4;

      for (const wrapX of [-WATER_TILE_SIZE, 0, WATER_TILE_SIZE]) {
        for (const wrapY of [-WATER_TILE_SIZE, 0, WATER_TILE_SIZE]) {
          tileContext.beginPath();
          tileContext.moveTo(x + wrapX, y + wrapY);
          tileContext.quadraticCurveTo(
            x + wrapX + length * 0.48,
            y + wrapY + bend,
            x + wrapX + length,
            y + wrapY + bend * 0.45,
          );
          tileContext.stroke();
        }
      }
    }
    cachedWaterTile = tile;
  }

  const pattern = context.createPattern(cachedWaterTile, "repeat");
  if (!pattern) {
    throw new Error("Could not create the infinite water pattern.");
  }
  return pattern;
}

function paintShoreline(
  context: CanvasRenderingContext2D,
  layoutSeed: number,
): void {
  const random = randomGenerator(2187 ^ layoutSeed);
  context.save();
  context.lineCap = "round";
  for (const point of getShorelinePoints(layoutSeed)) {
    const { angle, x, y } = point;
    const size = 2 + random() * 10;

    context.globalAlpha = 0.08 + random() * 0.28;
    context.strokeStyle = random() > 0.25 ? "#f5edcf" : "#fff8e6";
    context.lineWidth = 1 + random() * 2.2;
    context.beginPath();
    context.moveTo(x, y);
    context.quadraticCurveTo(
      x + Math.cos(angle + 1.1) * size,
      y + Math.sin(angle + 1.1) * size,
      x + Math.cos(angle + 1.7) * size * 1.5,
      y + Math.sin(angle + 1.7) * size * 1.5,
    );
    context.stroke();
  }
  context.restore();
}

function getShorelinePoints(layoutSeed = 0): ShorelinePoint[] {
  if (
    cachedShorelinePoints &&
    cachedShorelineSeed === layoutSeed
  ) {
    return cachedShorelinePoints;
  }

  const random = randomGenerator(2187 ^ layoutSeed);
  const noiseOffset = getLayoutNoiseOffset(layoutSeed);
  const points: ShorelinePoint[] = [];
  for (let index = 0; index < 1150; index += 1) {
    const angle = (index / 1150) * Math.PI * 2 + (random() - 0.5) * 0.004;
    let innerRadius = 0.58;
    let outerRadius = 1.35;
    for (let step = 0; step < 7; step += 1) {
      const radius = (innerRadius + outerRadius) / 2;
      const x = MAP_WIDTH / 2 + Math.cos(angle) * 910 * radius;
      const y = MAP_HEIGHT / 2 + Math.sin(angle) * 585 * radius;
      const edge = islandField(
        x,
        y,
        valueNoise((x + noiseOffset.x) * 0.0025, (y + noiseOffset.y) * 0.0028),
        valueNoise((x + noiseOffset.x) * 0.009, (y + noiseOffset.y) * 0.011),
        valueNoise((x + noiseOffset.x) * 0.043, (y + noiseOffset.y) * 0.043),
        layoutSeed,
      );
      if (edge > 0) {
        innerRadius = radius;
      } else {
        outerRadius = radius;
      }
    }

    const radius = (innerRadius + outerRadius) / 2;
    const x = MAP_WIDTH / 2 + Math.cos(angle) * 910 * radius;
    const y = MAP_HEIGHT / 2 + Math.sin(angle) * 585 * radius;
    points.push({ x, y, angle });
  }

  cachedShorelinePoints = points;
  cachedShorelineSeed = layoutSeed;
  return points;
}

function paintAnimatedShoreline(
  context: CanvasRenderingContext2D,
  time: number,
  layoutSeed: number,
): void {
  const points = getShorelinePoints(layoutSeed);
  context.save();
  context.lineCap = "round";

  for (let index = 0; index < points.length; index += 3) {
    const point = points[index];
    if (!point) {
      continue;
    }

    const pulse = (Math.sin(time * 1.7 - point.angle * 4) + 1) / 2;
    const outward = 1 + Math.sin(time * 1.1 - point.angle * 3) * 4;
    const x = point.x + Math.cos(point.angle) * outward;
    const y = point.y + Math.sin(point.angle) * outward;
    const length = 4 + pulse * 12;
    const tangentX = -Math.sin(point.angle);
    const tangentY = Math.cos(point.angle);

    context.globalAlpha = 0.06 + pulse * 0.2;
    context.strokeStyle = "#fff8df";
    context.lineWidth = 1.4 + pulse * 2;
    context.beginPath();
    context.moveTo(x - tangentX * length, y - tangentY * length);
    context.quadraticCurveTo(
      x + tangentX * 0.5,
      y + tangentY * 0.5,
      x + tangentX * length,
      y + tangentY * length,
    );
    context.stroke();

    context.globalAlpha = 0.025 + pulse * 0.08;
    context.strokeStyle = "#f4d99e";
    context.lineWidth = 2 + pulse * 2;
    context.beginPath();
    context.moveTo(
      x - Math.cos(point.angle) * 7 - tangentX * length * 0.7,
      y - Math.sin(point.angle) * 7 - tangentY * length * 0.7,
    );
    context.lineTo(
      x - Math.cos(point.angle) * 7 + tangentX * length * 0.7,
      y - Math.sin(point.angle) * 7 + tangentY * length * 0.7,
    );
    context.stroke();
  }
  context.restore();
}

function paintForest(
  context: CanvasRenderingContext2D,
  layoutSeed: number,
): void {
  const random = randomGenerator(4412 ^ layoutSeed);
  const greens = [
    [35, 76, 49],
    [48, 91, 54],
    [67, 105, 61],
    [91, 121, 69],
    [119, 137, 79],
  ] as const;
  context.save();
  for (let cluster = 0; cluster < 175; cluster += 1) {
    const centerX = 330 + random() * 1740;
    const centerY = 280 + random() * 1040;
    const centerEdge = islandFieldAt(centerX, centerY, layoutSeed);
    if (centerEdge < 0.11 || mountainInfluence(centerX, centerY) > 0.35) {
      continue;
    }

    const spreadX = 48 + random() * 76;
    const spreadY = 36 + random() * 64;
    const treeCount = 5 + Math.floor(random() * 7);
    for (let tree = 0; tree < treeCount; tree += 1) {
      const x = centerX + (random() + random() - 1) * spreadX;
      const y = centerY + (random() + random() - 1) * spreadY;
      const edge = islandFieldAt(x, y, layoutSeed);
      if (edge < 0.07 || mountainInfluence(x, y) > 0.38) {
        continue;
      }

      const radius = 9 + random() * 14;
      if (random() < 0.07) {
        paintPalmCanopy(context, x, y, radius, random);
      } else {
        paintBroadleafCanopy(
          context,
          x,
          y,
          radius,
          greens[Math.floor(random() * greens.length)] ?? greens[0],
          random,
        );
      }
    }
  }
  context.restore();
}

function paintBroadleafCanopy(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: readonly [number, number, number],
  random: () => number,
): void {
  context.save();
  context.fillStyle = "rgba(12, 38, 29, 0.2)";
  context.beginPath();
  context.ellipse(
    x + radius * 0.12,
    y + radius * 0.35,
    radius * 1.12,
    radius * 0.8,
    random() * Math.PI,
    0,
    Math.PI * 2,
  );
  context.fill();

  const canopy = context.createRadialGradient(
    x - radius * 0.3,
    y - radius * 0.38,
    radius * 0.08,
    x,
    y,
    radius * 1.15,
  );
  canopy.addColorStop(0, rgba(shadeColor(color, 12), 0.96));
  canopy.addColorStop(0.7, rgba(color, 0.98));
  canopy.addColorStop(1, rgba(shadeColor(color, -19), 0.94));
  context.fillStyle = canopy;
  context.beginPath();
  const crownPoints: Array<{ x: number; y: number }> = [];
  const lobeCount = 11;
  for (let lobe = 0; lobe < lobeCount; lobe += 1) {
    const angle = (lobe / lobeCount) * Math.PI * 2;
    const lobeRadius = radius * (0.78 + random() * 0.3);
    crownPoints.push({
      x: x + Math.cos(angle) * lobeRadius,
      y: y + Math.sin(angle) * lobeRadius * 0.77,
    });
  }
  for (let lobe = 0; lobe < crownPoints.length; lobe += 1) {
    const current = crownPoints[lobe];
    const next = crownPoints[(lobe + 1) % crownPoints.length];
    if (!current || !next) {
      continue;
    }
    const midpointX = (current.x + next.x) / 2;
    const midpointY = (current.y + next.y) / 2;
    if (lobe === 0) {
      context.moveTo(midpointX, midpointY);
    }
    context.quadraticCurveTo(current.x, current.y, midpointX, midpointY);
  }
  context.closePath();
  context.fill();

  for (let leaf = 0; leaf < 5; leaf += 1) {
    const angle = random() * Math.PI * 2;
    const leafRadius = radius * (0.12 + random() * 0.08);
    const leafX = x + Math.cos(angle) * radius * 0.34;
    const leafY = y + Math.sin(angle) * radius * 0.28;
    context.globalAlpha = 0.12 + random() * 0.1;
    context.fillStyle = rgba(
      shadeColor(color, random() > 0.5 ? 20 : -20),
      1,
    );
    context.beginPath();
    context.ellipse(
      leafX,
      leafY,
      leafRadius,
      leafRadius * (0.55 + random() * 0.18),
      angle,
      0,
      Math.PI * 2,
    );
    context.fill();
  }

  context.restore();
}

function paintPalmCanopy(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  random: () => number,
): void {
  context.save();
  context.fillStyle = "rgba(13, 39, 29, 0.28)";
  context.beginPath();
  context.ellipse(x + 2, y + 5, radius * 0.92, radius * 0.72, 0, 0, Math.PI * 2);
  context.fill();
  context.lineCap = "round";

  const frondCount = 7;
  for (let frond = 0; frond < frondCount; frond += 1) {
    const angle = (frond / frondCount) * Math.PI * 2 + random() * 0.18;
    const length = radius * (0.72 + random() * 0.36);
    const endX = x + Math.cos(angle) * length;
    const endY = y + Math.sin(angle) * length * 0.78;
    context.strokeStyle =
      frond % 2 === 0 ? "rgba(78, 111, 58, 0.9)" : "rgba(120, 139, 75, 0.82)";
    context.lineWidth = 1.6 + random() * 1.3;
    context.beginPath();
    context.moveTo(x, y);
    context.quadraticCurveTo(
      x + Math.cos(angle + 0.22) * length * 0.55,
      y + Math.sin(angle + 0.22) * length * 0.42,
      endX,
      endY,
    );
    context.stroke();
    context.strokeStyle = "rgba(176, 173, 112, 0.35)";
    context.lineWidth = 0.6;
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(endX, endY);
    context.stroke();
  }

  context.fillStyle = "#6b5b3e";
  context.beginPath();
  context.ellipse(x, y, 3.2, 2.5, 0, 0, Math.PI * 2);
  context.fill();
  context.restore();
}

function paintMountains(
  context: CanvasRenderingContext2D,
  layoutSeed: number,
): void {
  const variation = getLayoutNoiseOffset(layoutSeed);
  const ranges = [
    {
      x: 1300 + variation.x * 0.2,
      y: 690 + variation.y * 0.2,
      radiusX: 270,
      radiusY: 128,
    },
  ];

  for (const range of ranges) {
    const { x, y, radiusX, radiusY } = range;
    context.save();
    const shadow = context.createRadialGradient(
      x,
      y + radiusY * 0.3,
      radiusY * 0.08,
      x,
      y + radiusY * 0.3,
      radiusX * 1.05,
    );
    shadow.addColorStop(0, "rgba(30, 48, 37, 0.27)");
    shadow.addColorStop(1, "rgba(30, 48, 37, 0)");
    context.fillStyle = shadow;
    context.beginPath();
    context.ellipse(
      x,
      y + radiusY * 0.22,
      radiusX * 1.05,
      radiusY * 0.72,
      0,
      0,
      Math.PI * 2,
    );
    context.fill();

    const rockFace = context.createRadialGradient(
      x - radiusX * 0.28,
      y - radiusY * 0.48,
      radiusY * 0.05,
      x + radiusX * 0.12,
      y + radiusY * 0.12,
      radiusX * 1.2,
    );
    rockFace.addColorStop(0, "#978b6b");
    rockFace.addColorStop(0.36, "#827f64");
    rockFace.addColorStop(0.72, "#6d755d");
    rockFace.addColorStop(1, "#53624f");
    context.fillStyle = rockFace;
    context.globalAlpha = 0.6;
    traceMountainRidge(context, x, y, radiusX, radiusY, 1);
    context.fill();

    paintMountainRidges(context, x, y, radiusX, radiusY);

    for (let contour = 0; contour < 2; contour += 1) {
      const contourScale = 0.76 - contour * 0.24;
      context.globalAlpha = 0.08 - contour * 0.025;
      context.strokeStyle =
        contour % 2 === 0 ? "#d2c49f" : "#495a48";
      context.lineWidth = 1.6 - contour * 0.35;
      traceMountainRidge(
        context,
        x - radiusX * 0.04 * contour,
        y + radiusY * 0.08 * contour,
        radiusX,
        radiusY,
        contourScale,
      );
      context.stroke();
    }

    context.globalAlpha = 0.14;
    context.fillStyle = "#34483c";
    context.beginPath();
    context.moveTo(x - radiusX * 0.84, y + radiusY * 0.5);
    context.bezierCurveTo(
      x - radiusX * 0.38,
      y + radiusY * 0.14,
      x + radiusX * 0.24,
      y + radiusY * 0.68,
      x + radiusX * 0.93,
      y + radiusY * 0.22,
    );
    context.quadraticCurveTo(
      x + radiusX * 0.65,
      y + radiusY * 0.94,
      x + radiusX * 0.06,
      y + radiusY * 0.88,
    );
    context.quadraticCurveTo(
      x - radiusX * 0.58,
      y + radiusY * 0.9,
      x - radiusX * 0.84,
      y + radiusY * 0.5,
    );
    context.fill();
    context.restore();
  }
}

function paintMountainRidges(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  radiusX: number,
  radiusY: number,
): void {
  context.save();
  context.lineCap = "round";
  context.lineJoin = "round";

  context.globalAlpha = 0.2;
  context.strokeStyle = "#d4c6a4";
  context.lineWidth = 7;
  context.beginPath();
  context.moveTo(x - radiusX * 0.78, y + radiusY * 0.14);
  context.bezierCurveTo(
    x - radiusX * 0.56,
    y - radiusY * 0.02,
    x - radiusX * 0.52,
    y - radiusY * 0.48,
    x - radiusX * 0.34,
    y - radiusY * 0.54,
  );
  context.bezierCurveTo(
    x - radiusX * 0.12,
    y - radiusY * 0.62,
    x - radiusX * 0.12,
    y - radiusY * 0.92,
    x + radiusX * 0.08,
    y - radiusY * 0.82,
  );
  context.bezierCurveTo(
    x + radiusX * 0.29,
    y - radiusY * 0.68,
    x + radiusX * 0.24,
    y - radiusY * 0.24,
    x + radiusX * 0.44,
    y - radiusY * 0.34,
  );
  context.bezierCurveTo(
    x + radiusX * 0.63,
    y - radiusY * 0.43,
    x + radiusX * 0.68,
    y - radiusY * 0.08,
    x + radiusX * 0.83,
    y + radiusY * 0.04,
  );
  context.stroke();

  context.globalAlpha = 0.14;
  context.strokeStyle = "#38463d";
  context.lineWidth = 9;
  context.beginPath();
  context.moveTo(x - radiusX * 0.73, y + radiusY * 0.3);
  context.bezierCurveTo(
    x - radiusX * 0.48,
    y + radiusY * 0.16,
    x - radiusX * 0.43,
    y - radiusY * 0.28,
    x - radiusX * 0.27,
    y - radiusY * 0.34,
  );
  context.bezierCurveTo(
    x - radiusX * 0.03,
    y - radiusY * 0.41,
    x - radiusX * 0.04,
    y - radiusY * 0.72,
    x + radiusX * 0.13,
    y - radiusY * 0.63,
  );
  context.bezierCurveTo(
    x + radiusX * 0.36,
    y - radiusY * 0.51,
    x + radiusX * 0.31,
    y - radiusY * 0.08,
    x + radiusX * 0.5,
    y - radiusY * 0.18,
  );
  context.bezierCurveTo(
    x + radiusX * 0.68,
    y - radiusY * 0.27,
    x + radiusX * 0.72,
    y + radiusY * 0.08,
    x + radiusX * 0.87,
    y + radiusY * 0.2,
  );
  context.stroke();
  context.restore();
}

function traceMountainRidge(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  radiusX: number,
  radiusY: number,
  scale: number,
): void {
  context.beginPath();
  context.moveTo(x - radiusX * 0.96 * scale, y + radiusY * 0.1 * scale);
  context.bezierCurveTo(
    x - radiusX * 1.06 * scale,
    y - radiusY * 0.32 * scale,
    x - radiusX * 0.66 * scale,
    y - radiusY * 0.88 * scale,
    x - radiusX * 0.38 * scale,
    y - radiusY * 0.66 * scale,
  );
  context.bezierCurveTo(
    x - radiusX * 0.12 * scale,
    y - radiusY * 1.08 * scale,
    x + radiusX * 0.14 * scale,
    y - radiusY * 0.84 * scale,
    x + radiusX * 0.24 * scale,
    y - radiusY * 0.56 * scale,
  );
  context.bezierCurveTo(
    x + radiusX * 0.5 * scale,
    y - radiusY * 0.98 * scale,
    x + radiusX * 0.88 * scale,
    y - radiusY * 0.7 * scale,
    x + radiusX * 0.82 * scale,
    y - radiusY * 0.25 * scale,
  );
  context.bezierCurveTo(
    x + radiusX * 1.12 * scale,
    y + radiusY * 0.12 * scale,
    x + radiusX * 0.92 * scale,
    y + radiusY * 0.58 * scale,
    x + radiusX * 0.5 * scale,
    y + radiusY * 0.62 * scale,
  );
  context.bezierCurveTo(
    x + radiusX * 0.1 * scale,
    y + radiusY * 1.02 * scale,
    x - radiusX * 0.34 * scale,
    y + radiusY * 0.68 * scale,
    x - radiusX * 0.66 * scale,
    y + radiusY * 0.76 * scale,
  );
  context.bezierCurveTo(
    x - radiusX * 1.08 * scale,
    y + radiusY * 0.6 * scale,
    x - radiusX * 1.16 * scale,
    y + radiusY * 0.28 * scale,
    x - radiusX * 0.96 * scale,
    y + radiusY * 0.1 * scale,
  );
  context.closePath();
}

function paintRockOutcrops(
  context: CanvasRenderingContext2D,
  layoutSeed: number,
): void {
  const random = randomGenerator(8731 ^ layoutSeed);
  const clusters = [
    { x: 1280, y: 705, spreadX: 185, spreadY: 94, count: 34 },
    { x: 1040, y: 828, spreadX: 112, spreadY: 66, count: 18 },
    { x: 1550, y: 835, spreadX: 140, spreadY: 74, count: 21 },
  ];

  for (const cluster of clusters) {
    for (let index = 0; index < cluster.count; index += 1) {
      const x = cluster.x + (random() + random() - 1) * cluster.spreadX;
      const y = cluster.y + (random() + random() - 1) * cluster.spreadY;
      if (islandFieldAt(x, y, layoutSeed) < 0.09) {
        continue;
      }
      paintBoulder(context, x, y, 6 + random() * 14, random);
    }
  }
}

function paintBoulder(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  random: () => number,
): void {
  context.save();
  context.fillStyle = "rgba(28, 42, 34, 0.34)";
  context.beginPath();
  context.ellipse(
    x + radius * 0.16,
    y + radius * 0.38,
    radius * 1.08,
    radius * 0.72,
    0,
    0,
    Math.PI * 2,
  );
  context.fill();

  const points: Array<{ x: number; y: number }> = [];
  const sides = 7;
  for (let side = 0; side < sides; side += 1) {
    const angle = (side / sides) * Math.PI * 2;
    const variation = 0.72 + random() * 0.36;
    points.push({
      x: x + Math.cos(angle) * radius * variation,
      y: y + Math.sin(angle) * radius * variation * 0.72,
    });
  }

  context.beginPath();
  points.forEach((point, index) => {
    if (index === 0) {
      context.moveTo(point.x, point.y);
    } else {
      context.lineTo(point.x, point.y);
    }
  });
  context.closePath();
  const stone = context.createLinearGradient(
    x - radius,
    y - radius,
    x + radius,
    y + radius,
  );
  stone.addColorStop(0, "#b8ab89");
  stone.addColorStop(0.5, "#8c876f");
  stone.addColorStop(1, "#555d4c");
  context.fillStyle = stone;
  context.fill();
  context.strokeStyle = "rgba(49, 58, 46, 0.45)";
  context.lineWidth = 1.1;
  context.stroke();

  context.globalAlpha = 0.42;
  context.fillStyle = "#d6c7a2";
  context.beginPath();
  context.moveTo(points[0]?.x ?? x, points[0]?.y ?? y);
  context.lineTo(points[1]?.x ?? x, points[1]?.y ?? y);
  context.lineTo(x + radius * 0.12, y + radius * 0.12);
  context.lineTo(x - radius * 0.12, y - radius * 0.14);
  context.closePath();
  context.fill();
  context.restore();
}

function paintShrubs(
  context: CanvasRenderingContext2D,
  layoutSeed: number,
): void {
  const random = randomGenerator(5619 ^ layoutSeed);
  const colors = ["#526a42", "#68794c", "#496647", "#797f4d"];
  context.save();
  for (let cluster = 0; cluster < 260; cluster += 1) {
    const x = 340 + random() * 1720;
    const y = 290 + random() * 1010;
    if (
      islandFieldAt(x, y, layoutSeed) < 0.07 ||
      mountainInfluence(x, y) > 0.34
    ) {
      continue;
    }

    const radius = 4 + random() * 7;
    context.fillStyle = colors[Math.floor(random() * colors.length)] ?? colors[0];
    for (let leaf = 0; leaf < 5; leaf += 1) {
      const offsetX = (random() - 0.5) * radius;
      const offsetY = (random() - 0.5) * radius * 0.7;
      context.globalAlpha = 0.24 + random() * 0.24;
      context.beginPath();
      context.ellipse(
        x + offsetX,
        y + offsetY,
        radius * (0.35 + random() * 0.25),
        radius * (0.24 + random() * 0.22),
        random() * Math.PI,
        0,
        Math.PI * 2,
      );
      context.fill();
    }
  }
  context.restore();
}

function paintCaves(
  context: CanvasRenderingContext2D,
  layoutSeed: number,
): void {
  const variation = getLayoutNoiseOffset(layoutSeed);
  drawCave(
    context,
    1245 + variation.x * 0.2,
    755 + variation.y * 0.2,
    62,
    40,
  );
  drawCave(
    context,
    1435 - variation.x * 0.16,
    790 - variation.y * 0.14,
    46,
    31,
  );
}

function drawCave(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  context.save();
  context.fillStyle = "rgba(28, 39, 32, 0.5)";
  context.beginPath();
  context.ellipse(
    x,
    y + height * 0.3,
    width * 0.78,
    height * 0.66,
    0,
    0,
    Math.PI * 2,
  );
  context.fill();

  const rim = context.createLinearGradient(
    x - width / 2,
    y - height / 2,
    x + width / 2,
    y + height / 2,
  );
  rim.addColorStop(0, "#c2b28b");
  rim.addColorStop(0.46, "#7b775f");
  rim.addColorStop(1, "#3e4b40");
  context.fillStyle = rim;
  context.beginPath();
  context.moveTo(x - width / 2, y + height / 2);
  context.lineTo(x - width / 2, y);
  context.quadraticCurveTo(x, y - height * 1.15, x + width / 2, y);
  context.lineTo(x + width / 2, y + height / 2);
  context.quadraticCurveTo(x, y + height * 0.16, x - width / 2, y + height / 2);
  context.fill();

  const darkness = context.createLinearGradient(
    x,
    y - height * 0.62,
    x,
    y + height * 0.45,
  );
  darkness.addColorStop(0, "#101d1c");
  darkness.addColorStop(0.72, "#1c2a27");
  darkness.addColorStop(1, "#3e483a");
  context.fillStyle = darkness;
  context.beginPath();
  context.moveTo(x - width * 0.34, y + height * 0.36);
  context.lineTo(x - width * 0.34, y + height * 0.02);
  context.quadraticCurveTo(
    x,
    y - height * 0.82,
    x + width * 0.34,
    y + height * 0.02,
  );
  context.lineTo(x + width * 0.34, y + height * 0.36);
  context.quadraticCurveTo(
    x,
    y + height * 0.12,
    x - width * 0.34,
    y + height * 0.36,
  );
  context.fill();

  context.globalAlpha = 0.52;
  context.strokeStyle = "#ded0a6";
  context.lineWidth = 1.5;
  context.beginPath();
  context.moveTo(x - width * 0.39, y - height * 0.02);
  context.quadraticCurveTo(
    x,
    y - height * 0.95,
    x + width * 0.35,
    y - height * 0.06,
  );
  context.stroke();
  context.restore();
}

function islandFieldAt(x: number, y: number, layoutSeed = 0): number {
  const noiseOffset = getLayoutNoiseOffset(layoutSeed);
  return islandField(
    x,
    y,
    valueNoise((x + noiseOffset.x) * 0.0025, (y + noiseOffset.y) * 0.0028),
    valueNoise((x + noiseOffset.x) * 0.009, (y + noiseOffset.y) * 0.011),
    valueNoise((x + noiseOffset.x) * 0.043, (y + noiseOffset.y) * 0.043),
    layoutSeed,
  );
}

function mountainInfluence(x: number, y: number): number {
  return gaussian(x, y, 1300, 690, 360, 230);
}

function shadeColor(
  color: readonly [number, number, number],
  amount: number,
): readonly [number, number, number] {
  return [
    clamp(color[0] + amount, 0, 255),
    clamp(color[1] + amount, 0, 255),
    clamp(color[2] + amount, 0, 255),
  ];
}

function rgba(
  color: readonly [number, number, number],
  alpha: number,
): string {
  return `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${alpha})`;
}

function gaussian(
  x: number,
  y: number,
  centerX: number,
  centerY: number,
  radiusX: number,
  radiusY: number,
): number {
  const dx = (x - centerX) / radiusX;
  const dy = (y - centerY) / radiusY;
  return Math.exp(-0.5 * (dx * dx + dy * dy));
}

function valueNoise(x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = smoothstep(0, 1, x - x0);
  const ty = smoothstep(0, 1, y - y0);
  const top = lerp(hashNoise(x0, y0), hashNoise(x0 + 1, y0), tx);
  const bottom = lerp(hashNoise(x0, y0 + 1), hashNoise(x0 + 1, y0 + 1), tx);
  return lerp(top, bottom, ty);
}

function hashNoise(x: number, y: number): number {
  let value = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967295;
}

function randomGenerator(seed: number): () => number {
  let value = seed;
  return () => {
    value = (value + 0x6d2b79f5) | 0;
    let next = value;
    next = Math.imul(next ^ (next >>> 15), next | 1);
    next ^= next + Math.imul(next ^ (next >>> 7), next | 61);
    return ((next ^ (next >>> 14)) >>> 0) / 4294967296;
  };
}

function mixColor(
  first: readonly [number, number, number],
  second: readonly [number, number, number],
  amount: number,
): readonly [number, number, number] {
  return [
    lerp(first[0], second[0], amount),
    lerp(first[1], second[1], amount),
    lerp(first[2], second[2], amount),
  ];
}

function addColor(
  color: readonly [number, number, number],
  amount: number,
): readonly [number, number, number] {
  return [
    clamp(color[0] + amount, 0, 255),
    clamp(color[1] + amount, 0, 255),
    clamp(color[2] + amount, 0, 255),
  ];
}

function lerp(first: number, second: number, amount: number): number {
  return first + (second - first) * amount;
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const amount = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return amount * amount * (3 - 2 * amount);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function getPinchGesture(
  pointers: Map<number, MapPointerPosition>,
): PinchGesture | null {
  if (pointers.size !== 2) {
    return null;
  }

  const [first, second] = Array.from(pointers.values());
  if (!first || !second) {
    return null;
  }

  return {
    distance: Math.hypot(second.x - first.x, second.y - first.y),
    centerX: (first.x + second.x) / 2,
    centerY: (first.y + second.y) / 2,
  };
}

function constrainCamera(
  camera: Camera,
  viewportWidth: number,
  viewportHeight: number,
): void {
  const halfViewWidth = viewportWidth / (2 * camera.zoom);
  const halfViewHeight = viewportHeight / (2 * camera.zoom);
  camera.x =
    halfViewWidth * 2 >= WORLD_WIDTH
      ? clamp(camera.x, 0, WORLD_WIDTH)
      : clamp(camera.x, halfViewWidth, WORLD_WIDTH - halfViewWidth);
  camera.y =
    halfViewHeight * 2 >= WORLD_HEIGHT
      ? clamp(camera.y, 0, WORLD_HEIGHT)
      : clamp(camera.y, halfViewHeight, WORLD_HEIGHT - halfViewHeight);
}

function subscribeToGameSettings(listener: () => void): () => void {
  window.addEventListener(GAME_SETTINGS_EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(GAME_SETTINGS_EVENT, listener);
    window.removeEventListener("storage", listener);
  };
}

function getGameSettingsSnapshot(): string {
  try {
    return (
      window.localStorage.getItem(GAME_SETTINGS_STORAGE_KEY) ??
      DEFAULT_GAME_SETTINGS_SNAPSHOT
    );
  } catch {
    return DEFAULT_GAME_SETTINGS_SNAPSHOT;
  }
}

function getServerGameSettingsSnapshot(): string {
  return DEFAULT_GAME_SETTINGS_SNAPSHOT;
}

function parseGameSettings(snapshot: string): GameSettings {
  let candidate: unknown;
  try {
    candidate = JSON.parse(snapshot);
  } catch {
    return DEFAULT_GAME_SETTINGS;
  }
  if (typeof candidate !== "object" || candidate === null) {
    return DEFAULT_GAME_SETTINGS;
  }

  const locationLabels =
    "locationLabels" in candidate &&
      (candidate.locationLabels === "auto" ||
        candidate.locationLabels === "always" ||
        candidate.locationLabels === "hidden")
      ? candidate.locationLabels
      : DEFAULT_GAME_SETTINGS.locationLabels;
  const motion =
    "motion" in candidate &&
      (candidate.motion === "system" ||
        candidate.motion === "reduced" ||
        candidate.motion === "full")
      ? candidate.motion
      : DEFAULT_GAME_SETTINGS.motion;
  const zoomSensitivity =
    "zoomSensitivity" in candidate &&
      typeof candidate.zoomSensitivity === "number" &&
      Number.isFinite(candidate.zoomSensitivity)
      ? clamp(candidate.zoomSensitivity, 0.5, 2)
      : DEFAULT_GAME_SETTINGS.zoomSensitivity;
  const showMapZoomControls =
    "showMapZoomControls" in candidate &&
      typeof candidate.showMapZoomControls === "boolean"
      ? candidate.showMapZoomControls
      : DEFAULT_GAME_SETTINGS.showMapZoomControls;
  const music =
    "music" in candidate && typeof candidate.music === "boolean"
      ? candidate.music
      : DEFAULT_GAME_SETTINGS.music;
  const soundEffects =
    "soundEffects" in candidate && typeof candidate.soundEffects === "boolean"
      ? candidate.soundEffects
      : DEFAULT_GAME_SETTINGS.soundEffects;

  const musicVolume =
    "musicVolume" in candidate &&
      typeof candidate.musicVolume === "number" &&
      Number.isFinite(candidate.musicVolume)
      ? clamp(candidate.musicVolume, 0, 1)
      : DEFAULT_GAME_SETTINGS.musicVolume;
  const effectsVolume =
    "effectsVolume" in candidate &&
      typeof candidate.effectsVolume === "number" &&
      Number.isFinite(candidate.effectsVolume)
      ? clamp(candidate.effectsVolume, 0, 1)
      : DEFAULT_GAME_SETTINGS.effectsVolume;

  return {
    locationLabels,
    motion,
    zoomSensitivity,
    showMapZoomControls,
    music,
    soundEffects,
    musicVolume,
    effectsVolume,
  };
}

function getAudioErrorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Game audio could not be started.";
}

function easeInOutCubic(progress: number): number {
  return progress < 0.5
    ? 4 * progress * progress * progress
    : 1 - Math.pow(-2 * progress + 2, 3) / 2;
}

function easeOutCubic(progress: number): number {
  return 1 - Math.pow(1 - progress, 3);
}

function getInitialCameraZoom(
  viewportWidth: number,
  viewportHeight: number,
): number {
  const horizontalZoom = (viewportWidth - 150) / (ISLAND_WORLD_SCALE * 600);
  const verticalZoom = (viewportHeight - 150) / (ISLAND_WORLD_SCALE * 460);
  return clamp(
    Math.min(0.38, horizontalZoom, verticalZoom),
    MIN_ZOOM,
    MAX_ZOOM,
  );
}
