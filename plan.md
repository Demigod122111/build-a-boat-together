# Build a Boat Together — Game Plan

## Name
Zosenshiyo

- Literal Meaning. "Let’s build a boat/ship."
- Breakdown. Zōsen (shipbuilding/boatbuilding) + shiyō (the volitional "let's do [action] together" form).

## Concept

A short, cooperative browser game for two or three people. Players wake up stranded on a small island, scavenge useful materials and boat parts, then decide together what to build before attempting an escape. The tone should feel warm, playful, and a little suspenseful—not like a punishing survival simulator. The small party size and shared decisions are designed to make it fun for couples and friends.

## MVP goals

- A complete session takes about 15–25 minutes.
- Two or three players can join the same private room using a shareable invite link or room code.
- Players can gather resources, discover a few special parts, and contribute to one shared boat.
- The crew can launch once they have built a boat; the ending reflects its strength, with a little uncertainty.
- The game is readable and usable on desktop and mobile, with simple, lightweight 2D graphics.
- A disconnected player can rejoin the same session while the room is still active.

## Core session loop

1. **Create or join:** One player creates a room and shares its link/code. The host starts when two or three players are ready.
2. **Survive the wreck:** On start, show a brief, skippable ship-to-shore introduction; vary its narration by round.
3. **Explore:** Players choose island locations or activities to search. Scavenging uses a short, location-themed timing interaction; island events briefly make a landmark more rewarding.
4. **Coordinate:** Players split up to scout seeded crew objectives, gather complementary materials, help with timed landmark tasks, hand off supplies nearby, and agree on boat upgrades or the optional rescue beacon.
5. **Build:** Players combine collected resources and discovered parts into boat components. The shared boat display updates as construction progresses.
6. **Launch:** The crew chooses when to leave. A launch resolution uses the assembled boat's properties and any remaining supplies to determine the shared outcome.
7. **Wrap up:** Show a short escape or shipwreck ending, summarize the crew's choices, and offer a quick rematch with a new island layout.

Keep the loop focused: no hunger meters, combat, or long-term progression. Short crafting chains should feed directly into boat construction.

## Boat building and escape odds

Treat boat quality as a consequence of the parts players chose, rather than assigning a fixed percentage to named boat recipes. A quick raft should be achievable with common materials and have a real but risky chance; stronger hull construction, steering, and propulsion should each improve the crew's odds. Safety equipment adds a separate bonus to the crew's escape chance.

For the MVP:

- Give every assembled boat a visible **seaworthiness score** derived from component quality and completeness.
- Map that score to a bounded escape chance. Surface the estimate before launch so the group understands the risk; do not hide a large penalty behind random rolls.
- Keep the first balance values configurable and playtest them. The suggested 15% raft and 95% sturdy-ship figures are starting hypotheses, not final tuning.
- Resolve one shared crew outcome. Avoid eliminating an individual player or making a single unlucky roll erase a long session without warning.
- Consider a small set of readable outcomes (safe escape, costly escape, failed escape) so the finale has room for personality without expanding the core loop.

## MVP content

- One compact island map with a few searchable locations.
- A focused starting catalog of about 30 materials and boat parts, expandable in later passes while keeping the short escape loop readable.
- A short, authored set of search results and complications, selected from a shuffled pool to make rematches vary.
- Short timing-based scavenging, rotating landmark tasks, seeded crew objectives, nearby item handoffs, quick coordination signals, and an optional shared rescue-beacon objective.
- A server-hidden, one-time shared mermaid encounter with a different shoreline location and randomized multi-material request each run; perfect and almost-perfect searches there use per-game discovery chances in the 40–60% and 5–25% ranges. Partial crew contributions remain visible at her map pin, and completing a harder request adds a scaled 25–50 percentage points to escape chance, capped at 100%.
- Four boat improvement categories: hull, steering, propulsion, and safety.
- Craftable intermediate parts that connect resource gathering to stronger boat upgrades.
- A lobby, ready/start flow, shared game state, launch screen, and ending/rematch flow.
- Minimal art: island/isometric-style or flat 2D scene, clear icons, simple character markers, and lightweight animations.
- No accounts or persistent player profiles for the first release; use temporary room/player identities.

## Product and UX principles

- Make the main choice obvious: gather, build, or launch.
- Keep cooperative information shared; avoid hidden roles or competitive scoring.
- Make waiting brief. Actions should resolve quickly, and players should always see whose turn/action is pending.
- Support direct invite links and a copyable room code; joining should not require registration.
- Use friendly copy and consequences that encourage playful discussion rather than blame.
- Design for narrow screens and touch controls as well as desktop.

## Technical direction

### Current starting point

