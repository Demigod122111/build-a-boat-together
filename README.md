# Build a Boat Together

This repository contains a Next.js app and a separately deployed Cloudflare
Worker for private rooms with configurable player limits. The Worker uses one
Durable Object per room and Cloudflare's Hibernation WebSocket API. It provides
room creation, player profiles, presence, host authorization, and the shared
island game with private inventories, location actions, public item drops, and
crafting.

## Realtime Worker setup

The Worker is configured in [`wrangler.jsonc`](./wrangler.jsonc), with its
entry point in [`worker/index.ts`](./worker/index.ts). Each six-character room
code maps to one named Durable Object. The `v1` SQLite-backed Durable Object
migration is declared in the Wrangler config; add a new migration tag rather
than editing an already-deployed migration.

Requirements: Node.js 22 or newer and an account on Cloudflare.

```bash
npm install
npm run worker:types
npm run worker:check
```

The local Worker is available at `http://localhost:8787`. Point the Next.js app
at it by copying `.env.example` to `.env.local` (for example,
`Copy-Item .env.example .env.local` in PowerShell), then start both processes
in separate terminals:

```bash
npm run worker:dev
npm run dev
```

### Search and room-link previews

Set `NEXT_PUBLIC_SITE_URL` to the canonical public origin of the Next.js app
before deploying (for example, `https://game.example.com`). It is used for
canonical metadata, the sitemap, robots file, and absolute social-preview URLs;
it is separate from the realtime Worker URL.

The public landing page is indexable and included in the sitemap. Room invite
pages are marked `noindex` and excluded from the sitemap, but still provide
Open Graph and Twitter invite metadata. Both use the stable, public
`/share-preview.png` image so messaging apps can fetch the branded preview
directly; room titles and descriptions identify the invite.

Check the Worker with `curl http://localhost:8787/health`. The app runs at
`http://localhost:3000`. To deploy the Worker:

```bash
npx wrangler login
npm run worker:deploy
```

After deployment, Wrangler prints the Worker URL, usually
`https://build-a-boat-together-realtime.<your-subdomain>.workers.dev`.
The Worker is deployed separately from the Next.js app; deploying the app
doesn't deploy the Worker or create the Cloudflare resources.

### Create, join, and invite

| Endpoint | Behavior |
| --- | --- |
| `GET /health` | Returns `{"status":"ok"}`. |
| `POST /api/rooms` | Creates a room and returns `{"roomCode":"A1B2C3"}`. |
| `GET /api/rooms/{roomCode}` | Returns the player count, capacity, started state, and whether the supplied `X-Room-Resume-Token` may reconnect, or `404` if the room does not exist or expired. |
| `GET /rooms/{roomCode}` with `Upgrade: websocket` | Joins the room with a display name, character, and skin tone. Pass a prior `resumeToken` query parameter to reconnect. Codes are six letters or digits. |

Room codes are generated from an alphabet that omits easily confused
characters. A room holds up to `MAX_PLAYERS_PER_ROOM` connected players. The
web app creates the room and opens its dedicated `/room/{roomCode}` lobby;
other players can enter the code or open that same invite URL. The lobby asks
for a display name, character, and skin tone once, then saves the profile in
the browser's local storage. The six character choices are Captain, Navigator, Shipwright, Scout,
Diver, and Tinkerer (`captain`, `navigator`, `shipwright`, `scout`, `diver`,
`tinkerer`); six skin tones (`tone-1` through `tone-6`) are available. Older
saved profiles retain their name and receive a matching new character plus the
default skin tone.
Change `MAX_PLAYERS_PER_ROOM` and `MIN_PLAYERS_TO_START` in
[`lib/room-config.ts`](./lib/room-config.ts) to adjust capacity and the minimum
number of players required for the host to start; the app and Worker use the
same constants.
The same file exports `SURVIVAL_CONFIG` for the tunable health, stamina,
search/travel costs, exhaustion damage and interval, respawn, and food effects.
If an invite points to a room that has expired, the lobby's `Create` action
retries the room first, then creates a replacement while keeping the saved
profile.

The first connected player is the host. The host can start the room after at
least `MIN_PLAYERS_TO_START` players connect. Starting stores the connected
client IDs and rejects new players, while still allowing those same clients to
reconnect after a refresh. The app saves a private per-room resume token in
local storage; direct `connectToRoom` callers should persist and pass the token
as the optional fourth argument when reconnecting. Starting opens the island
game for the crew.
When the host disconnects before starting, the next connected player becomes
the host.

