# pglite adapter

The demo's database: real Postgres in the browser (PGlite 0.6.1, D20), behind
the same port as the product (`../../port.ts`). Each call is one transaction
of the same `api.<name>` function the server will run, called the way
PostgREST calls it (contracts 1.1). The design and the numbers behind it are
in `docs/spikes/pglite.md`; the decisions are D21 and D25.

```ts
import { createPort } from '@/backend';
import { demoAdapter } from '@/backend/adapters/pglite/client';

const adapter = demoAdapter(); // starts this tab's worker
const port = createPort(adapter);
```

Call it from a lazy route only. PGlite is in the worker's own chunk, never
in the app's (`npm run check:bundle` fails otherwise), and the worker
downloads the engine and the snapshot when it starts.

## How it runs

- **One leader for every tab** (`leader.worker.ts`, `protocol.ts`). Each tab
  starts a worker. The one holding the Web Lock `pixa-db:<name>:leader`
  opens PGlite and answers every tab over the BroadcastChannel
  `pixa-db:<name>`. When its tab closes, the next worker takes the lock, and
  the tabs send again whatever was not answered. Commands carry their
  idempotency keys, so a command that committed under the old leader replays
  its answer.
- **Durable before it answers.** Every command is written to IndexedDB
  before its answer goes out (D21).
- **Opening** (`boot.ts`): the engine is compiled as it streams. If IndexedDB
  already holds this database, it opens it. Otherwise it loads the build's
  snapshot. Then `private.demo_boot()` (D25: the first opening of a snapshot
  moves the clock back to the moment it was seeded), then `SET ROLE
  authenticator`.
- **A call** (`rpc.ts`) is one protocol round trip: the role and the JWT
  claims with `set_config(…, true)`, read-only for STABLE and IMMUTABLE
  functions, `select api.<name>($1)`, and `response.status` for an error the
  function committed (D26).
- **Changes.** After each committed command the leader tells every tab, and
  their queries refetch (`../../invalidation.ts`).
- **Files** (`files.ts`, the port's `files`): a file a command names by its
  `storage_path` (a shop's logo, `create_attachment`) is kept in the
  IndexedDB database `<name>:files`, beside the database, by the tab that
  stores it: its bytes and type, since WebKit's private storage refuses a
  Blob there. Starting over empties it; other builds' go with their
  databases.
- **It cannot open** (no IndexedDB, a private window that refuses storage,
  no wasm): every call fails with `demo_unavailable`, and the status says
  why.

## The database and its files

`scripts/build-demo-db.ts` builds it at build time (`npm run demo-db`; `dev`
and `build` run it first): the bootstrap (`db/pglite/000_platform.sql`), the
migrations, the demo's own SQL (`db/pglite/demo.sql`) and its `standard`
seed, then dumps it.

- **Its name is its hash:** `pixa2-demo-<hash12>` of the PGlite version and
  all that SQL (`DEMO_DB` in `demo-db.generated.ts`). It names the IndexedDB
  database, the lock and the channel. A build with other SQL never opens a
  database another wrote, and once it is open, other builds' databases are
  deleted, unless a tab of theirs still leads.
- **Under `/v2/demo/`, with content-hashed names** (`vite.config.ts`,
  `worker.rolldownOptions`): `pglite-<hash>.wasm`, the engine's file bundle
  gzipped at build time (`pglite.data-<hash>.gz`: Vercel does not compress
  `application/octet-stream`), and `snapshot-<hash>.tar`. A new build is a new
  name, so the frame's service worker serves them cache-first. It must not
  precache them: `check:bundle` fails if `sw.js` lists any.
  `initdb-<hash>.wasm` and `pglite-<hash>.data` are emitted because PGlite
  references them, and never fetched.
- The binaries are git-ignored, in `generated/`. The TypeScript read from the
  database is committed: `../../api.generated.ts`, the error catalogs and
  `demo-db.generated.ts`. CI fails when one is stale
  (`npm run demo-db -- --check`).

## Personas

The demo has no sign-in. Every call runs as the active persona: five users
with fixed ids (`private.demo_personas()`, exported to `DEMO_PERSONAS`),
sent as the JWT's `sub` the way PostgREST passes a signed-in user. The
database sees ordinary users, so memberships, permissions, approvals, the
audit trail and the keys work as on the server.

- `adapter.setPersona('cashier')` acts as another persona from the next call
  on. Every query is stale (change `'*'`): another user sees other things.
- The persona is this browser's, kept in `localStorage`
  (`pixa2-demo-<hash>:persona`), so every tab acts as the same one, and a
  switch in one tab reaches the others.
- A new visitor, and the demo after starting over, is the owner.

## Status, starting over

- `adapter.status()`: `state` (`opening`, `ready`, `failed`), `persona`,
  `run`, `actor`, `leader` (this tab's worker runs the database), `openMs`,
  how it opened (`open.from`: `snapshot` or `browser`) and its timings, and
  `error`. `adapter.onStatus(listener)` follows it (`useSyncExternalStore`).
- `adapter.reset()` starts over from the snapshot, in every tab: the leader
  closes the database, deletes it from IndexedDB and opens the snapshot
  again. `api.demo_reset` starts over too, from a scenario's seed.
- **The actor** (`adapter.actor()`, the port's README) is the persona and
  the run, `owner:0`. The run grows each time the demo starts over: in this
  tab as the reset or `demo_reset` is sent, and in the others as its change
  arrives, before the change reaches their queries. The leader answers in
  order, so what a tab sends after the start over is the new demo's, and
  what it sent before, the old one's. Starting over here also switches every
  tab to the owner as it is sent, as `demo_reset` answers (`persona`).

`/v2/dev/demo` (`src/app/dev/demo-page.tsx`) shows all of it, and
`tests/e2e/demo.spec.ts` drives it in Chromium and WebKit, in two tabs too.
