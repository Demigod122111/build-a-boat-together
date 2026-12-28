import { ImageResponse } from "next/og";
import { ShareCard } from "@/lib/share-card";

export const alt =
  "Zosenshiyo, a cooperative island escape game: scavenge, build one shared boat, and escape together.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(<ShareCard />, size);
}