The API rate-limits room creation to 5 requests per minute and status/WebSocket
join attempts to 30 per minute, per connecting IP. Cloudflare's Rate Limiting
API is approximate and applies limits per Cloudflare location. The rate-limit
`namespace_id` values in `wrangler.jsonc` must be unique within your Cloudflare
account; change them if they conflict with another Worker.

Rooms are removed after 60 minutes without connected players. Connecting,
sending a message, or disconnecting refreshes the room's idle expiry. The
latest 50 in-game chat messages, started flag, player roster and locations,
reconnect IDs, each player's inventory, shared location drops, boat components,
action cooldowns, round seed, progress, launch votes, and any shared ending
remain in Durable Object storage until the room expires. Vote-kick progress and
room-lifetime bans are stored there too. A rematch resets round-only state while
preserving the crew's reconnect identities.

### WebSocket messages

Messages are JSON text frames. Send this envelope:

```json
{ "type": "message", "data": { "type": "start" } }
```

The Worker first sends a `ready` frame with the room code, connection-scoped
client ID, player list, host ID, and started flag. Player entries have a
`connected` boolean, so a started room can show offline crew members while
`playerCount` continues to count active connections. A full `state` snapshot is broadcast when players join or leave, when a profile
changes, when the host starts the room, or when shared gameplay state changes.
If the host disconnects, the next connected player in the crew order becomes
host automatically.
Each recipient also gets their own current-location cooldown durations:

```json
{
  "type": "ready",
  "roomId": "A1B2C3",
  "clientId": "...",
  "playerCount": 1,
  "players": [{ "clientId": "...", "name": "Sailor", "avatar": "captain", "skinTone": "tone-3", "connected": true }],
  "hostClientId": "...",
  "started": false
}
{
  "type": "state",
  "roomId": "A1B2C3",
  "playerCount": 2,
  "players": [
    { "clientId": "...", "name": "Sailor", "avatar": "navigator", "skinTone": "tone-2", "connected": true },
    { "clientId": "...", "name": "Captain", "avatar": "shipwright", "skinTone": "tone-5", "connected": true }
  ],
  "hostClientId": "...",
  "started": false
}
{
  "type": "message",
  "roomId": "A1B2C3",
  "clientId": "server",
  "data": { "type": "room_error", "message": "Only the host can start the game." }
}
```

Started-room snapshots also include `game`: its `phase` (`active` or
`finished`), round `layoutSeed`, shared progress, `launchVotes`,
`launchReadiness`, active scavenging challenges, the current island event,
shared rescue-beacon progress, and—after launch—the shared `launchResult`.
The seed drives server-side loot and launch rolls and selects a new
deterministic island terrain layout on rematch. Launch rolls and results are
stored for debugging and survive reconnects.

The host starts with `{ "type": "start" }` once the configured minimum number
of players is connected (one by default, up to three). A player can update their display name, character, or skin tone with
a `profile` command. After the room starts, a player requests their private pack
with `{ "type": "inventory_request" }`. The Worker replies to that player's
socket only with an `inventory_state` message containing a revision and 12
slots. Each player starts a new round with 10 coconuts in their first slot;
other slots start empty. Each slot is empty or an item stack with an item ID
and quantity. Move,
swap, or merge stacks by sending
`{ "type": "inventory_move", "fromSlot": 0, "toSlot": 1 }`; compatible stacks
merge up to 99 items. Item definitions include descriptions and Common,
Uncommon, Rare, Epic, or Legendary grades; the game UI shows selected-item
details and uses a distinct color scheme for each grade. Inventory is saved by
the player's private reconnect identity, so it remains theirs after
disconnecting and reconnecting. Inventory commands are never broadcast to the
room. The current playable catalog starts with 31 island and boat-building
items; new entries can be added as the game expands. Client messages must be
valid JSON text and at most 16 KiB. Invalid or binary messages are closed with
a WebSocket protocol/policy code.

