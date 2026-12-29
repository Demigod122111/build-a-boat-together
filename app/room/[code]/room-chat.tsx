"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { MAX_CHAT_MESSAGE_LENGTH, type ChatMessage } from "@/lib/room-profile";
import { playGameSound } from "@/lib/game-audio";
import styles from "./room-chat.module.css";

export interface ChatQuickPing {
  label: string;
  message: string;
}

interface RoomChatProps {
  canSend?: boolean;
  clientId: string;
  messages: ChatMessage[];
  onOpenChange?: (open: boolean) => void;
  onNotificationSoundError?: (error: unknown) => void;
  onSendMessage: (message: string, replyToId?: string) => void;
  open?: boolean;
  placement: "game" | "lobby" | "ending";
  quickPings?: ChatQuickPing[];
  reducedMotion?: boolean;
  soundEffectsEnabled?: boolean;
  soundEffectsVolume?: number;
  unavailableMessage?: string;
}

export function RoomChat({
  canSend = true,
  clientId,
  messages,
  onOpenChange,
  onNotificationSoundError,
  onSendMessage,
  open,
  placement,
  quickPings = [],
  reducedMotion,
  soundEffectsEnabled = false,
  soundEffectsVolume = 0.8,
  unavailableMessage,
}: RoomChatProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isOpen = open ?? uncontrolledOpen;
  const changeOpen = useCallback(
    (nextOpen: boolean) => {
      if (open === undefined) {
        setUncontrolledOpen(nextOpen);
      }
      onOpenChange?.(nextOpen);
    },
    [onOpenChange, open],
  );
  const generatedId = useId();
  const panelId = `room-chat-${generatedId}`;
  const inputId = `${panelId}-input`;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const messageListRef = useRef<HTMLDivElement>(null);
  const touchStartRef = useRef<{
    messageId: string;
    clientX: number;
    clientY: number;
  } | null>(null);
  const scrollTopRef = useRef(0);
  const wasOpenRef = useRef(false);
  const notificationPlayingRef = useRef(false);
  const lastNotifiedMessageIdRef = useRef(
    messages[messages.length - 1]?.id ?? null,
  );
  const lastScrolledMessageIdRef = useRef<string | null>(null);
  const [draft, setDraft] = useState("");
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [readMessageIds, setReadMessageIds] = useState<Set<string>>(
    () => new Set(),
  );
  const activeReplyingTo =
    replyingTo && messages.some((message) => message.id === replyingTo.id)
      ? replyingTo
      : null;
  const unreadCount = isOpen
    ? 0
    : messages.filter(
        (message) =>
          message.clientId !== clientId && !readMessageIds.has(message.id),
      ).length;
  const prefersReducedMotion = useReducedMotion();
  const shouldReduceMotion =
    reducedMotion ?? Boolean(prefersReducedMotion);

  const markVisibleMessagesAsRead = useCallback(() => {
    const messageList = messageListRef.current;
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

    const activeMessageIds = new Set(messages.map((message) => message.id));
    setReadMessageIds((current) => {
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
  }, [messages]);

  useLayoutEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      return;
    }
    if (!wasOpenRef.current) {
      const messageList = messageListRef.current;
      if (messageList) {
        messageList.scrollTop = scrollTopRef.current;
      }
      wasOpenRef.current = true;
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    function closeOnEscape(event: KeyboardEvent): void {
      if (event.key === "Escape") {
        changeOpen(false);
        triggerRef.current?.focus();
      }
    }

    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [changeOpen, isOpen]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const newestMessageId = messages[messages.length - 1]?.id ?? null;
    if (newestMessageId !== lastScrolledMessageIdRef.current) {
      endRef.current?.scrollIntoView({
        behavior: shouldReduceMotion ? "auto" : "smooth",
        block: "end",
      });
      lastScrolledMessageIdRef.current = newestMessageId;
    }
    const readFrame = window.requestAnimationFrame(markVisibleMessagesAsRead);
    return () => window.cancelAnimationFrame(readFrame);
  }, [isOpen, markVisibleMessagesAsRead, messages, shouldReduceMotion]);

  useEffect(() => {
    const newestMessageId = messages[messages.length - 1]?.id ?? null;
    const previousMessageId = lastNotifiedMessageIdRef.current;
    if (newestMessageId === previousMessageId) {
      return;
    }

    const previousIndex = previousMessageId
      ? messages.findIndex((message) => message.id === previousMessageId)
      : -1;
    const newestMessage = messages[messages.length - 1];
    const newMessages =
      previousIndex >= 0
        ? messages.slice(previousIndex + 1)
        : newestMessage
          ? [newestMessage]
          : [];
    lastNotifiedMessageIdRef.current = newestMessageId;

    if (
      !soundEffectsEnabled ||
      !onNotificationSoundError ||
      notificationPlayingRef.current ||
      !newMessages.some((message) => message.clientId !== clientId)
    ) {
      return;
    }

    notificationPlayingRef.current = true;
    void playGameSound("message", soundEffectsVolume)
      .catch(onNotificationSoundError)
      .finally(() => {
        notificationPlayingRef.current = false;
      });
  }, [
    clientId,
    messages,
    onNotificationSoundError,
    soundEffectsEnabled,
    soundEffectsVolume,
  ]);

  const closeChat = useCallback(() => {
    markVisibleMessagesAsRead();
    changeOpen(false);
    triggerRef.current?.focus();
  }, [changeOpen, markVisibleMessagesAsRead]);

  return (
    <div className={styles.chatRoot} data-placement={placement}>
      <button
        aria-controls={panelId}
        aria-expanded={isOpen}
        aria-label={
          unreadCount > 0
            ? `Crew chat, ${unreadCount} unread messages`
            : "Crew chat"
        }
        className={styles.chatToggle}
        onClick={() => {
          if (isOpen) {
            markVisibleMessagesAsRead();
          }
          changeOpen(!isOpen);
        }}
        ref={triggerRef}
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
        {unreadCount > 0 && (
          <span className={styles.chatUnreadBadge}>
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>
      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.section
            animate={{ opacity: 1, scale: 1, y: 0 }}
            aria-label="Crew chat"
            className={styles.chatPanel}
            exit={{ opacity: 0, scale: 0.97, y: -8 }}
            id={panelId}
            initial={
              shouldReduceMotion
                ? false
                : { opacity: 0, scale: 0.97, y: -8 }
            }
            role="region"
            transition={{
              duration: shouldReduceMotion ? 0 : 0.16,
              ease: "easeOut",
            }}
          >
            <div className={styles.chatHeading}>
              <p className={styles.chatKicker}>CREW CHANNEL</p>
              <button
                aria-label="Close crew chat"
                className={styles.chatClose}
                onClick={closeChat}
                type="button"
              >
                ×
              </button>
            </div>
            {quickPings.length > 0 && (
              <div
                aria-label="Quick crew signals"
                className={styles.chatQuickPings}
              >
                {quickPings.map((ping) => (
                  <button
                    disabled={!canSend}
                    key={ping.label}
                    onClick={() => onSendMessage(ping.message)}
                    type="button"
                  >
                    {ping.label}
                  </button>
                ))}
              </div>
            )}
            <div
              aria-label="Chat messages"
              aria-live="polite"
              aria-relevant="additions text"
              className={styles.chatMessageList}
              onScroll={(event) => {
                scrollTopRef.current = event.currentTarget.scrollTop;
                markVisibleMessagesAsRead();
              }}
              ref={messageListRef}
              role="log"
            >
              {messages.length === 0 ? (
                <p className={styles.chatEmpty}>
                  No messages yet. Send the first signal to your crew.
                </p>
              ) : (
                messages.map((message) => {
                  const sentAt = new Date(message.sentAt);
                  return (
                    <article
                      className={styles.chatMessage}
                      data-chat-message-id={message.id}
                      data-own={message.clientId === clientId}
                      key={message.id}
                      onTouchStart={(event) => {
                        if (event.touches.length !== 1) {
                          touchStartRef.current = null;
                          return;
                        }
                        const touch = event.touches[0];
                        if (touch) {
                          touchStartRef.current = {
                            messageId: message.id,
                            clientX: touch.clientX,
                            clientY: touch.clientY,
                          };
                        }
                      }}
                      onTouchEnd={(event) => {
                        const start = touchStartRef.current;
                        touchStartRef.current = null;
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
                        touchStartRef.current = null;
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
                })
              )}
              <div ref={endRef} />
            </div>
            <form
              className={styles.chatForm}
              onSubmit={(event) => {
                event.preventDefault();
                const message = draft.trim();
                if (!canSend || !message) {
                  return;
                }
                onSendMessage(message, activeReplyingTo?.id);
                setDraft("");
                setReplyingTo(null);
              }}
            >
              {activeReplyingTo && (
                <div className={styles.chatReplyPreview}>
                  <div>
                    <strong>Replying to {activeReplyingTo.playerName}</strong>
                    <p>{activeReplyingTo.message}</p>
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
              )}
              <label className={styles.chatInputLabel} htmlFor={inputId}>
                Message your crew
              </label>
              <div className={styles.chatComposer}>
                <textarea
                  disabled={!canSend}
                  id={inputId}
                  maxLength={MAX_CHAT_MESSAGE_LENGTH}
                  onChange={(event) => setDraft(event.currentTarget.value)}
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
                  value={draft}
                />
                <button
                  aria-label="Send message"
                  className={styles.chatSend}
                  disabled={!canSend || draft.trim().length === 0}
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
                  {draft.length}/{MAX_CHAT_MESSAGE_LENGTH}
                </span>
              </div>
              {!canSend && unavailableMessage && (
                <p className={styles.chatUnavailable} role="status">
                  {unavailableMessage}
                </p>
              )}
            </form>
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  );
}
