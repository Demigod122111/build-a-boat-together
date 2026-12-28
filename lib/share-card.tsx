import { readFile } from "node:fs/promises";
import { join } from "node:path";

type ShareCardProps = {
  roomCode?: string;
};

const logoData = await readFile(
  join(process.cwd(), "public", "logo.png"),
  "base64",
);
const logoSrc = `data:image/png;base64,${logoData}`;

export function ShareCard({ roomCode }: ShareCardProps) {
  return (
    <div
      style={{
        alignItems: "center",
        backgroundColor: "#102220",
        color: "#f7f3e8",
        display: "flex",
        height: "100%",
        justifyContent: "space-between",
        overflow: "hidden",
        padding: "64px 76px",
        position: "relative",
        width: "100%",
      }}
    >
      <div
        style={{
          backgroundColor: "#1d4037",
          borderRadius: "50%",
          height: 560,
          position: "absolute",
          right: -100,
          top: -210,
          width: 560,
        }}
      />
      <div
        style={{
          backgroundColor: "#d8a94d",
          borderRadius: "50%",
          bottom: -180,
          height: 360,
          opacity: 0.9,
          position: "absolute",
          right: 200,
          width: 360,
        }}
      />
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          height: "100%",
          justifyContent: "space-between",
          position: "relative",
          width: roomCode ? "68%" : "100%",
        }}
      >
        <div style={{ alignItems: "center", display: "flex", gap: 12 }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse needs the embedded logo data URI. */}
          <img
            alt=""
            height={68}
            src={logoSrc}
            style={{ objectFit: "contain" }}
            width={68}
          />
          <div style={{ display: "flex", flexDirection: "column" }}>
            <span style={{ fontSize: 23, fontWeight: 800, letterSpacing: 3 }}>
              ZOSENSHIYO
            </span>
            <span
              style={{
                color: "#bed0c5",
                fontSize: 13,
                fontWeight: 600,
                letterSpacing: 2,
                marginTop: 5,
              }}
            >
              BUILD A BOAT TOGETHER
            </span>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column" }}>
          <span
            style={{
              color: "#e5bd5b",
              fontSize: 17,
              fontWeight: 800,
              letterSpacing: 3,
              marginBottom: 16,
            }}
          >
            {roomCode ? "CREW INVITE" : "CO-OP ISLAND ESCAPE"}
          </span>
          <span
            style={{
              fontSize: roomCode ? 60 : 66,
              fontWeight: 800,
              letterSpacing: -2,
              lineHeight: 1.05,
            }}
          >
            {roomCode ? "Your crew is waiting." : "Stranded together. Build a way out."}
          </span>
          <span
            style={{
              color: "#d0ddd5",
              fontSize: 24,
              lineHeight: 1.4,
              marginTop: 18,
              maxWidth: 700,
            }}
          >
            Scavenge, build one shared boat, and choose when to escape.
          </span>
        </div>

        <span
          style={{
            color: "#bed0c5",
            fontSize: 16,
            fontWeight: 700,
            letterSpacing: 2,
          }}
        >
          1–3 PLAYERS · PLAY IN YOUR BROWSER
        </span>
      </div>

      {roomCode ? (
        <div
          style={{
            alignItems: "flex-start",
            backgroundColor: "#f7f3e8",
            borderRadius: 22,
            color: "#102220",
            display: "flex",
            flexDirection: "column",
            padding: "27px 28px",
            position: "relative",
            width: 270,
          }}
        >
          <span
            style={{
              color: "#477064",
              fontSize: 15,
              fontWeight: 800,
              letterSpacing: 2,
            }}
          >
            ROOM CODE
          </span>
          <span
            style={{
              fontSize: 37,
              fontWeight: 800,
              letterSpacing: 3,
              marginTop: 12,
            }}
          >
            {roomCode}
          </span>
          <span
            style={{
              color: "#477064",
              fontSize: 17,
              fontWeight: 700,
              marginTop: 14,
            }}
          >
            JOIN THE CREW →
          </span>
        </div>
      ) : (
        <div
          style={{
            alignItems: "center",
            border: "2px solid rgba(247,243,232,0.5)",
            borderRadius: 22,
            color: "#f7f3e8",
            display: "flex",
            fontSize: 22,
            fontWeight: 800,
            justifyContent: "center",
            letterSpacing: 2,
            padding: "24px 28px",
            position: "absolute",
            right: 76,
            top: 72,
          }}
        >
          SCAVENGE · BUILD · ESCAPE
        </div>
      )}
    </div>
  );
}
