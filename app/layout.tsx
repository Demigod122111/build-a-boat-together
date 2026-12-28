import type { Metadata } from "next";
import {
  MAX_PLAYERS_PER_ROOM,
  MIN_PLAYERS_TO_START,
} from "@/lib/room-config";
import "./globals.css";

export const metadata: Metadata = {
  title: "Zosenshiyo — Co-op Island Escape Game",
  description: `A ${MIN_PLAYERS_TO_START}–${MAX_PLAYERS_PER_ROOM} player co-op escape game. Scavenge an island, build one shared boat, and decide together when to launch.`,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body>{children}</body>
    </html>
  );
}
