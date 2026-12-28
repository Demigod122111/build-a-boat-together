import { Suspense } from "react";
import { notFound } from "next/navigation";
import RoomLobby from "./room-lobby";
import styles from "./room.module.css";

const ROOM_CODE_PATTERN = /^[A-Za-z0-9]{6}$/;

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