The repository now has a Next.js game client and a Cloudflare Worker with one Durable Object per room, using the WebSocket Hibernation API. The playable loop includes private reconnectable inventories, island exploration, crafting, shared boat building, a crew launch vote, shared endings, and seeded rematches. Cloud deployment and repeated playtests remain outstanding.

### Client and game logic

- Build the UI in the existing Next.js app.
- Keep authoritative game rules and random outcomes on the server; clients send intentions and render server-confirmed state.
- Define typed room, player, inventory, boat, and game-phase state before implementing the UI.
- Validate every client action against the current phase, room membership, and available resources.
- Use a seeded or recorded random source for each session so outcomes can be reproduced during debugging.

### Multiplayer and Cloudflare decision

Cloudflare Workers do not behave like a conventional always-running Node.js server. The game uses native WebSockets and one Durable Object per room for authoritative state and reconnects. Verify the deployed Worker and Hibernation API behavior on Cloudflare before launch; do not migrate to Socket.IO unless a concrete need justifies it.

The Next.js app's Cloudflare deployment path must also be checked against the installed Next.js version and current adapter support. Keep the website and realtime service as separate deployable pieces if that makes the runtime boundaries clearer.

### Room and state lifecycle

- Room states: lobby, active session, finished, expired.
- Limit rooms to three players; reject extra joins with a clear message.
- Keep room state in the authoritative realtime service, not in individual clients.
- Set inactivity/expiration rules and ensure a host disconnect does not silently destroy an active session.
- Start with in-memory or Durable Object state appropriate to the chosen runtime. Add durable database storage only if playtests show a need for accounts, history, or session recovery after room expiration.
- Add basic rate limits and input validation for room creation, joining, and game actions.

## Delivery phases

### 1. Decide and de-risk

- The game is named Zōsenshiyō and rooms are private/invite-only.
- The realtime service uses a Cloudflare Worker and a Durable Object per room; local development and reconnect behavior are implemented.
- Deploy the app and room Worker to Cloudflare and verify two- and three-player behavior there.
- Choose the production domain and app/realtime routing before public release.

**Exit check:** Two clients can create/join a room, receive the same server-owned state, and reconnect after a temporary network drop on the intended hosting setup.

### 2. Playable vertical slice

- The landing page, room flow, island exploration, inventory, crafting, and shared boat building are implemented.
- Launch voting, visible escape odds, server-owned outcomes, ending summaries, and rematches are implemented.
- A local two-client integration flow verifies start, boat installation, unanimous launch, shared result, reconnect after finish, and rematch reset.
- Exercise the full loop repeatedly with new players and tune session length and odds.

**Exit check:** A pair can finish a complete session without manual server intervention.

### 3. MVP content and polish

- Tune session length and escape odds through repeated playtests, especially with couples unfamiliar with the rules.
- Continue improving mobile layout, accessibility, loading/error states, and reconnect messaging.
- Procedural no-vocal island soundscapes, action effects, and saved per-player toggles and independent volume controls are implemented.
- Add lightweight analytics only if needed to answer specific playtest questions; avoid collecting personal data by default.

**Exit check:** New players understand the choices, complete a session in the target time, and can invite a partner without assistance.

### 4. Launch

- Buy/configure the main domain when ready, then point a game subdomain (for example, `play.<your-domain>`) at the production deployment.
- Configure HTTPS, production environment variables, allowed origins, and Cloudflare routing for the web app and realtime endpoint.
- Test two- and three-player sessions across separate devices/networks, including refreshes, dropped connections, invalid room codes, full rooms, and expired rooms.
- Add a concise privacy notice and operational logging that avoids storing unnecessary player information.

## Risks and open decisions

- **Cloudflare deployment:** The local Worker and Durable Object flow is implemented; verify Hibernation WebSockets, reconnect, and rate limits on the deployed service.
- **Next.js adapter compatibility:** Confirm current support for the installed Next.js version before choosing Cloudflare Pages/Workers deployment details.
- **Randomness and fairness:** Make escape odds visible and legible, keep component contributions understandable, and tune values through playtests.
- **Session pacing:** Shared timers or action points can create pressure but may make a casual couple's game stressful. Start without a harsh real-time countdown; use a small shared action budget or event-driven pressure only if testing supports it.
- **Disconnected players:** Decide how long a room remains joinable and whether a disconnected player's pending action is canceled or retained.
- **Room privacy:** Prefer hard-to-guess room identifiers, validate membership server-side, and avoid publishing active rooms in a directory.
- **Domain:** Domain purchase is optional until a deployable prototype exists. Pick a memorable main domain, then use a dedicated subdomain for the game.

## Next implementation milestone

Deploy the existing Next.js app and room Worker to the intended Cloudflare setup. Verify the complete two- and three-player loop across devices, including launch resolution, refresh/reconnect after the ending, and rematch state reset, before public release.
