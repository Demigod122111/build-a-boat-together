"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  MAX_PLAYERS_PER_ROOM,
  MIN_PLAYERS_TO_START,
} from "@/lib/room-config";
import {
  isInventoryStateMessage,
  type PlayerInventory,
} from "@/lib/inventory";
import {
  DEFAULT_ISLAND_LOCATION_ID,
  type IslandLocationId,
  type IslandTravelTransition,
} from "@/lib/island-locations";
import {
  connectToRoom,
  type RealtimeRoom,
} from "@/lib/realtime";
import type { BoatComponentRecipeId } from "@/lib/boat";
import {
  createRoomResumeToken,
  getSavedRoomResumeToken,
  saveRoomResumeToken,
} from "@/lib/room-session";
import IslandGame from "./island-game";
import { AvatarPortrait } from "./avatar-portrait";
import { RoomChat, type ChatQuickPing } from "./room-chat";
import {
  DEFAULT_PLAYER_NAME,
  DEFAULT_PLAYER_AVATAR,
  DEFAULT_PLAYER_SKIN_TONE,
  PLAYER_AVATARS,
  PLAYER_SKIN_TONES,
  isPlayerAvatar,
  isPlayerProfile,
  isPlayerSkinTone,
  isRoomErrorMessage,
  isRoomActionResultMessage,
  migrateLegacyPlayerProfile,
  normalizePlayerName,
  type RoomCommand,
  type PlayerAvatar,
  type PlayerProfile,
  type PlayerSkinTone,
  type RoomData,
  type RoomState,
} from "@/lib/room-profile";
import styles from "./room.module.css";

const REALTIME_ENDPOINT = process.env.NEXT_PUBLIC_REALTIME_URL?.replace(
  /\/+$/,
  "",
);
const ROOM_CODE_PATTERN = /^[A-Z0-9]{6}$/;
const PROFILE_STORAGE_KEY = "zosenshiyo-player-profile";
const PROFILE_STORAGE_EVENT = "zosenshiyo-profile-change";
const PROFILE_LOADING = "__profile_loading__";
const PROFILE_STORAGE_ERROR = "__profile_storage_error__";
const PROFILE_EMPTY = "__profile_empty__";
const ROOM_NOT_FOUND_MESSAGE = "Room not found or expired";
const LOBBY_CHAT_QUICK_PINGS: ChatQuickPing[] = [
  {
    label: "Ready to sail",
    message: "I'm ready when the crew is.",
  },
  {
    label: "Plan the build",
    message: "What should we build first?",
  },
];

type ConnectionStatus = "idle" | "connected" | "disconnected";
type RecoveryPhase = "idle" | "rejoining" | "creating";
type ModerationNotice = {
  type: "removed" | "banned";
  message: string;
};

interface RoomStatus {
  roomCode: string;
  playerCount: number;
  maxPlayers: number;
  started: boolean;
  canReconnect: boolean;
  banned: boolean;
}

