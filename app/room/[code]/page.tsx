import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { SOCIAL_PREVIEW_IMAGE } from "@/lib/seo";
import RoomLobby from "./room-lobby";
import styles from "./room.module.css";

const ROOM_CODE_PATTERN = /^[A-Za-z0-9]{6}$/;
const ROOM_INVITE_TITLE = "Join a Zosenshiyo crew";
const ROOM_INVITE_DESCRIPTION =
  "A friend invited you to a co-op island escape. Scavenge, build one shared boat, and launch together.";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ code: string }>;
}): Promise<Metadata> {
  const { code } = await params;
  if (!ROOM_CODE_PATTERN.test(code)) {
    notFound();
  }

  const inviteUrl = `/room/${code.toUpperCase()}`;

  return {
    title: ROOM_INVITE_TITLE,
    description: ROOM_INVITE_DESCRIPTION,
    alternates: {
      canonical: null,
    },
    openGraph: {
      type: "website",
      siteName: "Zosenshiyo",
      title: ROOM_INVITE_TITLE,
      description: ROOM_INVITE_DESCRIPTION,
      url: inviteUrl,
      images: [SOCIAL_PREVIEW_IMAGE],
    },
    twitter: {
      card: "summary_large_image",
      title: ROOM_INVITE_TITLE,
      description: ROOM_INVITE_DESCRIPTION,
      images: [SOCIAL_PREVIEW_IMAGE],
    },
    robots: {
      index: false,
      follow: false,
    },
  };
}

export default function RoomPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main className={styles.page}>
          <div className={styles.loadingCard}>Loading your crew room…</div>
        </main>
      }
    >
      <RoomPageContent params={params} />
    </Suspense>
  );
}

async function RoomPageContent({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  if (!ROOM_CODE_PATTERN.test(code)) {
    notFound();
  }

  return <RoomLobby key={code} roomCode={code.toUpperCase()} />;
}