Any connected player can start a vote against another connected player with
`{ "type": "vote_kick", "targetClientId": "..." }`. A strict majority of the
connected players other than the target must vote yes; with two players, the
single eligible voter is enough, while a three-player room needs both eligible
players. Vote progress is included in `voteKicks` room state and clears if the
target or electorate changes. The host can instead send
`{ "type": "host_kick", "targetClientId": "..." }` to remove someone or
`{ "type": "host_ban", "targetClientId": "..." }` to remove and ban them.
Bans are tied to a hash of the player's private reconnect token and last until
the room expires; the raw token is not stored in the ban list or broadcast.
The host can use these controls in the lobby and during the island game.

Each player sees a short, roughly 17-second shipwreck introduction when a new
round starts. The story and launch scenes draw their artwork and captions on a
responsive canvas; the lines vary with the round seed, and each player can skip
the introduction without changing what the rest of the crew sees.

Every player starts at Wreck Shore, where the crew washed ashore after the
wreck. The island has ten times the previous playable area and 25 named
locations. The map shows your current location and only its directly connected
neighbors; select a neighboring marker to travel there. For example, from
Wreck Shore send
`{ "type": "travel", "locationId": "driftwood-cove" }`. The Worker rejects
travel to non-neighboring locations, saves each player's location, and
broadcasts it in room state. Location is retained across reconnects, and
co-located players appear together at the same map point.
If stamina is below the travel cost, nearby pins are marked as blocked and
show the amount needed. Press `Escape` to open or close Settings; select
`How to play` to open the full guide.

Players standing at the same location can hand off one item or a full stack
from the selected pack slot with
`{ "type": "inventory_give", "slotIndex": 0, "quantity": 1, "targetClientId": "..." }`.
Both players must be connected and alive, and the recipient must have room for
the entire transfer; otherwise the Worker rejects it without changing either
inventory.

### Location actions, drops, and crafting

The island HUD provides location actions alongside the player's private pack.
Send `{ "type": "location_search" }` to start a short, location-themed timing
challenge; resolve it with
`{ "type": "location_challenge_resolve", "challengeId": "..." }`. The Worker
sets the target time and judges the attempt, so clients cannot choose the loot
or report a successful timing score. The wide gold band earns a normal find;
the narrower amber band adds one item, while the tiny pale center adds two,
avoids a complication, and costs no stamina. Search stamina costs are based on
the 10-stamina base: a miss costs 100%, gold costs 80%, and amber costs 40%,
with partial costs rounded down. The bands shift position on every attempt.
The marker sweeps the meter three times per search. The grab button works at
any time; clicking outside the gold band misses and awards no loot, while still
spending the full search cost and cooldown. Each named location has its own loot
table, so forest trails yield foraged materials, rocky sites yield stone and
rare minerals, and beaches yield shoreline supplies.

Every two minutes the island offers a 75-second event at a seeded landmark.
Search there for its featured bonus supply; the HUD shows the location and
remaining time. Each event also has two optional crew tasks: make a successful
search at the landmark and deliver its listed support item there with
`{ "type": "world_event_contribute", "itemId": "rope" }`. Completing both adds
2% escape chance; missed events never block the game. At water-side and
freshwater locations, players with a fishing rod can use
`{ "type": "location_fish" }` to catch fish and other water rewards.
The Worker enforces per-player, per-location cooldowns. Each recipient's room
state includes `actionCooldowns` with the current `locationId` and remaining
search/fishing milliseconds, so the HUD can show a countdown that stays accurate
after travel or reconnect.

Two optional crew objectives are seeded for each round. Each requires a
successful search at its named landmark plus the listed shared material
contributions; any crew member can scout or donate. The boat builder shows
scouting and material progress, and completing an objective adds 3% escape
chance. Contribute using an objective ID from the current
`game.crewObjectives.objectives` snapshot, for example:
`{ "type": "crew_objective_contribute", "objectiveId": "reef_chart", "itemId": "shell" }`.
These objectives are optional and do not gate crafting, boat building, or launch.

The optional shared rescue beacon needs 3 driftwood, 2 rope, and 1 shell.
Contribute a needed material from the selected inventory item with
`{ "type": "crew_project_contribute", "itemId": "driftwood" }`. Contributions
are removed from the contributor's private pack and tracked in shared game
state. Completing the beacon adds an 8% escape bonus for the whole crew; these
requirements and reward, along with scavenging and event timing, are tunable in
`GAMEPLAY_CONFIG`; the seeded objective templates are in
`CREW_OBJECTIVE_DEFINITIONS` in [`lib/room-config.ts`](./lib/room-config.ts).
When the rescue beacon, a crew objective, or an event task is completed, the
Worker broadcasts a `game_action_result` announcement to the connected crew.

