import Image from "next/image";
import { Suspense } from "react";
import {
  MAX_PLAYERS_PER_ROOM,
  MIN_PLAYERS_TO_START,
} from "@/lib/room-config";
import { SITE_DESCRIPTION, SITE_URL } from "@/lib/seo";
import RoomActions from "./room-actions";
import styles from "./page.module.css";

const steps = [
  {
    number: "01",
    title: "Scavenge the island",
    description:
      "Search for wood, rope, cloth, and rare parts. Each search spends your crew's shared time.",
    icon: "blocks",
  },
  {
    number: "02",
    title: "Build one shared boat",
    description:
      "Craft stronger hull, steering, propulsion, and safety parts to improve your escape odds.",
    icon: "build",
  },
  {
    number: "03",
    title: "Choose when to launch",
    description:
      "Check your boat's seaworthiness, agree on the risk, and find out if your crew makes it home.",
    icon: "launch",
  },
] as const;

function ArrowIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className={styles.arrowIcon}
      fill="none"
    >
      <path
        d="M3.5 10h12m-5-5 5 5-5 5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function GameLogo({ className }: { className: string }) {
  return (
    <Image
      alt=""
      className={className}
      height={48}
      src="/logo.png"
      width={48}
    />
  );
}

function BuildScene() {
  return (
    <div
      className={styles.scene}
      role="img"
      aria-label="A crew-built boat made from colorful parts crossing the sea"
    >
      <svg
        viewBox="0 0 760 460"
        className={styles.sceneArt}
        aria-hidden="true"
        focusable="false"
      >
        <rect width="760" height="460" fill="#BCE4D7" />
        <circle cx="624" cy="93" r="44" fill="#F4CA55" />
        <path
          d="M85 130c0-15 12-27 27-27 7-18 33-20 43-3 16-2 29 10 29 25H85Z"
          fill="#F9F4E3"
        />
        <path
          d="M455 87c0-12 9-21 21-21 6-14 26-15 34-2 12-2 22 8 22 19h-77Z"
          fill="#F9F4E3"
        />
        <path
          d="M0 235c64-23 119-19 177 0s109 20 168 0 105-19 163 0 123 20 252-2v89H0v-87Z"
          fill="#8CCFC2"
        />
        <path
          d="M0 273c72-19 119-17 180 1s108 20 166 1 109-19 170 0 128 19 244-1v186H0V273Z"
          fill="#2D9D96"
        />
        <path
          d="M0 322c68-17 119-16 180 2s107 20 166 1 110-18 170 1 128 20 244-1"
          fill="none"
          stroke="#72C6B8"
          strokeWidth="8"
          strokeLinecap="round"
        />
        <path
          d="M55 382c56-13 100-11 149 2m345-5c45-11 84-10 123 2"
          fill="none"
          stroke="#72C6B8"
          strokeWidth="7"
          strokeLinecap="round"
        />
        <ellipse cx="379" cy="354" rx="173" ry="17" fill="#176D70" opacity=".3" />
        <path
          d="M246 299h273l-34 51c-5 8-14 13-24 13H299c-10 0-19-5-24-13l-29-51Z"
          fill="#183A36"
        />
        <path d="M255 304h255l-10 16H265l-10-16Z" fill="#F27A59" />
        <path d="M270 284h61v20h-61z" fill="#F2C653" stroke="#183A36" strokeWidth="4" />
        <path d="M331 284h58v20h-58z" fill="#F27A59" stroke="#183A36" strokeWidth="4" />
        <path d="M389 284h58v20h-58z" fill="#F2C653" stroke="#183A36" strokeWidth="4" />
        <path d="M447 284h53v20h-53z" fill="#87C9BD" stroke="#183A36" strokeWidth="4" />
        <path d="M300 251h58v33h-58z" fill="#87C9BD" stroke="#183A36" strokeWidth="4" />
        <path d="M358 251h61v33h-61z" fill="#F2C653" stroke="#183A36" strokeWidth="4" />
        <path d="M419 251h51v33h-51z" fill="#F27A59" stroke="#183A36" strokeWidth="4" />
        <path d="M329 220h53v31h-53z" fill="#F27A59" stroke="#183A36" strokeWidth="4" />
        <path d="M382 220h54v31h-54z" fill="#87C9BD" stroke="#183A36" strokeWidth="4" />
        <path d="M378 220V157" stroke="#183A36" strokeWidth="7" strokeLinecap="round" />
        <path d="M371 166 319 217h52v-51Z" fill="#F9F4E3" stroke="#183A36" strokeWidth="4" />
        <path d="m385 176 44 41h-44v-41Z" fill="#F2C653" stroke="#183A36" strokeWidth="4" />
        <path
          d="M291 338h181"
          stroke="#2D9D96"
          strokeWidth="5"
          strokeLinecap="round"
        />
        <path
          d="m175 207 8 12 14 2-10 9 2 14-13-7-13 7 3-14-11-9 14-2 6-12Z"
          fill="#F27A59"
        />
        <path
          d="m571 233 6 9 11 2-8 7 2 10-11-5-10 5 2-10-8-7 11-2 5-9Z"
          fill="#F2C653"
        />
        <path d="M83 183h36" stroke="#183A36" strokeWidth="4" strokeLinecap="round" />
        <path d="M92 195h22" stroke="#183A36" strokeWidth="4" strokeLinecap="round" />
      </svg>
    </div>
  );
}

