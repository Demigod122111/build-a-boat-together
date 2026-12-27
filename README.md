# Build a Boat Together

This repository contains a Next.js app and a separately deployed Cloudflare
Worker for room-based realtime messaging. The Worker uses one Durable Object
per room and Cloudflare's Hibernation WebSocket API. It provides transport
only: there is no game state, game protocol, or game logic here.

## Realtime Worker setup

The Worker is configured in [`wrangler.jsonc`](./wrangler.jsonc), with its
entry point in [`worker/index.ts`](./worker/index.ts). Each valid room ID maps
to one named Durable Object. The `v1` SQLite-backed Durable Object migration
is declared in the Wrangler config; add a new migration tag rather than editing
an already-deployed migration.

Requirements: Node.js 22 or newer and an account on Cloudflare.

```bash
npm install
npm run worker:types
npm run worker:check
npm run worker:dev
```

The local Worker is available at `http://localhost:8787`. In another terminal,
check it with `curl http://localhost:8787/health`. To deploy it:

```bash
npx wrangler login
npm run worker:deploy
```

After deployment, Wrangler prints the Worker URL, usually
`https://build-a-boat-together-realtime.<your-subdomain>.workers.dev`.
The Worker is deployed separately from the Next.js app; deploying the app
doesn't deploy the Worker or create the Cloudflare resources.

### HTTP and WebSocket endpoints

| Endpoint | Behavior |
| --- | --- |
| `GET /health` | Returns `{"status":"ok"}`. |
| `GET /rooms/{roomId}` with `Upgrade: websocket` | Joins the named room. IDs are 1-64 ASCII letters, digits, `_`, or `-`. |

Messages are JSON text frames. Send this envelope:

```json
{ "type": "message", "data": { "your": "JSON payload" } }
```

The Worker first sends a `ready` frame with the room ID and a connection-scoped
client ID. Each accepted message is broadcast to every connected client in the
room, including its sender:

```json
{ "type": "ready", "roomId": "lobby-1", "clientId": "..." }
{ "type": "message", "roomId": "lobby-1", "clientId": "...", "data": {} }
```

Client messages must be valid JSON text and at most 16 KiB. Invalid or binary
messages are closed with a WebSocket protocol/policy code. The Worker does not
store or interpret payloads.

### Typed app interface

[`lib/realtime.ts`](./lib/realtime.ts) exports `connectToRoom` and
`RealtimeRoom<T>`. It converts an `http(s)` Worker URL to `ws(s)`, joins the
room, and resolves once the Worker has acknowledged the connection.

```ts
import { connectToRoom } from "@/lib/realtime";

type AppEvent = { action: string; details?: Record<string, unknown> };

const room = await connectToRoom<AppEvent>(
  "https://build-a-boat-together-realtime.<your-subdomain>.workers.dev",
  "lobby-1",
);

console.log("Connected as", room.clientId);
const unsubscribe = room.onMessage(({ clientId, data }) => {
  console.log("Message from", clientId, data.action, data.details);
});

room.send({ action: "ready" });

// When the caller is done:
unsubscribe();
room.close();
```

`room.socket` exposes the native `WebSocket` for `close`, `error`, and other
connection lifecycle events. `onMessage` returns an unsubscribe function.
Call `connectToRoom` again to reconnect; automatic retries and message replay
are intentionally not built in.

The `T` type describes payloads sent and received. Payloads must be
JSON-serializable. The browser APIs used by the client mean it should be
imported and called from client-side code, not during server-side rendering.

## Operational notes

- Durable Objects use the Hibernation WebSocket API: accepted sockets remain
  connected while an idle object is evicted. The object does not keep room
  state in memory between events.
- Local development exercises the same handlers, but Cloudflare notes that
  local Durable Objects are not actually evicted to hibernate.
- Room IDs and payloads are currently public and unauthenticated. Anyone who
  can reach the Worker and knows a room ID can join and send messages. Add
  application authentication and authorization before using private rooms.
- Client IDs are generated per connection and are not user identities.
- `npm run worker:check` regenerates the ignored `worker-configuration.d.ts`
  from Wrangler config and type-checks the Worker separately from the Next.js
  app. Run it after changing bindings or the Worker config.

## Next.js app

```bash
npm run dev
```

The Next.js app runs at [http://localhost:3000](http://localhost:3000).