By default, players have three hearts and 100 stamina. Searching uses a 10
stamina base for its result-tier costs; traveling costs 20. When stamina drops
below the minimum needed to search or travel, exhaustion removes one heart
every five seconds until the player recovers stamina or dies. Death drops the
whole pack at the player's current location when there is room in the shared
piles; otherwise the pack is kept through recovery. After five seconds, the
player respawns with one heart and full stamina. Coconuts restore 25 stamina;
fresh fish must first be cooked with one driftwood, and cooked fish restores 40
stamina and one heart. These values are adjustable in `SURVIVAL_CONFIG`.

Drop an item stack from your current inventory slot with
`{ "type": "inventory_drop", "slotIndex": 0, "quantity": 1 }`. The item is
removed from the private pack and added to that location's shared pile. The
room's `state` snapshots include public `droppedItems` entries with a `dropId`,
`locationId`, `itemId`, `quantity`, and `droppedBy`. Any crew member at that
location can pick up an entry with
`{ "type": "location_pickup", "dropId": "..." }`. If the pack has room for only
part of a pile, the remaining quantity stays on the ground.

Recipes are defined in [`lib/inventory.ts`](./lib/inventory.ts). Craft one with
`{ "type": "inventory_craft", "recipeId": "fishing_rod" }`; the example
fishing-rod recipe consumes exactly 2 sticks and 3 vine fibers. Other recipes
make rope, a stone axe, a shell charm, a driftwood torch, palm planks, a
patchwork sail, a bamboo mast, cooked fish, a shaped keel, a carved rudder, and
a forged propeller. Crafting chains feed boat upgrades: use a stone axe and palm wood to
cut planks, then combine planks, rope, and resin to shape a keel; craft a
rudder from planks, rope, and a stone axe; stitch sailcloth into a sail and
bind bamboo into a mast before rigging them together. The server checks
ingredients and output capacity; clients should use `game_action_result` for
successful action feedback and `room_error` for rejections. Eat a coconut or
cooked fish with `{ "type": "inventory_consume", "slotIndex": 0 }`. Inventory
contents remain private, while item drops and player locations are shared with
the crew.

In-game chat is available after the round starts. Send
`{ "type": "chat_send", "message": "Let's search the cove." }`; messages are
limited to 300 characters and five sends per player every ten seconds. The
latest 50 messages are included in each room state snapshot and restored after
a reconnect. The chat panel also has quick signals for meeting up, scouting,
and requesting the next objective material.

### Shared boat building

The shared `state.boat` snapshot contains a revision and installed components
for the hull, steering, propulsion, and safety categories. Install a component with
`{ "type": "boat_install", "recipeId": "log_raft" }`. The Worker checks and
consumes that player's materials, then broadcasts the updated boat to the crew.
Each category holds one component; a better part can replace a weaker one, and
the old recipe's materials are returned to the upgrading player's pack before
the new recipe is charged. Send
`{ "type": "boat_remove", "category": "hull" }` to remove an installed part and
recover its materials. Replacement and removal are rejected if the full refund
will not fit in that player's pack. Every successful install or removal
broadcasts a `game_action_result` announcement to the crew. The boat HUD
derives its seaworthiness and escape estimate from the installed components.
Spare rope, planks, and tar improve
the shared launch estimate; search and fishing complications can lower it. Installed safety gear adds a separate bonus to the
seaworthiness and escape estimate.
Build a hull to enable launch voting. `{ "type": "launch_vote" }` toggles the
sender's vote, and each vote or withdrawal is announced to the connected crew.
The Worker resolves the launch once every connected crew member is ready.
Offline members do not block the crew and can reconnect to the ending. The
Worker records one shared safe escape, costly escape, or failed escape result;
no player is eliminated individually. A motor is a high-quality propulsion
component.

The ending summarizes the escape roll, boat, crew, exploration, finds, and
complications. The current host can send `{ "type": "rematch" }` to reset
inventories, drops, cooldowns, boat, and locations for a fresh seeded island
while keeping the crew and reconnect tokens in the room. Original island
ambience and short synthesized game effects are generated locally in the
browser, with no external tracks or vocals. Each player's map and audio
preferences—including zoom-control visibility, music/effects toggles, and
independent volume levels—are saved in local storage. Audio begins only after a
user gesture.