export default function Home() {
  const structuredData = {
    "@context": "https://schema.org",
    "@type": "VideoGame",
    name: "Zosenshiyo",
    description: SITE_DESCRIPTION,
    url: SITE_URL.toString(),
    gamePlatform: "Web browser",
    genre: ["Cooperative survival", "Crafting"],
    numberOfPlayers: {
      "@type": "QuantitativeValue",
      minValue: MIN_PLAYERS_TO_START,
      maxValue: MAX_PLAYERS_PER_ROOM,
    },
    playMode: "CoOp",
  };

  return (
    <main className={styles.page} id="top">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(structuredData).replace(/</g, "\\u003c"),
        }}
      />
      <div className={styles.shell}>
        <header className={styles.header}>
          <a className={styles.brand} href="#top" aria-label="Zosenshiyo home">
            <span className={styles.brandIcon}>
              <GameLogo className={styles.boatMark} />
            </span>
            <span className={styles.brandName}>
              ZOSENSHIYO
              <span>BUILD A BOAT TOGETHER</span>
            </span>
          </a>

          <nav className={styles.navigation} aria-label="Main navigation">
            <a href="#the-game">The game</a>
            <a href="#how-it-works">How to play</a>
            <a href="#rooms">Join a room</a>
          </nav>

          <a className={styles.headerCta} href="#rooms">
            Create a room <ArrowIcon />
          </a>
        </header>

        <section className={styles.hero} aria-labelledby="hero-title">
          <div className={styles.heroCopy}>
            <p className={styles.eyebrow}>
              <span className={styles.eyebrowMark} />
              CO-OP ISLAND ESCAPE
            </p>
            <h1 id="hero-title">
              Stranded together.
              <br />
              <span>Build a way out.</span>
            </h1>
            <p className={styles.heroDescription}>
              Scavenge a tiny island for supplies and rare boat parts. Build one
              shared ship, weigh its seaworthiness, then decide when your crew
              is ready to launch.
            </p>
            <div className={styles.heroActions}>
              <a className={styles.primaryButton} href="#rooms">
                Create a room <ArrowIcon />
              </a>
              <a className={styles.textButton} href="#rooms">
                Join with a code
              </a>
            </div>
            <p className={styles.gameMeta}>
              <span>
                {MIN_PLAYERS_TO_START}–{MAX_PLAYERS_PER_ROOM} PLAYERS
              </span>
              <span aria-hidden="true">/</span>
              <span>15–25 MIN</span>
              <span aria-hidden="true">/</span>
              <span>ONE SHARED BOAT</span>
            </p>
          </div>

          <div className={styles.heroArt}>
            <BuildScene />
            <span className={styles.artDoodle} aria-hidden="true">
              ✳
            </span>
          </div>
        </section>

        <Suspense fallback={null}>
          <RoomActions />
        </Suspense>

        <div className={styles.ticker} aria-label="Scavenge, build, launch, escape together">
          <span>SCAVENGE</span>
          <span className={styles.tickerStar} aria-hidden="true">✳</span>
          <span>BUILD ONE BOAT</span>
          <span className={styles.tickerStar} aria-hidden="true">✳</span>
          <span>CHECK YOUR ODDS</span>
          <span className={styles.tickerStar} aria-hidden="true">✳</span>
          <span>LAUNCH TOGETHER</span>
        </div>

        <section className={styles.ideaSection} id="the-game" aria-labelledby="idea-title">
          <div className={styles.sectionIntro}>
            <p className={styles.eyebrow}>
              <span className={styles.eyebrowMark} />
              THE GAME LOOP
            </p>
            <h2 id="idea-title">
              Scavenge. Build.
              <br />
              <span>Make your escape.</span>
            </h2>
          </div>
          <p className={styles.sectionDescription}>
            Pick where to search, decide what the boat needs, then launch when
            the crew agrees the risk is worth it.
          </p>
        </section>

        <section
          className={styles.stepsSection}
          id="how-it-works"
          aria-label="How to play"
        >
          {steps.map((step) => (
            <article className={styles.stepCard} key={step.number}>
              <div className={styles.stepTop}>
                <span className={styles.stepNumber}>{step.number}</span>
                <span className={`${styles.stepShape} ${styles[step.icon]}`} aria-hidden="true">
                  {step.icon === "blocks" && (
                    <svg viewBox="0 0 44 44" fill="none">
                      <path d="M7 24h14v13H7zM23 15h14v22H23zM7 9h14v13H7z" fill="currentColor" />
                      <path d="M7 24h14m2-9h14" stroke="#183A36" strokeWidth="2" />
                    </svg>
                  )}
                  {step.icon === "build" && (
                    <svg viewBox="0 0 44 44" fill="none">
                      <path d="M8 29h28l-4 7H13l-5-7Z" fill="currentColor" />
                      <path d="M13 21h9v8h-9zM22 16h10v13H22zM17 11h9v5h-9z" fill="currentColor" />
                      <path d="M28 10V5m-2 2 2-2 2 2" stroke="#183A36" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                  {step.icon === "launch" && (
                    <svg viewBox="0 0 44 44" fill="none">
                      <path d="M6 29h32M10 35c3-3 5-3 8 0s5 3 8 0 5-3 8 0 4 2 5 1" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                      <path d="M22 6v20m0-16-9 12h9V10Zm3 3 8 9h-8v-9Z" fill="currentColor" />
                    </svg>
                  )}
                </span>
              </div>
              <h3>{step.title}</h3>
              <p>{step.description}</p>
              <span className={styles.cardDash} aria-hidden="true" />
            </article>
          ))}
        </section>

        <section className={styles.crewSection} id="your-crew" aria-labelledby="crew-title">
          <div className={styles.crewCopy}>
            <p className={styles.eyebrow}>
              <span className={styles.eyebrowMark} />
              GAME FORMAT
            </p>
            <h2 id="crew-title">
              One crew.
              <br />
              <span>One way home.</span>
            </h2>
            <p>
              No hidden roles or solo score. Share supplies, improve one boat,
              and face one outcome together. Make a quick raft or spend more
              time improving your chance of escape.
            </p>
            <a className={styles.crewLink} href="#how-it-works">
              Review the game loop <ArrowIcon />
            </a>
          </div>
          <div className={styles.crewBoard} role="group" aria-label="Game details">
            <div className={styles.boardPin} />
            <p className={styles.boardLabel}>YOUR SESSION</p>
            <div className={styles.crewStats}>
              <div className={styles.crewStat}>
                <strong>
                  {MIN_PLAYERS_TO_START}–{MAX_PLAYERS_PER_ROOM}
                </strong>
                <span>PLAYERS</span>
              </div>
              <div className={styles.crewStat}>
                <strong>15–25</strong>
                <span>MINUTES</span>
              </div>
              <div className={styles.crewStat}>
                <strong>1</strong>
                <span>SHARED OUTCOME</span>
              </div>
            </div>
            <div className={styles.boardOutcome}>
              <span className={styles.outcomeMark} aria-hidden="true">
                <GameLogo className={styles.boatMark} />
              </span>
              <span>Can your boat get everyone home?</span>
            </div>
            <div className={styles.boardTape} />
          </div>
        </section>

        <footer className={styles.footer}>
          <a className={styles.footerBrand} href="#top">
            <GameLogo className={styles.boatMark} />
            <span>ZOSENSHIYO</span>
          </a>
          <p>A short co-op island escape game.</p>
          <a className={styles.backTop} href="#top" aria-label="Back to top">
            ↑
          </a>
        </footer>
      </div>
    </main>
  );
}
