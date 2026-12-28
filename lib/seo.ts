import {
  MAX_PLAYERS_PER_ROOM,
  MIN_PLAYERS_TO_START,
} from "./room-config";

const configuredSiteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
const parsedSiteUrl = new URL(configuredSiteUrl);

if (parsedSiteUrl.protocol !== "http:" && parsedSiteUrl.protocol !== "https:") {
  throw new Error("NEXT_PUBLIC_SITE_URL must use http or https.");
}

export const SITE_URL = new URL(parsedSiteUrl.origin);
export const SITE_DESCRIPTION =
  `A ${MIN_PLAYERS_TO_START}–${MAX_PLAYERS_PER_ROOM} player co-op island escape game. ` +
  "Scavenge for supplies, build one shared boat, and choose when to launch.";
export const SOCIAL_PREVIEW_IMAGE = {
  url: "/share-preview.png",
  width: 1200,
  height: 630,
  alt: "Zosenshiyo, a cooperative island escape game: scavenge, build one shared boat, and escape together.",
};
