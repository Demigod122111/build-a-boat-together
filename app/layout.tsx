import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Zosenshiyo — Co-op Island Escape Game",
  description:
    "A 2–3 player co-op escape game. Scavenge an island, build one shared boat, and decide together when to launch.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body>{children}</body>
    </html>
  );
}
