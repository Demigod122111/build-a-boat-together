import { isRoomResumeToken } from "./room-profile";

const ROOM_RESUME_TOKEN_STORAGE_PREFIX = "zosenshiyo-room-resume-token:";

export function getSavedRoomResumeToken(roomCode: string): string | null {
  try {
    const resumeToken = window.localStorage.getItem(
      `${ROOM_RESUME_TOKEN_STORAGE_PREFIX}${roomCode}`,
    );
    return isRoomResumeToken(resumeToken) ? resumeToken : null;
  } catch {
    return null;
  }
}

export function createRoomResumeToken(): string {
  return crypto.randomUUID();
}

export function saveRoomResumeToken(
  roomCode: string,
  resumeToken: string,
): boolean {
  if (!isRoomResumeToken(resumeToken)) {
    return false;
  }

  try {
    window.localStorage.setItem(
      `${ROOM_RESUME_TOKEN_STORAGE_PREFIX}${roomCode}`,
      resumeToken,
    );
    return true;
  } catch {
    return false;
  }
}
