import { ImageResponse } from "next/og";
import { ShareCard } from "@/lib/share-card";

export const alt = "A Zosenshiyo room invitation with a room code to join the crew.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function OpenGraphImage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const roomCode = /^[A-Za-z0-9]{6}$/.test(code) ? code.toUpperCase() : "------";

  return new ImageResponse(<ShareCard roomCode={roomCode} />, size);
}