export default function RoomLobby({ roomCode }: { roomCode: string }) {
  const router = useRouter();
  const profileSnapshot = useSyncExternalStore(
    subscribeToProfileStorage,
    getProfileSnapshot,
    getServerProfileSnapshot,
  );
  const savedProfile = parseProfileSnapshot(profileSnapshot);
  const [memoryProfile, setMemoryProfile] = useState<PlayerProfile | null>(null);
  const profile = memoryProfile ?? savedProfile.profile;
  const profileLoaded = profileSnapshot !== PROFILE_LOADING;
  const profileReady = profileLoaded && profile !== null;
  const [draftName, setDraftName] = useState("");
  const [draftAvatar, setDraftAvatar] = useState<PlayerAvatar>(
    DEFAULT_PLAYER_AVATAR,
  );
  const [draftSkinTone, setDraftSkinTone] = useState<PlayerSkinTone>(
    DEFAULT_PLAYER_SKIN_TONE,
  );
  const [editingProfile, setEditingProfile] = useState(false);
  const [connectionStatus, setConnectionStatus] =
    useState<ConnectionStatus>("idle");
  const [connectionNoticeDismissed, setConnectionNoticeDismissed] =
    useState(false);
  const [reconnectUnavailable, setReconnectUnavailable] = useState(false);
  const [connectionAttempt, setConnectionAttempt] = useState(0);
  const [recoveryPhase, setRecoveryPhase] = useState<RecoveryPhase>("idle");
  const [connectedClientId, setConnectedClientId] = useState<string | null>(
    null,
  );
  const [roomState, setRoomState] = useState<RoomState | null>(null);
  const [cooldownsReceivedAt, setCooldownsReceivedAt] = useState(0);
  const [travelTransitions, setTravelTransitions] = useState<
    IslandTravelTransition[]
  >([]);
  const [inventory, setInventory] = useState<PlayerInventory | null>(null);
  const [inventoryError, setInventoryError] = useState("");
  const [gameError, setGameError] = useState("");
  const [gameMessage, setGameMessage] = useState("");
  const [gameMessageVersion, setGameMessageVersion] = useState(0);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [moderationNotice, setModerationNotice] =
    useState<ModerationNotice | null>(null);
  const moderationNoticeButtonRef = useRef<HTMLButtonElement>(null);
  const reconnectButtonRef = useRef<HTMLButtonElement>(null);
  const dismissReconnectNoticeButtonRef = useRef<HTMLButtonElement>(null);
  const reconnectRowButtonRef = useRef<HTMLButtonElement>(null);
  const profileRef = useRef<PlayerProfile | null>(null);
  const roomRef = useRef<RealtimeRoom<RoomData> | null>(null);
  const roomStateRef = useRef<RoomState | null>(null);
  const createAfterRetryRef = useRef(false);

  const createReplacementRoom = useCallback(async (): Promise<void> => {
    if (!REALTIME_ENDPOINT) {
      setRecoveryPhase("idle");
      setError(
        "Room service is not configured. Set NEXT_PUBLIC_REALTIME_URL and restart the app.",
      );
      return;
    }

    setRecoveryPhase("creating");
    try {
      const response = await fetch(`${REALTIME_ENDPOINT}/api/rooms`, {
        method: "POST",
      });
      const payload: unknown = await readJson(response);
      if (!response.ok) {
        throw new Error(getApiError(payload, "The room could not be created."));
      }
      if (!isCreatedRoom(payload)) {
        throw new Error("The room service returned an invalid room code.");
      }

      setRecoveryPhase("idle");
      setError("");
      router.replace(`/room/${payload.roomCode}`);
    } catch (createError) {
      setRecoveryPhase("idle");
      setConnectionStatus("disconnected");
      setConnectionNoticeDismissed(false);
      setReconnectUnavailable(false);
      setError(getErrorMessage(createError));
    }
  }, [router]);

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  useEffect(() => {
    if (!profileReady || !REALTIME_ENDPOINT) {
      return;
    }

    const connectionProfile = profileRef.current;
    if (!connectionProfile) {
      return;
    }

    let cancelled = false;
    let activeRoom: RealtimeRoom<RoomData> | null = null;
    let unsubscribeState = () => { };
    let unsubscribeMessages = () => { };
    let inventoryRequested = false;
    const resumeToken =
      getSavedRoomResumeToken(roomCode) ?? createRoomResumeToken();

    void verifyRoomCanBeJoined(
      REALTIME_ENDPOINT,
      roomCode,
      resumeToken,
    )
      .then(() => {
        if (cancelled) {
          return null;
        }
        return connectToRoom<RoomData>(
          REALTIME_ENDPOINT,
          roomCode,
          connectionProfile,
          resumeToken,
        );
      })
      .then((room) => {
        if (!room || cancelled) {
          room?.close(1000, "Room page closed");
          return;
        }

        activeRoom = room;
        roomRef.current = room;
        if (createAfterRetryRef.current) {
          createAfterRetryRef.current = false;
          setRecoveryPhase("idle");
          setError("");
        }
        if (!saveRoomResumeToken(roomCode, resumeToken)) {
          setError(
            "Reconnect data could not be saved. Keep this tab open to stay connected to your game.",
          );
        }
        setConnectedClientId(room.clientId);
        setModerationNotice(null);
        setConnectionNoticeDismissed(false);
        setReconnectUnavailable(false);
        setInventory(null);
        setInventoryError("");
        setTravelTransitions([]);
        setRoomState(room.state);
        setCooldownsReceivedAt(performance.now());
        roomStateRef.current = room.state;
        unsubscribeMessages = room.onMessage(({ data }) => {
          if (isRoomErrorMessage(data)) {
            setGameMessage("");
            if (room.state.started) {
              setGameError(data.message);
              setInventoryError(data.message);
            } else {
              setError(data.message);
            }
          } else if (isInventoryStateMessage(data)) {
            setInventory(data.inventory);
            setInventoryError("");
            setGameError("");
          } else if (isRoomActionResultMessage(data)) {
            setGameMessage(data.message);
            setGameMessageVersion((version) => version + 1);
            setGameError("");
            setInventoryError("");
          }
        });
        unsubscribeState = room.onState((state) => {
          const previousState = roomStateRef.current;
          if (previousState?.started && state.started) {
            const startedAt = performance.now();
            const changedPlayers: IslandTravelTransition[] = [];
            for (const player of state.players) {
              const previousPlayer = previousState.players.find(
                (entry) => entry.clientId === player.clientId,
              );
              if (!previousPlayer) {
                continue;
              }
              const fromLocationId =
                previousPlayer.locationId ?? DEFAULT_ISLAND_LOCATION_ID;
              const toLocationId =
                player.locationId ?? DEFAULT_ISLAND_LOCATION_ID;
              if (fromLocationId !== toLocationId) {
                changedPlayers.push({
                  clientId: player.clientId,
                  fromLocationId,
                  toLocationId,
                  startedAt,
                });
              }
            }
            if (changedPlayers.length > 0) {
              const changedIds = new Set(
                changedPlayers.map((player) => player.clientId),
              );
              setTravelTransitions((current) => [
                ...current.filter(
                  (transition) => !changedIds.has(transition.clientId),
                ),
                ...changedPlayers,
              ]);
            }
          }
          roomStateRef.current = state;
          setRoomState(state);
          setCooldownsReceivedAt(performance.now());
          setGameError("");
          if (state.started && !inventoryRequested) {
            inventoryRequested = true;
            try {
              room.send({ type: "inventory_request" });
            } catch (inventoryRequestError) {
              setInventoryError(getErrorMessage(inventoryRequestError));
            }
          }
        });
        room.socket.addEventListener(
          "close",
          (closeEvent) => {
            if (cancelled || roomRef.current !== room) {
              return;
            }

            roomRef.current = null;
            roomStateRef.current = null;
            setConnectedClientId(null);
            setRoomState(null);
            setCooldownsReceivedAt(0);
            setTravelTransitions([]);
            setInventory(null);
            setConnectionStatus("disconnected");
            setGameError("");
            setGameMessage("");
            setInventoryError("");
            setConnectionNoticeDismissed(false);
            if (closeEvent.code === 4001) {
              const message =
                closeEvent.reason ||
                "You were removed from this room by the host or a crew vote.";
              setReconnectUnavailable(/banned/i.test(message));
              setModerationNotice({
                type: /banned/i.test(message) ? "banned" : "removed",
                message,
              });
              setError("");
            } else {
              setReconnectUnavailable(false);
              setError(
                "Connection lost. Rejoin this room to get back to your crew.",
              );
            }
          },
          { once: true },
        );
        setConnectionStatus("connected");
      })
      .catch((connectionError: unknown) => {
        if (cancelled) {
          return;
        }
        if (
          createAfterRetryRef.current &&
          isRoomNotFoundError(connectionError)
        ) {
          createAfterRetryRef.current = false;
          void createReplacementRoom();
          return;
        }
        if (createAfterRetryRef.current) {
          createAfterRetryRef.current = false;
          setRecoveryPhase("idle");
        }
        setConnectedClientId(null);
        setRoomState(null);
        setInventory(null);
        setConnectionStatus("disconnected");
        setConnectionNoticeDismissed(false);
        const message = getErrorMessage(connectionError);
        setError(message);
        if (/banned/i.test(message)) {
          setReconnectUnavailable(true);
          setModerationNotice({ type: "banned", message });
        } else {
          setReconnectUnavailable(false);
        }
      });

    return () => {
      cancelled = true;
      unsubscribeState();
      unsubscribeMessages();
      if (activeRoom) {
        if (roomRef.current === activeRoom) {
          roomRef.current = null;
        }
        activeRoom.close(1000, "Room page closed");
      }
    };
  }, [connectionAttempt, createReplacementRoom, profileReady, roomCode]);

  function retryThenCreate(): void {
    if (!profile || createAfterRetryRef.current) {
      return;
    }

    createAfterRetryRef.current = true;
    setRecoveryPhase("rejoining");
    setConnectionStatus("idle");
    setConnectionAttempt((attempt) => attempt + 1);
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const name = normalizePlayerName(draftName);
    if (
      !name ||
      !isPlayerAvatar(draftAvatar) ||
      !isPlayerSkinTone(draftSkinTone)
    ) {
      setError("Choose a character, skin tone, and crew name.");
      return;
    }

    const nextProfile: PlayerProfile = {
      name,
      avatar: draftAvatar,
      skinTone: draftSkinTone,
    };
    let saveError = "";
    let profilePersisted = false;
    try {
      window.localStorage.setItem(
        PROFILE_STORAGE_KEY,
        JSON.stringify(nextProfile),
      );
      window.dispatchEvent(new Event(PROFILE_STORAGE_EVENT));
      profilePersisted = true;
    } catch {
      saveError =
        "Browser storage is unavailable. This profile will only last for this visit.";
    }

    setDraftName(name);
    profileRef.current = nextProfile;
    setMemoryProfile(profilePersisted ? null : nextProfile);
    setEditingProfile(false);

    const room = roomRef.current;
    if (room) {
      try {
        room.send({ type: "profile", profile: nextProfile });
      } catch (profileError) {
        saveError = getErrorMessage(profileError);
      }
    }

    setError(saveError);
  }

  function editProfile(): void {
    setDraftName(profile?.name ?? "");
    setDraftAvatar(profile?.avatar ?? DEFAULT_PLAYER_AVATAR);
    setDraftSkinTone(profile?.skinTone ?? DEFAULT_PLAYER_SKIN_TONE);
    setEditingProfile(true);
    setError("");
  }

  async function copyInvite(): Promise<void> {
    try {
      const inviteLink = new URL(`/room/${roomCode}`, window.location.origin);
      await navigator.clipboard.writeText(inviteLink.toString());
      setCopied(true);
      setError("");
    } catch {
      setError("Copy is unavailable here. Select the invite link to copy it.");
    }
  }

  function startGame(): void {
    const room = roomRef.current;
    if (
      !room ||
      !roomState ||
      roomState.started ||
      roomState.hostClientId !== room.clientId ||
      roomState.players.filter((player) => player.connected).length <
        MIN_PLAYERS_TO_START
    ) {
      return;
    }

    try {
      room.send({ type: "start" });
      setError("");
    } catch (startError) {
      setError(getErrorMessage(startError));
    }
  }

  function moderatePlayer(
    command: Extract<
      RoomCommand,
      { type: "vote_kick" | "host_kick" | "host_ban" }
    >,
  ): void {
    const room = roomRef.current;
    if (!room) {
      setError("Reconnect to your crew before changing the roster.");
      return;
    }

    try {
      room.send(command);
      setError("");
    } catch (moderationError) {
      setError(getErrorMessage(moderationError));
    }
  }

  const invitePath = `/room/${roomCode}`;
  const playerCount =
    roomState?.players.filter((player) => player.connected).length ?? 0;
  const isConnecting =
    profileReady && Boolean(REALTIME_ENDPOINT) && connectionStatus === "idle";
  const isHost = Boolean(
    roomState &&
    connectedClientId &&
    roomState.hostClientId === connectedClientId,
  );
  const visibleError =
    error ||
    savedProfile.error ||
    (profileReady && !REALTIME_ENDPOINT
      ? "Room service is not configured. Set NEXT_PUBLIC_REALTIME_URL and restart the app."
      : "");

  function moveInventoryItem(fromSlot: number, toSlot: number): void {
    const room = roomRef.current;
    if (!room) {
      setInventoryError("Reconnect to your crew before moving items.");
      return;
    }

    try {
      room.send({ type: "inventory_move", fromSlot, toSlot });
      setInventoryError("");
      setGameError("");
    } catch (moveError) {
      setInventoryError(getErrorMessage(moveError));
    }
  }

  function sendGameAction(command: RoomCommand): void {
    const room = roomRef.current;
    if (!room) {
      setGameError("Reconnect to your crew before taking this action.");
      return;
    }

    try {
      room.send(command);
      setGameError("");
      setGameMessage("");
    } catch (actionError) {
      setGameError(getErrorMessage(actionError));
    }
  }

  function travelToLocation(locationId: IslandLocationId): void {
    const room = roomRef.current;
    if (!room) {
      setGameError("Reconnect to your crew before traveling.");
      return;
    }

    try {
      room.send({ type: "travel", locationId });
      setGameError("");
    } catch (travelError) {
      setGameError(getErrorMessage(travelError));
    }
  }

  function installBoatComponent(recipeId: BoatComponentRecipeId): void {
    sendGameAction({ type: "boat_install", recipeId });
  }

  if (roomState?.started) {
    return (
      <IslandGame
        roomCode={roomCode}
        clientId={connectedClientId ?? ""}
        players={roomState.players}
        hostClientId={roomState.hostClientId}
        inventory={inventory}
        boat={roomState.boat}
        game={roomState.game}
        isHost={roomState.hostClientId === connectedClientId}
        voteKicks={roomState.voteKicks ?? []}
        actionCooldowns={roomState.actionCooldowns}
        cooldownsReceivedAt={cooldownsReceivedAt}
        chatMessages={roomState.chatMessages ?? []}
        inventoryError={inventoryError}
        onInventoryMove={moveInventoryItem}
        onTravel={travelToLocation}
        actionError={gameError}
        actionMessage={gameMessage}
        actionMessageVersion={gameMessageVersion}
        travelTransitions={travelTransitions}
        onLeaveRoom={() => router.replace("/")}
        droppedItems={roomState.droppedItems ?? []}
        onDropInventoryItem={(slotIndex, quantity) =>
          sendGameAction({ type: "inventory_drop", slotIndex, quantity })
        }
        onGiveInventoryItem={(slotIndex, targetClientId, quantity) =>
          sendGameAction({
            type: "inventory_give",
            slotIndex,
            targetClientId,
            quantity,
          })
        }
        onConsumeFood={(slotIndex) =>
          sendGameAction({ type: "inventory_consume", slotIndex })
        }
        onSearchLocation={() => sendGameAction({ type: "location_search" })}
        onResolveScavengeChallenge={(challengeId) =>
          sendGameAction({
            type: "location_challenge_resolve",
            challengeId,
          })
        }
        onFishLocation={() => sendGameAction({ type: "location_fish" })}
        onContributeProject={(itemId) =>
          sendGameAction({ type: "crew_project_contribute", itemId })
        }
        onContributeObjective={(objectiveId, itemId) =>
          sendGameAction({
            type: "crew_objective_contribute",
            objectiveId,
            itemId,
          })
        }
        onContributeWorldEvent={(itemId) =>
          sendGameAction({ type: "world_event_contribute", itemId })
        }
        onContributeMermaid={(itemId, quantity) =>
          sendGameAction({ type: "mermaid_contribute", itemId, quantity })
        }
        onDevSpawnMermaid={() =>
          sendGameAction({ type: "dev_spawn_mermaid" })
        }
        onDevGiveItem={(targetClientId, itemId, quantity) =>
          sendGameAction({
            type: "dev_give_item",
            targetClientId,
            itemId,
            quantity,
          })
        }
        onPickUpLocationItem={(dropId) =>
          sendGameAction({ type: "location_pickup", dropId })
        }
        onCraftRecipe={(recipeId) =>
          sendGameAction({ type: "inventory_craft", recipeId })
        }
        onInstallBoatComponent={installBoatComponent}
        onRemoveBoatComponent={(category) =>
          sendGameAction({ type: "boat_remove", category })
        }
        onSendChatMessage={(message, replyToId) =>
          sendGameAction({
            type: "chat_send",
            message,
            ...(replyToId ? { replyToId } : {}),
          })
        }
        onLaunchVote={() => sendGameAction({ type: "launch_vote" })}
        onRematch={() => sendGameAction({ type: "rematch" })}
        onModeratePlayer={moderatePlayer}
      />
    );
  }

  return (
    <main className={styles.page}>
      <div className={styles.shell}>
        <header className={styles.header}>
          <Link className={styles.brand} href="/" aria-label="Zosenshiyo home">
            <span className={styles.brandIcon} aria-hidden="true">
              <Image alt="" height={52} src="/logo.png" width={52} />
            </span>
            <span className={styles.brandName}>
              ZOSENSHIYO
              <span>BUILD A BOAT TOGETHER</span>
            </span>
          </Link>
          <Link className={styles.backLink} href="/">
            Back to the island
          </Link>
        </header>

        <section className={styles.intro}>
          <p className={styles.eyebrow}>PRIVATE CREW ROOM</p>
          <h1>
            Gather your crew.
            <br />
            <span>Make your escape.</span>
          </h1>
          <p className={styles.roomCode}>
            ROOM CODE <strong>{roomCode}</strong>
          </p>
        </section>

        <div className={styles.lobbyGrid}>
          <section className={styles.card} aria-labelledby="crew-title">
            <div className={styles.cardHeader}>
              <div>
                <p className={styles.cardKicker}>
                  {roomState?.started
                    ? "GAME STARTED"
                    : connectionStatus === "connected"
                      ? "ROOM LOBBY"
                      : "YOUR CREW"}
                </p>
                <h2 id="crew-title">
                  {roomState?.started
                    ? "Your game is underway."
                    : connectionStatus === "connected"
                      ? "Invite your crew."
                      : isConnecting
                        ? "Joining the crew…"
                        : "Set up your crew."}
                </h2>
              </div>
              <span className={styles.playerCount}>
                {playerCount} / {MAX_PLAYERS_PER_ROOM}
                <small>PLAYERS</small>
              </span>
            </div>

            {!profileLoaded ? (
              <p className={styles.statusLine}>Loading your saved profile…</p>
            ) : profile && !editingProfile ? (
              <div className={styles.profileSummary}>
                <span className={styles.avatarLarge} aria-hidden="true">
                  <AvatarPortrait
                    avatar={profile.avatar}
                    skinTone={profile.skinTone}
                    size={50}
                  />
                </span>
                <div>
                  <strong>{profile.name}</strong>
                </div>
                <button
                  className={styles.textButton}
                  type="button"
                  onClick={editProfile}
                >
                  Edit
                </button>
              </div>
            ) : (
              <form className={styles.profileForm} onSubmit={saveProfile}>
                <label htmlFor="player-name">Crew name</label>
                <input
                  autoComplete="nickname"
                  id="player-name"
                  maxLength={20}
                  onChange={(event) => setDraftName(event.target.value)}
                  placeholder={DEFAULT_PLAYER_NAME}
                  required
                  value={draftName}
                />
                <span className={styles.avatarLabel}>Choose your character</span>
                <div
                  className={styles.avatarChoices}
                  role="radiogroup"
                  aria-label="Choose your character"
                >
                  {PLAYER_AVATARS.map((avatar) => (
                    <button
                      aria-checked={draftAvatar === avatar.id}
                      aria-label={avatar.label}
                      className={
                        draftAvatar === avatar.id
                          ? styles.avatarChoiceSelected
                          : styles.avatarChoice
                      }
                      key={avatar.id}
                      onClick={() => setDraftAvatar(avatar.id)}
                      role="radio"
                      type="button"
                    >
                      <AvatarPortrait
                        avatar={avatar.id}
                        skinTone={draftSkinTone}
                        size={64}
                      />
                      <span>{avatar.label}</span>
                    </button>
                  ))}
                </div>
                <span className={styles.avatarLabel}>Choose your skin tone</span>
                <div
                  className={styles.skinToneChoices}
                  role="radiogroup"
                  aria-label="Choose your skin tone"
                >
                  {PLAYER_SKIN_TONES.map((skinTone) => (
                    <button
                      aria-checked={draftSkinTone === skinTone.id}
                      aria-label={`${skinTone.label} skin tone`}
                      className={
                        draftSkinTone === skinTone.id
                          ? styles.skinToneChoiceSelected
                          : styles.skinToneChoice
                      }
                      key={skinTone.id}
                      onClick={() => setDraftSkinTone(skinTone.id)}
                      role="radio"
                      title={`${skinTone.label} skin tone`}
                      type="button"
                    >
                      <span style={{ backgroundColor: skinTone.color }} />
                    </button>
                  ))}
                </div>
                <div className={styles.profileActions}>
                  <button className={styles.primaryButton} type="submit">
                    {profile ? "Save profile" : "Save and enter room"}
                  </button>
                  {profile && (
                    <button
                      className={styles.textButton}
                      onClick={() => setEditingProfile(false)}
                      type="button"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </form>
            )}

            {profile && isConnecting && (
              <p className={styles.statusLine} role="status">
                Connecting to room {roomCode}…
              </p>
            )}
            {profile &&
              connectionStatus === "disconnected" &&
              !reconnectUnavailable && (
              <div className={styles.reconnectRow}>
                <p className={styles.statusLine}>You are not connected to this room.</p>
                <button
                  className={styles.secondaryButton}
                  onClick={() => {
                    setError("");
                    setModerationNotice(null);
                    setConnectionNoticeDismissed(false);
                    setReconnectUnavailable(false);
                    setConnectionStatus("idle");
                    setConnectionAttempt((attempt) => attempt + 1);
                  }}
                  ref={reconnectRowButtonRef}
                  type="button"
                >
                  Rejoin room
                </button>
              </div>
            )}

            {roomState && (
              <>
                <div
                  className={styles.players}
                  role="list"
                  aria-label={`${playerCount} of ${MAX_PLAYERS_PER_ROOM} players in the room`}
                >
                  {roomState.players.map((player) => {
                    const vote = roomState.voteKicks?.find(
                      (entry) => entry.targetClientId === player.clientId,
                    );
                    const canTargetPlayer =
                      player.connected &&
                      Boolean(connectedClientId) &&
                      player.clientId !== connectedClientId;
                    const alreadyVoted = Boolean(
                      connectedClientId &&
                        vote?.voterClientIds.includes(connectedClientId),
                    );
                    return (
                      <div
                        className={styles.player}
                        key={player.clientId}
                        role="listitem"
                      >
                        <span className={styles.playerAvatar} aria-hidden="true">
                          <AvatarPortrait
                            avatar={player.avatar}
                            skinTone={player.skinTone}
                            size={36}
                          />
                        </span>
                        <span className={styles.playerName}>{player.name}</span>
                        <div className={styles.playerMeta}>
                          {roomState.hostClientId === player.clientId && (
                            <span className={styles.hostBadge}>HOST</span>
                          )}
                          {canTargetPlayer && (
                            <div className={styles.playerModeration}>
                              {player.clientId !== roomState.hostClientId && (
                                <button
                                  aria-label={
                                    alreadyVoted
                                      ? `Vote recorded against ${player.name}`
                                      : `Vote to kick ${player.name}`
                                  }
                                  className={styles.voteKickButton}
                                  disabled={alreadyVoted}
                                  onClick={() =>
                                    moderatePlayer({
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
                                    className={styles.kickPlayerButton}
                                    onClick={() =>
                                      moderatePlayer({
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
                                    className={styles.banPlayerButton}
                                    onClick={() => {
                                      if (
                                        window.confirm(
                                          `Ban ${player.name} from this room until it expires?`,
                                        )
                                      ) {
                                        moderatePlayer({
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
                        </div>
                      </div>
                    );
                  })}
                  {Array.from({ length: MAX_PLAYERS_PER_ROOM - playerCount }, (_, index) => (
                    <div
                      className={`${styles.player} ${styles.emptyPlayer}`}
                      key={`empty-${index}`}
                      role="listitem"
                    >
                      <span className={styles.playerAvatar} aria-hidden="true">
                        +
                      </span>
                      <span className={styles.playerName}>Waiting for a player</span>
                    </div>
                  ))}
                </div>

                <div className={styles.startArea}>
                  {roomState.started ? (
                    <p className={styles.startedNotice} role="status">
                      Your game is underway.
                    </p>
                  ) : isHost ? (
                    <>
                      <button
                        className={styles.primaryButton}
                        disabled={playerCount < MIN_PLAYERS_TO_START}
                        onClick={startGame}
                        type="button"
                      >
                        Start game
                      </button>
                      <p className={styles.statusLine}>
                        {playerCount < MIN_PLAYERS_TO_START
                          ? `At least ${MIN_PLAYERS_TO_START} players are needed to start.`
                          : "Your crew is ready. Start when everyone is here."}
                      </p>
                    </>
                  ) : (
                    <p className={styles.statusLine}>
                      {playerCount < MIN_PLAYERS_TO_START
                        ? `Waiting for ${MIN_PLAYERS_TO_START - playerCount} more player${MIN_PLAYERS_TO_START - playerCount === 1 ? "" : "s"} to join.`
                        : "The host can start the game when the crew is ready."}
                    </p>
                  )}
                </div>
              </>
            )}

            {visibleError &&
              (visibleError === ROOM_NOT_FOUND_MESSAGE ? (
                <div className={styles.errorRow}>
                  <p className={styles.error} role="alert">
                    {visibleError}
                  </p>
                  <button
                    className={styles.secondaryButton}
                    disabled={recoveryPhase !== "idle"}
                    onClick={retryThenCreate}
                    type="button"
                  >
                    {recoveryPhase === "rejoining"
                      ? "Rejoining…"
                      : recoveryPhase === "creating"
                        ? "Creating…"
                        : "Create"}
                  </button>
                </div>
              ) : (
                <p className={styles.error} role="alert">
                  {visibleError}
                </p>
              ))}
          </section>

          <aside className={styles.card} aria-labelledby="invite-title">
            <p className={styles.cardKicker}>BRING YOUR CREW</p>
            <h2 id="invite-title">Share the invite.</h2>
            <p className={styles.cardDescription}>
              Send your friends the room link or give them the six-character code.
            </p>
            <div className={styles.inviteCode}>
              <span>ROOM CODE</span>
              <strong>{roomCode}</strong>
            </div>
            <label className={styles.inviteLabel} htmlFor="room-invite-link">
              INVITE LINK
            </label>
            <input
              className={styles.inviteInput}
              id="room-invite-link"
              onFocus={(event) => event.currentTarget.select()}
              readOnly
              value={invitePath}
            />
            <button
              className={styles.secondaryButton}
              onClick={() => void copyInvite()}
              type="button"
            >
              {copied ? "Invite copied!" : "Copy invite link"}
            </button>
            <p className={styles.inviteHint}>
              Rooms hold up to {MAX_PLAYERS_PER_ROOM} players.
              <br />
              The host can start with at least {MIN_PLAYERS_TO_START} players.
            </p>
          </aside>
          {roomState && connectedClientId && (
            <RoomChat
              canSend={connectionStatus === "connected"}
              clientId={connectedClientId}
              messages={roomState.chatMessages ?? []}
              onSendMessage={(message, replyToId) =>
                sendGameAction({
                  type: "chat_send",
                  message,
                  ...(replyToId ? { replyToId } : {}),
                })
              }
              placement="lobby"
              quickPings={LOBBY_CHAT_QUICK_PINGS}
              unavailableMessage="Reconnect to send a message."
            />
          )}
        </div>
      </div>
      {profile &&
        connectionStatus === "disconnected" &&
        !reconnectUnavailable &&
        !moderationNotice &&
        !connectionNoticeDismissed && (
          <div className={styles.moderationNoticeBackdrop}>
            <section
              aria-describedby="connection-notice-message"
              aria-labelledby="connection-notice-title"
              aria-modal="true"
              className={styles.moderationNotice}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  setConnectionNoticeDismissed(true);
                  window.requestAnimationFrame(() =>
                    reconnectRowButtonRef.current?.focus(),
                  );
                } else if (event.key === "Tab") {
                  const reconnectButton = reconnectButtonRef.current;
                  const dismissButton =
                    dismissReconnectNoticeButtonRef.current;
                  if (
                    event.shiftKey &&
                    document.activeElement === reconnectButton
                  ) {
                    event.preventDefault();
                    dismissButton?.focus();
                  } else if (
                    !event.shiftKey &&
                    document.activeElement === dismissButton
                  ) {
                    event.preventDefault();
                    reconnectButton?.focus();
                  }
                }
              }}
              role="alertdialog"
            >
              <p className={styles.cardKicker}>CREW LINK LOST</p>
              <h2 id="connection-notice-title">You got disconnected</h2>
              <p id="connection-notice-message">
                {error ||
                  "Your connection to the room was interrupted. Reconnect to return to your crew."}
              </p>
              <div className={styles.connectionNoticeActions}>
                <button
                  autoFocus
                  className={styles.primaryButton}
                  onClick={() => {
                    setError("");
                    setModerationNotice(null);
                    setConnectionNoticeDismissed(false);
                    setReconnectUnavailable(false);
                    setConnectionStatus("idle");
                    setConnectionAttempt((attempt) => attempt + 1);
                  }}
                  ref={reconnectButtonRef}
                  type="button"
                >
                  Reconnect to crew
                </button>
                <button
                  className={styles.textButton}
                  onClick={() => {
                    setConnectionNoticeDismissed(true);
                    window.requestAnimationFrame(() =>
                      reconnectRowButtonRef.current?.focus(),
                    );
                  }}
                  ref={dismissReconnectNoticeButtonRef}
                  type="button"
                >
                  Not now
                </button>
              </div>
            </section>
          </div>
        )}
      {moderationNotice && (
        <div className={styles.moderationNoticeBackdrop}>
          <section
            aria-describedby="moderation-notice-message"
            aria-labelledby="moderation-notice-title"
            aria-modal="true"
            className={styles.moderationNotice}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setModerationNotice(null);
                setError("");
              } else if (event.key === "Tab") {
                event.preventDefault();
                moderationNoticeButtonRef.current?.focus();
              }
            }}
            role="alertdialog"
          >
            <p className={styles.cardKicker}>ROOM UPDATE</p>
            <h2 id="moderation-notice-title">
              {moderationNotice.type === "banned"
                ? "You were banned"
                : "You were removed"}
            </h2>
            <p id="moderation-notice-message">{moderationNotice.message}</p>
            <button
              autoFocus
              className={styles.primaryButton}
              onClick={() => {
                setModerationNotice(null);
                setError("");
              }}
              ref={moderationNoticeButtonRef}
              type="button"
            >
              Got it
            </button>
          </section>
        </div>
      )}
    </main>
  );
}

function getErrorMessage(error: unknown): string {
  if (error instanceof TypeError) {
    return "Could not reach the room service. Check your connection and try again.";
  }
  return error instanceof Error ? error.message : "The room request failed.";
}

async function verifyRoomCanBeJoined(
  endpoint: string,
  roomCode: string,
  resumeToken: string,
): Promise<void> {
  const headers = new Headers();
  headers.set("X-Room-Resume-Token", resumeToken);
  const response = await fetch(`${endpoint}/api/rooms/${roomCode}`, {
    cache: "no-store",
    headers,
  });
  const payload: unknown = await readJson(response);
  if (!response.ok) {
    throw new Error(getApiError(payload, "That room could not be found."));
  }
  if (!isRoomStatus(payload)) {
    throw new Error("The room service returned an invalid response.");
  }
  if (payload.banned) {
    throw new Error("You are banned from this room.");
  }
  if (payload.started && !payload.canReconnect) {
    throw new Error(
      "That crew has already started. Rejoin from the browser that joined before the game began.",
    );
  }
  if (payload.playerCount >= payload.maxPlayers && !payload.canReconnect) {
    throw new Error("That room is full. Ask the host for another invite.");
  }
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function isRoomStatus(value: unknown): value is RoomStatus {
  return (
    typeof value === "object" &&
    value !== null &&
    "roomCode" in value &&
    typeof value.roomCode === "string" &&
    ROOM_CODE_PATTERN.test(value.roomCode) &&
    "playerCount" in value &&
    typeof value.playerCount === "number" &&
    Number.isInteger(value.playerCount) &&
    value.playerCount >= 0 &&
    value.playerCount <= MAX_PLAYERS_PER_ROOM &&
    "maxPlayers" in value &&
    value.maxPlayers === MAX_PLAYERS_PER_ROOM &&
    "started" in value &&
    typeof value.started === "boolean" &&
    "canReconnect" in value &&
    typeof value.canReconnect === "boolean" &&
    "banned" in value &&
    typeof value.banned === "boolean"
  );
}

function getApiError(value: unknown, fallback: string): string {
  if (
    typeof value === "object" &&
    value !== null &&
    "error" in value &&
    typeof value.error === "string"
  ) {
    return value.error;
  }
  return fallback;
}

function isRoomNotFoundError(error: unknown): boolean {
  return error instanceof Error && error.message === ROOM_NOT_FOUND_MESSAGE;
}

function isCreatedRoom(value: unknown): value is { roomCode: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    "roomCode" in value &&
    typeof value.roomCode === "string" &&
    ROOM_CODE_PATTERN.test(value.roomCode)
  );
}

function subscribeToProfileStorage(listener: () => void): () => void {
  window.addEventListener(PROFILE_STORAGE_EVENT, listener);
  return () => {
    window.removeEventListener(PROFILE_STORAGE_EVENT, listener);
  };
}

function getProfileSnapshot(): string {
  try {
    return window.localStorage.getItem(PROFILE_STORAGE_KEY) ?? PROFILE_EMPTY;
  } catch {
    return PROFILE_STORAGE_ERROR;
  }
}

function getServerProfileSnapshot(): string {
  return PROFILE_LOADING;
}

function parseProfileSnapshot(snapshot: string): {
  profile: PlayerProfile | null;
  error: string;
} {
  if (snapshot === PROFILE_LOADING || snapshot === PROFILE_EMPTY) {
    return { profile: null, error: "" };
  }
  if (snapshot === PROFILE_STORAGE_ERROR) {
    return {
      profile: null,
      error: "Browser storage is unavailable. Your profile may not be saved.",
    };
  }

  try {
    const parsed: unknown = JSON.parse(snapshot);
    if (isPlayerProfile(parsed)) {
      return { profile: parsed, error: "" };
    }

    const migratedProfile = migrateLegacyPlayerProfile(parsed);
    if (migratedProfile) {
      return { profile: migratedProfile, error: "" };
    }

    return {
      profile: null,
      error: "Your saved crew profile is invalid. Set it again to continue.",
    };
  } catch {
    return {
      profile: null,
      error: "Your saved crew profile could not be read. Set it again to continue.",
    };
  }
}