### Typed app interface

[`lib/realtime.ts`](./lib/realtime.ts) exports `connectToRoom` and
`RealtimeRoom<T>`. It converts an `http(s)` Worker URL to `ws(s)`, joins a
six-character room code, and resolves once the Worker has acknowledged the
connection.

```ts
import { connectToRoom } from "@/lib/realtime";
import type { RoomData } from "@/lib/room-profile";
import { CREW_OBJECTIVE_DEFINITIONS } from "@/lib/room-config";
import type { InventoryItemId } from "@/lib/inventory";

const roomCode = "A1B2C3";
const resumeTokenKey = `my-app-room-resume-token:${roomCode}`;
const savedResumeToken = localStorage.getItem(resumeTokenKey);
const resumeToken = savedResumeToken ?? crypto.randomUUID();
localStorage.setItem(resumeTokenKey, resumeToken);
const room = await connectToRoom<RoomData>(
  "https://build-a-boat-together-realtime.<your-subdomain>.workers.dev",
  roomCode,
  { name: "Sailor", avatar: "captain", skinTone: "tone-3" },
  resumeToken,
);

console.log("Connected as", room.clientId);
const unsubscribe = room.onState((state) => {
  console.log(state.players, state.hostClientId, state.started);
});

room.send({ type: "start" });
room.send({ type: "inventory_request" });
room.send({
  type: "inventory_give",
  slotIndex: 0,
  quantity: 1,
  targetClientId: "crew-client-id",
});
room.send({ type: "location_search" });
const objective = room.state.game?.crewObjectives?.objectives[0];
const objectiveItemId = objective
  ? Object.keys(CREW_OBJECTIVE_DEFINITIONS[objective.id].requirements)[0]
  : undefined;
if (objective && objectiveItemId) {
  room.send({
    type: "crew_objective_contribute",
    objectiveId: objective.id,
    itemId: objectiveItemId as InventoryItemId,
  });
}
const activeEvent = room.state.game?.worldEvent;
if (activeEvent) {
  room.send({
    type: "world_event_contribute",
    itemId: activeEvent.supportItemId,
  });
}
room.send({ type: "inventory_consume", slotIndex: 0 });
room.send({ type: "inventory_craft", recipeId: "fishing_rod" });
room.send({ type: "boat_install", recipeId: "log_raft" });
room.send({ type: "boat_remove", category: "hull" });
room.send({ type: "chat_send", message: "Let's search the cove." });

// When the caller is done:
unsubscribe();
room.close();
```

`room.socket` exposes the native `WebSocket` for `close`, `error`, and other
connection lifecycle events. `onState`, `onMessage`, and `onPlayerCount`
return unsubscribe functions; `room.state` and `room.playerCount` provide the
latest snapshot. Call `connectToRoom` again to reconnect; automatic retries and
message replay are intentionally not built in. Persist a private resume token
for that room and provide it as the optional fourth argument to resume an
already-started room.

The `T` type describes payloads sent and received. Payloads must be
JSON-serializable. The browser APIs used by the client mean it should be
imported and called from client-side code, not during server-side rendering.

## Operational notes

- Durable Objects use the Hibernation WebSocket API: accepted sockets remain
  connected while an idle object is evicted. The object does not keep room
  state in memory between events.
- Local development exercises the same handlers, but Cloudflare notes that
  local Durable Objects are not actually evicted to hibernate.
- Room codes are bearer invites, not user authentication. Anyone who can reach
  the Worker and knows a code can join. Host checks use the active connection
  ID and are not user authentication. Add application authentication and
  authorization before using rooms for sensitive data.
- Client IDs are display/host identifiers, not authentication. Resume tokens
  are private per-room reconnect capabilities and are not broadcast to players;
  they do not replace user authentication.
- Names, characters, and skin tones are display-only profile data. The app
  stores the selected profile in local storage on that device.
- `npm run worker:check` regenerates the ignored `worker-configuration.d.ts`
  from Wrangler config and type-checks the Worker separately from the Next.js
  app. Run it after changing bindings or the Worker config.

## Next.js app

```bash
npm run dev
```

The Next.js app runs at [http://localhost:3000](http://localhost:3000).
