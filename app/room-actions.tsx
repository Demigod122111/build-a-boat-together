"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { useRouter, useSearchParams } from "next/navigation";
import { MAX_PLAYERS_PER_ROOM } from "@/lib/room-config";
import { getSavedRoomResumeToken } from "@/lib/room-session";
import styles from "./page.module.css";

const REALTIME_ENDPOINT = process.env.NEXT_PUBLIC_REALTIME_URL?.replace(
  /\/+$/,
  "",
);
const ROOM_CODE_PATTERN = /^[A-Z0-9]{6}$/;

interface CreatedRoom {
  roomCode: string;
}

interface RoomStatus {
  roomCode: string;
  playerCount: number;
  maxPlayers: number;
  started: boolean;
  canReconnect: boolean;
}

type RoomPhase = "idle" | "creating" | "joining";

export default function RoomActions() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const inviteCode = searchParams.get("room");
  const prefersReducedMotion = useReducedMotion();
  const [roomCode, setRoomCode] = useState(() =>
    normalizeRoomCode(inviteCode ?? ""),
  );
  const [phase, setPhase] = useState<RoomPhase>("idle");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [error, setError] = useState(() =>
    inviteCode && !ROOM_CODE_PATTERN.test(normalizeRoomCode(inviteCode))
      ? "This invite link does not contain a valid 6-character room code."
      : "",
  );
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  const openDialog = useCallback(() => {
    if (dialogRef.current && !dialogRef.current.open) {
      dialogRef.current.show();
      setDialogOpen(true);
    }
  }, []);

  useEffect(() => {
    if (inviteCode || window.location.hash === "#rooms") {
      openDialog();
    }

    function handleHashChange(): void {
      if (window.location.hash === "#rooms") {
        openDialog();
      }
    }

    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, [inviteCode, openDialog]);

  useEffect(() => {
    if (!dialogOpen) {
      return;
    }

    const scrollPosition = { x: window.scrollX, y: window.scrollY };
    let restoringScroll = false;

    function preventBackgroundScroll(event: WheelEvent | TouchEvent): void {
      const target = event.target;
      if (!(target instanceof Node && dialogRef.current?.contains(target))) {
        event.preventDefault();
      }
    }

    function preventBackgroundKeyboardScroll(event: KeyboardEvent): void {
      const target = event.target;
      const isInteractiveTarget =
        target instanceof HTMLElement &&
        target.matches("button, a, input, textarea, select, [role='button']");
      const scrollKeys = [
        "ArrowDown",
        "ArrowUp",
        "End",
        "Home",
        "PageDown",
        "PageUp",
        " ",
      ];

      if (
        scrollKeys.includes(event.key) &&
        !dialogRef.current?.contains(document.activeElement) &&
        !(event.key === " " && isInteractiveTarget)
      ) {
        event.preventDefault();
      }
    }

    function keepBackgroundScrollPosition(): void {
      if (
        restoringScroll ||
        (window.scrollX === scrollPosition.x &&
          window.scrollY === scrollPosition.y)
      ) {
        return;
      }

      restoringScroll = true;
      window.scrollTo(scrollPosition.x, scrollPosition.y);
      window.requestAnimationFrame(() => {
        restoringScroll = false;
      });
    }

    function preventBackgroundAnchorScroll(event: MouseEvent): void {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const target = event.target;
      if (!(target instanceof Element)) {
        return;
      }

      const link = target.closest("a[href]");
      if (
        !(link instanceof HTMLAnchorElement) ||
        dialogRef.current?.contains(link) ||
        (link.target && link.target !== "_self") ||
        link.hasAttribute("download")
      ) {
        return;
      }

      const destination = new URL(link.href);
      if (
        destination.origin !== window.location.origin ||
        destination.pathname !== window.location.pathname ||
        destination.search !== window.location.search ||
        !destination.hash
      ) {
        return;
      }

      event.preventDefault();
      if (destination.href !== window.location.href) {
        window.history.pushState(null, "", destination);
      }
    }

    window.addEventListener("wheel", preventBackgroundScroll, {
      passive: false,
    });
    window.addEventListener("touchmove", preventBackgroundScroll, {
      passive: false,
    });
    window.addEventListener("keydown", preventBackgroundKeyboardScroll);
    window.addEventListener("click", preventBackgroundAnchorScroll, true);
    window.addEventListener("scroll", keepBackgroundScrollPosition, {
      capture: true,
      passive: true,
    });

    return () => {
      window.removeEventListener("wheel", preventBackgroundScroll);
      window.removeEventListener("touchmove", preventBackgroundScroll);
      window.removeEventListener("keydown", preventBackgroundKeyboardScroll);
      window.removeEventListener("click", preventBackgroundAnchorScroll, true);
      window.removeEventListener("scroll", keepBackgroundScrollPosition, true);
    };
  }, [dialogOpen]);

  const joinRoom = useCallback(
    async (requestedCode: string): Promise<void> => {
      const code = normalizeRoomCode(requestedCode);
      if (!ROOM_CODE_PATTERN.test(code)) {
        setError("Enter the 6-letter or number code from your invite.");
        return;
      }

      if (!REALTIME_ENDPOINT) {
        setError(
          "Room service is not configured. Set NEXT_PUBLIC_REALTIME_URL and restart the app.",
        );
        return;
      }

      setRoomCode(code);
      setPhase("joining");
      setError("");

      try {
        const resumeToken = getSavedRoomResumeToken(code);
        const headers = new Headers();
        if (resumeToken) {
          headers.set("X-Room-Resume-Token", resumeToken);
        }
        const response = await fetch(
          `${REALTIME_ENDPOINT}/api/rooms/${code}`,
          { cache: "no-store", headers },
        );
        const payload: unknown = await readJson(response);

        if (!response.ok) {
          throw new Error(getApiError(payload, "That room could not be found."));
        }

        if (!isRoomStatus(payload)) {
          throw new Error("The room service returned an invalid response.");
        }
        if (payload.started && !payload.canReconnect) {
          throw new Error(
            "That crew has already started. Rejoin from the browser that joined before the game began.",
          );
        }
        if (
          payload.playerCount >= payload.maxPlayers &&
          !payload.canReconnect
        ) {
          throw new Error("That room is full. Ask the host for another invite.");
        }

        setPhase("idle");
        router.push(`/room/${code}`);
      } catch (joinError) {
        setPhase("idle");
        setError(getErrorMessage(joinError));
      }
    },
    [router],
  );

  async function createRoom(): Promise<void> {
    if (!REALTIME_ENDPOINT) {
      setError(
        "Room service is not configured. Set NEXT_PUBLIC_REALTIME_URL and restart the app.",
      );
      return;
    }

    setPhase("creating");
    setError("");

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

      setPhase("idle");
      router.push(`/room/${payload.roomCode}`);
    } catch (createError) {
      setPhase("idle");
      setError(getErrorMessage(createError));
    }
  }

  async function handleJoin(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    await joinRoom(roomCode);
  }

  function closeDialog(): void {
    setDialogOpen(false);
    if (window.location.hash === "#rooms") {
      const url = new URL(window.location.href);
      url.hash = "";
      window.history.replaceState(null, "", url);
    }
  }

  const busy = phase !== "idle";

  return (
    <>
      {dialogOpen && <div aria-hidden="true" className={styles.roomOverlay} />}
      <motion.dialog
        animate={
          dialogOpen
            ? { opacity: 1, scale: 1, y: 0 }
            : { opacity: 0, scale: 0.96, y: 18 }
        }
        aria-labelledby="room-section-title"
        className={styles.roomDialog}
        id="rooms"
        initial={{ opacity: 0, scale: 0.96, y: 18 }}
        onCancel={(event) => {
          if (busy) {
            event.preventDefault();
          }
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget && !busy) {
            event.currentTarget.close();
          }
        }}
        onClose={closeDialog}
        ref={dialogRef}
        transition={
          prefersReducedMotion
            ? { duration: 0 }
            : { type: "spring", stiffness: 320, damping: 26, mass: 0.85 }
        }
      >
        <button
          aria-label="Close room dialog"
          className={styles.roomDialogClose}
          disabled={busy}
          onClick={() => dialogRef.current?.close()}
          type="button"
        >
          <span aria-hidden="true">×</span>
        </button>
        <div className={styles.roomDialogContent}>
          <section
            className={styles.roomSection}
            aria-labelledby="room-section-title"
          >
            <div className={styles.roomIntro}>
              <p className={styles.eyebrow}>
                <span className={styles.eyebrowMark} />
                PRIVATE CREW ROOMS
              </p>
              <h2 id="room-section-title">
                Get your crew
                <br />
                <span>on the island.</span>
              </h2>
              <p>
                Create a room and invite one or two friends, or join with their
                six-character code.
              </p>
            </div>

            <div className={styles.roomChoices}>
              <motion.article
                animate={
                  dialogOpen ? { opacity: 1, y: 0 } : { opacity: 0, y: 14 }
                }
                className={styles.roomCard}
                initial={{ opacity: 0, y: 14 }}
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { type: "spring", stiffness: 280, damping: 24, delay: 0.1 }
                }
                whileHover={prefersReducedMotion ? undefined : { y: -4 }}
              >
                <div
                  className={`${styles.roomCardIcon} ${styles.hostIcon}`}
                  aria-hidden="true"
                >
                  <svg viewBox="0 0 48 48" fill="none">
                    <path d="M24 7v25" stroke="currentColor" strokeWidth="3" />
                    <path d="M21 11 9 29h12V11Z" fill="#F2C653" />
                    <path d="m27 16 13 14H27V16Z" fill="#F27A59" />
                    <path
                      d="M8 34c5 0 5 4 10 4s5-4 10-4 5 4 10 4"
                      stroke="currentColor"
                      strokeWidth="3"
                      strokeLinecap="round"
                    />
                  </svg>
                </div>
                <p className={styles.roomCardKicker}>START A CREW</p>
                <h3>Create a room</h3>
                <p className={styles.roomCardDescription}>
                  Get a private code and invite link. You&apos;ll join the room
                  as its first player.
                </p>
                <button
                  className={styles.roomButton}
                  type="button"
                  onClick={() => void createRoom()}
                  disabled={busy || !REALTIME_ENDPOINT}
                >
                  {phase === "creating" ? "Creating room…" : "Create a room"}
                  <span aria-hidden="true">→</span>
                </button>
              </motion.article>

              <motion.article
                animate={
                  dialogOpen ? { opacity: 1, y: 0 } : { opacity: 0, y: 14 }
                }
                className={`${styles.roomCard} ${styles.joinCard}`}
                initial={{ opacity: 0, y: 14 }}
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { type: "spring", stiffness: 280, damping: 24, delay: 0.18 }
                }
                whileHover={prefersReducedMotion ? undefined : { y: -4 }}
              >
                <div
                  className={`${styles.roomCardIcon} ${styles.joinIcon}`}
                  aria-hidden="true"
                >
                  <svg viewBox="0 0 48 48" fill="none">
                    <circle cx="18" cy="17" r="7" fill="currentColor" />
                    <circle cx="31" cy="20" r="6" fill="currentColor" />
                    <path
                      d="M6 38c0-7 5-12 12-12s12 5 12 12H6Z"
                      fill="currentColor"
                    />
                    <path
                      d="M29 27c7-2 13 3 13 11H32"
                      stroke="currentColor"
                      strokeWidth="3"
                      strokeLinecap="round"
                    />
                  </svg>
                </div>
                <p className={styles.roomCardKicker}>JOIN YOUR CREW</p>
                <h3>Enter a room code</h3>
                <form className={styles.joinForm} onSubmit={handleJoin}>
                  <label htmlFor="room-code">Six letters or numbers</label>
                  <div className={styles.codeEntry}>
                    <input
                      autoComplete="one-time-code"
                      autoFocus={Boolean(inviteCode)}
                      id="room-code"
                      inputMode="text"
                      maxLength={6}
                      name="room-code"
                      onChange={(event) =>
                        setRoomCode(normalizeRoomCode(event.target.value))
                      }
                      pattern="[A-Za-z0-9]{6}"
                      placeholder="ABC123"
                      required
                      spellCheck={false}
                      value={roomCode}
                    />
                    <button
                      className={styles.roomButton}
                      type="submit"
                      disabled={
                        busy || roomCode.length !== 6 || !REALTIME_ENDPOINT
                      }
                    >
                      {phase === "joining" ? "Joining…" : "Join room"}
                      <span aria-hidden="true">→</span>
                    </button>
                  </div>
                </form>
              </motion.article>
            </div>

            {!REALTIME_ENDPOINT && (
              <p className={styles.configNotice} role="status">
                Room service needs <code>NEXT_PUBLIC_REALTIME_URL</code>. Add it
                to <code>.env.local</code> and restart the app.
              </p>
            )}
            {error && (
              <p className={styles.roomError} role="alert">
                {error}
              </p>
            )}
          </section>
        </div>
      </motion.dialog>
    </>
  );
}

function normalizeRoomCode(value: string): string {
  return value.replace(/[^A-Za-z0-9]/g, "").slice(0, 6).toUpperCase();
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function isCreatedRoom(value: unknown): value is CreatedRoom {
  return (
    typeof value === "object" &&
    value !== null &&
    "roomCode" in value &&
    typeof value.roomCode === "string" &&
    ROOM_CODE_PATTERN.test(value.roomCode)
  );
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
    typeof value.canReconnect === "boolean"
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

function getErrorMessage(error: unknown): string {
  if (error instanceof TypeError) {
    return "Could not reach the room service. Check your connection and try again.";
  }
  return error instanceof Error ? error.message : "The room request failed.";
}
