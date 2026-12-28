import { useId } from "react";
import {
  DEFAULT_PLAYER_SKIN_TONE,
  PLAYER_SKIN_TONES,
  type PlayerAvatar,
  type PlayerSkinTone,
} from "@/lib/room-profile";

type HairStyle = "swept" | "braids" | "curls" | "ponytail" | "short" | "topknot";
type Accessory = "hat" | "bandana" | "goggles" | "feather" | "diver" | "lamp";

interface CharacterArt {
  background: string;
  water: string;
  clothes: string;
  accent: string;
  hair: string;
  hairStyle: HairStyle;
  accessory: Accessory;
}

const CHARACTER_ART: Record<PlayerAvatar, CharacterArt> = {
  captain: {
    background: "#d8f0e5",
    water: "#58aaa0",
    clothes: "#246d68",
    accent: "#f2c653",
    hair: "#302b2a",
    hairStyle: "swept",
    accessory: "hat",
  },
  navigator: {
    background: "#f8e6bf",
    water: "#dc8069",
    clothes: "#2d817d",
    accent: "#f27a59",
    hair: "#49332f",
    hairStyle: "braids",
    accessory: "bandana",
  },
  shipwright: {
    background: "#c5e1c8",
    water: "#82bdb0",
    clothes: "#d8845f",
    accent: "#f2c653",
    hair: "#332d2a",
    hairStyle: "curls",
    accessory: "goggles",
  },
  scout: {
    background: "#d8e9dc",
    water: "#73aaa0",
    clothes: "#557a5f",
    accent: "#f2c653",
    hair: "#332a27",
    hairStyle: "ponytail",
    accessory: "feather",
  },
  diver: {
    background: "#c6e8e4",
    water: "#529ca4",
    clothes: "#397585",
    accent: "#f27a59",
    hair: "#3a302d",
    hairStyle: "short",
    accessory: "diver",
  },
  tinkerer: {
    background: "#f3e5b9",
    water: "#9bbd91",
    clothes: "#537365",
    accent: "#f27a59",
    hair: "#49332f",
    hairStyle: "topknot",
    accessory: "lamp",
  },
};

export function AvatarPortrait({
  avatar,
  skinTone,
  size,
}: {
  avatar: PlayerAvatar;
  skinTone: PlayerSkinTone;
  size: number;
}) {
  const clipId = `avatar-clip-${useId().replace(/:/g, "")}`;
  const art = CHARACTER_ART[avatar];
  const skin =
    PLAYER_SKIN_TONES.find((tone) => tone.id === skinTone) ??
    PLAYER_SKIN_TONES.find((tone) => tone.id === DEFAULT_PLAYER_SKIN_TONE)!;

  return (
    <svg
      aria-hidden="true"
      focusable="false"
      height={size}
      viewBox="0 0 128 128"
      width={size}
    >
      <defs>
        <clipPath id={clipId}>
          <circle cx="64" cy="64" r="59" />
        </clipPath>
      </defs>
      <circle cx="64" cy="64" r="61" fill="#183a36" />
      <g clipPath={`url(#${clipId})`}>
        <path d="M0 0h128v128H0z" fill={art.background} />
        <circle cx="96" cy="29" r="13" fill="#fff3d4" opacity=".8" />
        <path d="M0 82c19-8 34-7 51 0s35 8 77-2v48H0z" fill={art.water} />
        <path
          d="M17 130c2-20 13-31 31-35l16-4 16 4c18 4 29 15 31 35z"
          fill={art.clothes}
        />
        <path d="M52 91h24v17H52z" fill={skin.color} />
        <path d="m48 94 16 13 16-13 9 8-25 23-25-23z" fill={art.accent} />
        {renderBackHair(art.hairStyle, art.hair)}
        <path d="M39 57c-5-3-7 2-5 8 1 4 4 6 7 5m49-13c5-3 7 2 5 8-1 4-4 6-7 5" fill={skin.color} />
        <ellipse cx="64" cy="59" rx="22" ry="29" fill={skin.color} />
        {renderFrontHair(art.hairStyle, art.hair)}
        <path
          d="M49 59c3-2 7-2 10 0m10 0c3-2 7-2 10 0"
          fill="none"
          stroke="#56392f"
          strokeLinecap="round"
          strokeWidth="2.5"
        />
        <ellipse cx="55" cy="65" rx="2.4" ry="3" fill="#183a36" />
        <ellipse cx="75" cy="65" rx="2.4" ry="3" fill="#183a36" />
        <path
          d="m63 67-2 8 5 1m-10 7c5 4 11 4 16 0"
          fill="none"
          stroke="#87513e"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2"
        />
        {renderAccessory(art.accessory, art.accent, art.hair)}
      </g>
      <circle
        cx="64"
        cy="64"
        r="60"
        fill="none"
        stroke="#183a36"
        strokeWidth="4"
      />
    </svg>
  );
}

function renderBackHair(style: HairStyle, color: string) {
  if (style === "braids") {
    return (
      <>
        <path d="M39 50c-6-20 4-34 25-35 22 0 32 15 25 36l-2 35-12 8-2-42-21-9-13 11-2 37-11-8z" fill={color} />
        <path d="M83 76c10 9 9 20 1 28-5 5-9 10-7 17" fill="none" stroke={color} strokeLinecap="round" strokeWidth="8" />
      </>
    );
  }
  if (style === "ponytail") {
    return (
      <>
        <path d="M81 35c17-8 23 5 17 15-3 5-7 7-12 8" fill={color} />
        <path d="M39 51c-5-19 4-33 25-34 20 0 29 15 25 35l-5 16-8-20-24-9-12 18z" fill={color} />
      </>
    );
  }
  if (style === "topknot") {
    return (
      <>
        <circle cx="65" cy="23" r="11" fill={color} />
        <path d="M39 51c-5-19 5-33 25-34 18 0 28 13 25 31l-8 10-5-14-20-5-14 16z" fill={color} />
      </>
    );
  }
  if (style === "curls") {
    return (
      <>
        <path d="M39 54c-5-19 4-33 25-34 20 0 30 14 25 34l-8 10-4-16-28-1-8 17z" fill={color} />
        {[42, 52, 63, 74, 84].map((x, index) => (
          <circle
            cx={x}
            cy={index === 2 ? 24 : 29 + (index % 2) * 3}
            fill={color}
            key={x}
            r="8"
          />
        ))}
      </>
    );
  }
  if (style === "short") {
    return (
      <path d="M40 52c-5-19 4-34 23-35 18-1 29 12 27 30l-8-4-4 9-7-8-7 5-6-9-8 13-5-6z" fill={color} />
    );
  }
  return (
    <path d="M39 51c-5-19 4-34 24-35 20 0 30 14 26 34l-10 8-3-13-19-4-12 16z" fill={color} />
  );
}

function renderFrontHair(style: HairStyle, color: string) {
  if (style === "braids") {
    return <path d="M40 46c5-17 14-24 26-24 13 0 21 9 23 23-8-2-15-7-19-14-9 9-18 13-30 15z" fill={color} />;
  }
  if (style === "ponytail") {
    return <path d="M39 48c4-17 14-25 26-25 14 0 22 9 24 24-10-1-16-6-20-13-8 9-17 13-30 14z" fill={color} />;
  }
  if (style === "topknot") {
    return <path d="M40 48c4-17 14-25 25-25 14 0 22 9 24 23-9 1-15-4-20-12-8 9-17 13-29 14z" fill={color} />;
  }
  if (style === "curls") {
    return <path d="M39 48c2-16 12-24 25-24 13 0 23 9 25 25-8 0-13-5-16-11-4 5-9 8-14 8-5 0-10-3-13-8-2 5-4 8-7 10z" fill={color} />;
  }
  if (style === "short") {
    return <path d="M40 47c2-16 11-24 24-24s22 8 25 24l-8-3-5 8-8-10-7 8-8-9-6 10z" fill={color} />;
  }
  return <path d="M38 47c1-18 12-27 26-27 15 0 25 10 26 27-9-2-15-7-19-14-8 9-18 13-33 14z" fill={color} />;
}

function renderAccessory(accessory: Accessory, accent: string, hair: string) {
  if (accessory === "hat") {
    return (
      <>
        <path d="M38 43c2-12 12-19 26-19s24 7 26 19c-17 5-35 5-52 0z" fill="#f2c653" />
        <path d="M34 43c17 6 43 6 60 0" fill="none" stroke={hair} strokeLinecap="round" strokeWidth="4" />
      </>
    );
  }
  if (accessory === "bandana") {
    return <path d="M39 40c14 6 36 6 50 0l-2 7c-15 6-31 6-46 0z" fill={accent} />;
  }
  if (accessory === "goggles") {
    return (
      <>
        <path d="M39 45h50" fill="none" stroke={hair} strokeWidth="3" />
        <circle cx="52" cy="45" r="7" fill="#d9eee2" fillOpacity=".85" stroke={accent} strokeWidth="3" />
        <circle cx="76" cy="45" r="7" fill="#d9eee2" fillOpacity=".85" stroke={accent} strokeWidth="3" />
      </>
    );
  }
  if (accessory === "feather") {
    return (
      <>
        <path d="M43 40c-5-13 1-22 14-27-1 10-3 18-9 25" fill={accent} />
        <path d="m45 39 9-17" fill="none" stroke={hair} strokeLinecap="round" strokeWidth="2" />
      </>
    );
  }
  if (accessory === "diver") {
    return (
      <>
        <path d="M37 62h54" fill="none" stroke={accent} strokeWidth="3" />
        <circle cx="52" cy="63" r="9" fill="#b9e5e4" fillOpacity=".8" stroke={hair} strokeWidth="3" />
        <circle cx="76" cy="63" r="9" fill="#b9e5e4" fillOpacity=".8" stroke={hair} strokeWidth="3" />
      </>
    );
  }
  return (
    <>
      <path d="M42 39c4-7 12-11 22-11s18 4 22 11" fill="none" stroke={hair} strokeLinecap="round" strokeWidth="6" />
      <circle cx="64" cy="31" r="7" fill={accent} stroke={hair} strokeWidth="3" />
    </>
  );
}
