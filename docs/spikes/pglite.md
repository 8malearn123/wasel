# Spike: PGlite as the demo backend and the test database

Plan sections 3.1, 3.3, 3.4 and 3.6. The question: can PGlite (`@electric-sql/pglite`, Postgres compiled to WebAssembly) be both the in-browser demo backend at `/v2/` and the Node test database, with the same SQL running unchanged later on a self-hosted Supabase (Postgres 17)?

Measured on 2026-12-06. The code is in `spikes/pglite/` on branch `spike/pglite` (commit `24e11f0`); raw results are in `spikes/pglite/results/` on the same branch. Decisions taken from this report: D20 and D21 in [`../decisions.md`](../decisions.md).

## 1. Verdict

**GO, with five conditions.**

The spike's SQL ran unchanged on PGlite and on Postgres 17.12, with every test passing on both. That SQL is the platform bootstrap plus a sample domain with:

- RLS that isolates shops;
- SECURITY DEFINER commands and INVOKER reads;
- a deferred constraint trigger;
- gapless per-branch numbering;
- an idempotency table.

In the browser, PGlite boots from a prebuilt snapshot in about 0.3 s on localhost and answers a command in 7 ms (Chromium) or 15 ms (WebKit). It survives closing the leader tab without losing a sale or selling twice. In Node, each test file gets its own database in about 60 ms.

The five conditions:

1. **Pin `@electric-sql/pglite` to exactly `0.6.1`.** That is Postgres 19.0. Section 2 explains why not the last Postgres 17 build.
2. **Run the Postgres 17 tests from the first PR that touches SQL, and block merges on them.** Add a check for syntax that exists only on 18 and later. Five behaviours differ between the two engines, and two of them differ silently (section 5).
3. **Do not use `PGliteWorker`.** Use a small leader worker built on Web Locks and BroadcastChannel (about 100 lines, `web/leader.worker.ts`), which runs `rpc()` inside the leader in one protocol round trip. In this spike, PGliteWorker made commands about 10 times slower in Chromium and 16 times slower in WebKit, and reads 60–230 times slower. Worse, when the leader tab closed, its in-flight `query()` calls never returned, and its open transactions split in two (section 6, gotcha 1). **This changes plan 3.4**, which says "يعمل في PGliteWorker".
4. **Give every command an idempotency key and keep durability strict.** The leader transport resends any unanswered call to the next leader, so the key is what keeps a resent sale from happening twice. Strict durability means `syncToFs()` after each command, before answering. With `relaxedDurability` on, all 3 test sales were lost when the tab closed right after the call.
5. **Check on a real iPad before showing the demo to customers.** Playwright's WebKit is not iPadOS Safari, so three things are still unknown on the device:
   - memory: on the Mac, WebKit grew by 473 MB while booting;
   - background-tab suspension;
   - storage eviction.

Headline numbers (localhost, Apple M4, medians; section 3 has the rest):

| | Chromium 153 | WebKit 26.6 (Safari engine) |
|---|---|---|
| First visit: downloaded | 6.0 MB | 6.0 MB |
| First visit: until the first `rpc()` answer | 0.29 s (3.0 s at 20 Mbit/s) | 0.32 s (2.9 s at 20 Mbit/s) |
| Reload | 0.18 s | 0.19 s |
| Command `sell_unit`, p50 / p95 | 6.7 / 9.8 ms | 15 / 23 ms |
| Read `list_units`, p50 / p95 | 0.9 / 1.6 ms | 1 / 2 ms |
| Leader tab closed while another tab's sale waits | sale completes 154 ms later, sold once | 220 ms later, sold once |
| The same with PGliteWorker | sale rejected (retry needed); a plain query never returns | same |

In Node, each test file gets its own database in 62 ms, a call takes 0.1–0.3 ms, and 2–4 test workers is the sweet spot.

What this changes in the plan:

- **3.4:** use our own leader worker instead of `PGliteWorker` (condition 3).
- **3.1, "التنزيل نحو 4 إلى 5MB":** the first visit downloads 6.0 MB:
  - 2.65 MB of wasm;
  - 1.86 MB of file-system bundle;
  - 1.41 MB of snapshot;
  - 0.1 MB of JS.

  Letting Vercel compress the file-system bundle with brotli would bring the total to about 5.2 MB (section 4.7).
- **3.1, "تحميل مسبق عند المرور على زر الديمو":** the iPad has no hover. Start the download when the screen before the demo opens.
- **3.4, "تُبذر بنداء واحد":** the seed still runs as one call, but at build time, inside the snapshot. The browser never runs migrations or the seed: replaying them costs 0.9–1.3 s instead of 0.3 s.

## 2. Version to pin

| PGlite | Postgres | Released | On 2026-12-06 |
|---|---|---|---|
| 0.3.16 | 17.5 | 2026-03-10 | line no longer updated |
| 0.4.6 | 17.5 | 2026-05-25 | line no longer updated; the newest Postgres 17 build |
| 0.5.17 | 18.7 | 2026-11-19 | line no longer updated |
| 0.6.0 | 19.0 | 2026-11-23 | superseded by 0.6.1 |
| **0.6.1** | **19.0** | **2026-11-27** | **latest; pin this** |

Once a new minor version ships, only it gets fixes; older lines stop getting updates.

Pin it exactly, without `^`:

```json
"@electric-sql/pglite": "0.6.1"
```

Why 0.6.1 and not 0.4.6, the last Postgres 17 build:

- **0.4.6 lacks fixes the demo depends on**, all released after it:
  - 0.6.1 makes IndexedDB truncation persist;
  - 0.6.1 stops `syncToFs()` resolving before the data is written;
  - 0.5.13 makes `close()` wait for work in flight;
  - 0.5.12 runs initdb with `TZ=UTC`;
  - 0.5.15 adds `TransactionAbortedError`;
  - 0.5.16 adds package exports for the wasm and data files.
- **0.4.6 breaks in a Vite 8 production build.** Rolldown folds away its `globalThis.process?.env` guard, so the worker dies with "process is not defined". The spike had to shim `globalThis.process` to measure it.
- **0.4.6 is also slower** (section 3.5): the first visit takes 334 ms in Chromium and 493 ms in WebKit, against 287 and 318 ms, and a command 7.7 and 22 ms, against 6.7 and 15 ms.
- **The version gap is covered by the Postgres 17 gate,** which PIXA needs anyway: PGlite has a single connection, so concurrency can only be tested on a real server.

The IndexedDB name includes a hash of the PGlite version (section 4.5). An upgrade therefore gives every visitor a fresh demo database, instead of opening data files written by another engine build.

Upgrade on purpose, never automatically. An upgrade means:

1. both test suites, including `SPIKE_RPC=pipeline`, which tests the internal API the leader relies on;
2. a snapshot rebuild;
3. the browser smoke test (`npm run smoke:browser`).

## 3. Numbers

### 3.1 Browser: Chromium vs WebKit

How it was measured:

- **Build:** a production build (`vite build`, `base: '/v2/'`).
- **Server:** a local HTTPS server that behaves like Vercel. It brotli-compresses wasm, js, json and tar, but not octet-stream, and it serves hashed assets with an immutable cache header.
- **Browser state:** every scenario starts from a fresh on-disk browser profile, so a cold load has an empty HTTP cache and an empty IndexedDB, and a warm load really reads IndexedDB from disk.
- **Repeats:** cold, warm and relaunch figures are medians of 3 runs.
- **Calls:** the leader tab's latencies come from 40 calls per function, the follower tab's from 20.
- **Transport:** the leader transport unless a row says otherwise.
- **Demo database:** 240 units, 120 invoices and 54 KB of migrations.

Download and boot:

| | Chromium 153.0.8010.12 | WebKit 26.6 |
|---|---|---|
| First visit, bytes over the wire | 6.02 MB | 6.02 MB |
| First visit until the first `rpc()` answer | 287 ms | 318 ms |
| Same, throttled to 20 Mbit/s | 2968 ms | 2940 ms |
| Reload (IndexedDB + HTTP cache) | 180 ms | 186 ms |
| Browser restarted, same profile | 194 ms | 257 ms (see caveats: re-downloaded 4.61 MB) |
| Boot from `snapshot.tar.gz` instead of `.tar` | 283 ms | 318 ms |
| Boot by running initdb + 54 KB of migrations + seed instead | 922 ms | 1312 ms |
| Boot from the snapshot into memory only (no IndexedDB) | 230 ms | 264 ms |
| In the worker: compile wasm + inflate fs bundle (in parallel) | 46 ms | 59 ms |
| In the worker: fetch the snapshot | 28 ms | 35 ms |
| In the worker: `PGlite.create()` from the snapshot | 152 ms | 147 ms |

Calls, p50 / p95 in ms:

| | Chromium | WebKit |
|---|---|---|
| `sell_unit` (command), leader tab | 6.7 / 9.8 | 15 / 23 |
| `receive_unit` (command), leader tab | 6.3 / 11.7 | 15 / 21 |
| `list_units` (read), leader tab | 0.9 / 1.6 | 1 / 2 |
| `my_shops` (read), leader tab | 0.3 / 0.7 | 0 / 1 |
| `sell_unit`, follower tab | 8.8 / 22 | 18 / 24 |
| `list_units`, follower tab | 1.8 / 3 | 1 / 4 |
| `sell_unit`, `rpc()` through `transaction()` instead of one round trip | 10.2 / 13.1 | 31 / 40 |
| `list_units`, `rpc()` through `transaction()` | 4.3 / 6.5 | 14 / 20 |
| `sell_unit`, `relaxedDurability` (loses sales, see below) | 0.8 / 4.3 | 1 / 3 |
| `sell_unit`, memory only | 0.5 / 1.7 | 1 / 3 |

Commands cost more than reads because of the flush to IndexedDB after each one; the last two rows show the same call without it. WebKit rounds `performance.now()` to whole milliseconds.

Several tabs, durability and memory:

| | Chromium | WebKit |
|---|---|---|
| Second tab ready as a follower (downloads nothing, boots nothing) | 13 ms | 16 ms |
| Leader tab closed while a follower's sale waits behind a long query on the leader | completed 154 ms after the close; invoices +1 | completed 220 ms after; invoices +1 |
| Leader closed with two followers' sales queued | both completed in 159 ms; invoices +2 | both in 244 ms; invoices +2 |
| One of them sent again with the same idempotency key | `replayed: true`, no new invoice | same |
| Long read in flight when the leader closed | sent again, answered by the new leader | same |
| Sales lost when the tab closes right after the answer, strict (3 tries) | 0 of 3 | 0 of 3 |
| Same with `relaxedDurability` | 3 of 3 | 3 of 3 |
| Wasm heap of the leader | 134 MB | 134 MB |
| Browser memory (all processes), blank page then after a cold boot | 242 then 590 MB (+348) | 328 then 801 MB (+473) |

### 3.2 PGliteWorker, same pages

The same pages and the same `rpc()`, through `@electric-sql/pglite/worker` with `idb://`. Section 6 explains the cause.

| | Chromium | WebKit |
|---|---|---|
| First visit until the first `rpc()` answer | 417 ms | 855 ms |
| Reload | 302 ms | 713 ms |
| `sell_unit`, p50 / p95 | 65 / 83 ms | 248 / 346 ms |
| `list_units`, p50 / p95 | 58 / 64 ms | 228 / 327 ms |
| `sell_unit` with `relaxedDurability` | 3.7 / 6.5 ms | 4 / 9 ms |
| `sell_unit`, memory only | 3.1 / 4.6 ms | 4 / 6 ms |
| Second tab ready as a follower | 127 ms | 423 ms |
| Leader closed: command in flight | rejected with `LeaderChangedError` 6 ms after the close; the retry with the same key made a new sale in 233 ms (the first had never committed) | rejected after 8 ms; retry 1407 ms |
| Leader closed: a plain `query()` in flight | never settles (8 s timeout) | never settles |
| Leader closed: a `transaction()` open between two queries | resolves OK, but the tail no longer saw the head's transaction-local setting or its transaction id: the head was lost and the tail ran on its own | same |
| The app's `call()` (leader-change watchdog + retry with the same key) through a leader close | succeeded 201 ms after the close, sold once | 410 ms, sold once |

The transaction and in-flight-query rows behave the same on 0.4.6.

### 3.3 Build output (0.6.1)

| Asset | Raw | gzip -9 | brotli -11 | Fetched |
|---|---:|---:|---:|---|
| `snapshot-[hash].tar` | 16.34 MB | 2.30 MB | **1.41 MB** | first visit |
| `pglite-[hash].wasm` | 9.47 MB | 3.38 MB | **2.65 MB** | first visit, then from the HTTP cache |
| `pglite.data-[hash].gz` (fs bundle, gzipped at build time) | **1.86 MB** | | | first visit, then from the HTTP cache |
| `pglite-[hash].data` (the same bundle, raw) | 6.30 MB | 1.86 MB | 1.07 MB | never; Vite emits it because PGlite references it |
| `snapshot.tar-[hash].gz` | 2.30 MB | | | only for hosts that do not compress |
| `leader.worker-[hash].js` | 0.52 MB | 0.14 MB | 0.09 MB | every load (HTTP cache) |
| `initdb-[hash].wasm` | 0.30 MB | 0.13 MB | 0.11 MB | never in the recommended setup |
| `backend-[hash].js` (lazy chunk that starts the worker) | 0.04 MB | 0.01 MB | 0.01 MB | every load (HTTP cache) |

PGlite stays out of the app's entry chunk. The test page's entry chunk is 6.4 KB; the 38 KB backend chunk, which starts the worker, loads only when the demo starts.

### 3.4 Node (test database), PGlite 0.6.1

`npm run bench:node`, load average about 10:

| | |
|---|---|
| `PGlite.create()` from nothing (runs initdb) | 388 ms |
| The same + migrations | 406 ms |
| Template dump, `dumpDataDir('none')` | 41.1 MB tar in 23 ms |
| New database per test file, `PGlite.create({ loadDataDir: tar })` | **62 ms** |
| The same from `.tar.gz` | 103 ms |
| `clone()` of an open template | 59 ms |
| `rpc()` through `transaction()`: `sell_unit` / `list_units`, p50 | 0.29 / 0.18 ms |
| `rpc()` in one round trip: `sell_unit` / `list_units`, p50 | 0.21 / 0.11 ms |
| Memory per open database | 146 MB RSS; wasm heap 191 MB with the default `shared_buffers` (the browser snapshot, at 16 MB, has a 134 MB heap) |
| 16 test files of 30 sales each, 1 / 2 / 4 / 8 worker processes | 2.0 / 1.4 / 1.7 / 2.7 s |
| Peak RSS per worker process | 0.56–0.94 GB |

The test suites: 22 tests in 3 files, covering roles, RLS, function hygiene, plpgsql features, invariants, error keys and the parity probes. Three of them are concurrency tests, which prove something only on Postgres 17.

| Engine | Result | Duration reported by vitest | Global setup |
|---|---|---|---|
| PGlite 0.6.1 (Postgres 19.0) | 22 passed | 2.5 s | template built in 1.7 s |
| PGlite 0.6.1 with the one-round-trip `rpc()` | 22 passed | 1.8 s | 0.9 s |
| PGlite 0.5.17 (18.7), 0.4.6 (17.5), 0.3.16 (17.5) | 22 passed on each | 1.4–1.6 s | 0.5–0.7 s |
| Postgres 17.12, embedded | 22 passed | 1.5 s | initdb, start and migrations in 0.8 s |

### 3.5 PGlite 0.4.6 (Postgres 17.5), same harness

The same build and scenarios. 0.4.6 needed the `globalThis.process` shim to run at all (section 2). Leader transport unless stated.

| | Chromium, 0.6.1 | Chromium, 0.4.6 | WebKit, 0.6.1 | WebKit, 0.4.6 |
|---|---|---|---|---|
| First visit, bytes over the wire | 6.02 MB | 6.07 MB | 6.02 MB | 6.07 MB |
| First visit until the first `rpc()` answer | 287 ms | 334 ms | 318 ms | 493 ms |
| Reload | 180 ms | 208 ms | 186 ms | 335 ms |
| Boot by replaying migrations + seed | 922 ms | 1388 ms | 1312 ms | 2133 ms |
| `sell_unit`, p50 / p95 | 6.7 / 9.8 ms | 7.7 / 14 ms | 15 / 23 ms | 22 / 28 ms |
| `list_units`, p50 / p95 | 0.9 / 1.6 ms | 1.6 / 2.7 ms | 1 / 2 ms | 2 / 3 ms |
| PGliteWorker `sell_unit`, p50 | 65 ms | 72 ms | 248 ms | 246 ms |
| Leader closed: the queued sale completed after | 154 ms | 153 ms | 220 ms | 450 ms |
| Sales lost when the tab closes, strict / relaxed | 0 / 3 of 3 | 0 / 3 of 3 | 0 / 3 of 3 | 0 / 3 of 3 |
| Browser memory added by a cold boot | 348 MB | 368 MB | 473 MB | 458 MB |
| Load average during the run (start, end) | 2.8, 4.2 | 5.4, 5.8 | 3.5, 4.1 | 4.9, 5.9 |

## 4. Recommended setup

### 4.1 Vite

```ts
// vite.config.ts of the /v2 app (spikes/pglite/web/vite.config.ts is the tested version)
export default defineConfig({
  base: '/v2/',
  // esbuild pre-bundling breaks PGlite's new URL('./x.wasm', import.meta.url) in dev
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  // the worker uses dynamic import()
  worker: { format: 'es' },
  // never inline wasm, data or the snapshot as base64
  build: { target: 'es2022', assetsInlineLimit: 0 },
})
```

The worker imports its assets with `?url`. They get hashed names under `/v2/assets/`, so `base` works without any runtime path logic:

```ts
import wasmUrl from 'pglite-dist/pglite.wasm?url'          // alias to node_modules/@electric-sql/pglite/dist
import fsBundleGzUrl from './generated/pglite.data.gz?url'  // built by scripts/build-snapshot.ts
import snapshotUrl from './generated/snapshot.tar?url'
```

The spike uses an alias so that the same code also builds 0.4.6, which has no such exports. With 0.6.1 alone, `@electric-sql/pglite/pglite.wasm` is a package export; the spike did not test importing it that way.

### 4.2 Boot, inside the worker (`web/boot.ts`)

1. **Fetch the engine, in parallel:**
   - `WebAssembly.compileStreaming(fetch(wasmUrl))`;
   - `fetch(fsBundleGzUrl)` piped through `DecompressionStream('gzip')`.
2. **Look in IndexedDB** for `/pglite/<name>` with a `PG_VERSION` file. If it is there, open it (warm boot). Probing is required: PGlite throws "Database already exists, cannot load from tarball" when `loadDataDir` meets an existing database.
3. **Cold boot only:** fetch `snapshot.tar`.
4. **Create PGlite:**

   ```ts
   PGlite.create({
     dataDir: `idb://${name}`,
     pgliteWasmModule,
     fsBundle,
     initdbWasmModule: await WebAssembly.compile(EMPTY_WASM),
     loadDataDir,
   })
   ```

   `EMPTY_WASM` is the smallest valid module, 8 bytes. Passing it stops PGlite from downloading `initdb.wasm`, which is only needed to create a database from nothing.
5. **`SET ROLE authenticator`.** Outside `rpc()` the session then has the same lack of rights as PostgREST's login role, not a superuser's.
6. **Read the allow-list:** the functions in schema `api` that take `p jsonb`. `SECURITY DEFINER` or volatile makes a function a command; the rest are reads.

### 4.3 Transport: our own leader worker (`web/leader.worker.ts`, `web/backend.ts`)

How it works:

- **One worker per tab.** Every tab starts the same dedicated worker.
- **Leader election.** Each worker asks for the Web Lock `pixa-db:<name>:leader`. The one that gets it boots PGlite and leads until its tab goes away. The lock is released automatically when the tab dies.
- **Messages.** Tabs talk to the leader over one BroadcastChannel, `pixa-db:<name>`:
  - tab to leader: `{ t: 'call', id, name, params, session }`;
  - leader to tabs: `{ t: 'ret', id, ok, value | error }`;
  - leader to tabs: `{ t: 'leader' }`, "I am new: send again what I have not answered".
- **The leader runs one call at a time.** It keeps the last 500 answers by call id, so a call sent twice to the same leader runs once.
- **Tabs resend unanswered calls when a new leader announces itself.** A resent command that had already committed hits its idempotency key and returns the stored result (`replayed: true`). Reads simply run again.
- **Safety net.** The tab gives up after 60 s with a retryable `rpc.timeout`; nothing came close to that in the tests.

Measured: the follower adds about 2–3 ms per call (8.8 against 6.7 ms in Chromium), and the leader hand-over takes 150–250 ms.

Still to add for PIXA (not in the spike):

- **Cross-tab cache invalidation.** After each committed command, the leader broadcasts `{ t: 'changed', name }`, and every tab invalidates its TanStack Query caches from the invalidation map. Otherwise a sale made in one tab does not refresh the lists in another.
- **Background tabs.** When the leader's tab becomes hidden and another tab is waiting for the lock (`navigator.locks.query()`), the leader closes PGlite and releases the lock. iPadOS suspends background tabs, and a suspended leader would block the visible tab until the 60 s timeout. Untested; verify on the iPad.
- **"Reset the demo".** The leader closes PGlite, deletes its IndexedDB database and boots from the snapshot again. Calls in flight are resent, as after any leader change.
- **Failed boot.** Report a failed boot to every tab, so the UI can show an error or switch to the fallback (section 8).

### 4.4 `rpc()` inside the leader: one round trip (`createPgliteRpc` in `src/rpc.ts`)

Each call is one `execProtocol()` buffer with these messages:

1. Parse, Bind and Execute for the setup statement: `set_config('role', …, true)`, `set_config('request.jwt.claims', …, true)` and `set_config('pixa.clock_now', …, true)`, plus `transaction_read_only` for reads.
2. Parse, Bind and Execute for `select api.<name>($1::text::jsonb)`.
3. Sync.

Postgres runs everything before a Sync as one implicit transaction. It commits at Sync, or rolls back at the first error, including errors raised at COMMIT by deferred triggers; a test covers that. That is the same transaction PostgREST runs for a request, without two extra round trips for BEGIN and COMMIT.

The call holds both of PGlite's locks:

- **The query lock,** because `execProtocol()` is not safe to run concurrently.
- **The transaction lock,** because otherwise a call could run inside someone else's open `transaction()`.

It then flushes to IndexedDB after commands only. With `transaction()`, PGlite syncs after BEGIN, even for reads, and does not sync after COMMIT.

Gain over `transaction()`:

| | Chromium | WebKit |
|---|---|---|
| Commands | 10.2 → 6.7 ms | 31 → 15 ms |
| Reads | 4.3 → 0.9 ms | 14 → 1 ms |

It relies on `execProtocol()`, which is public, and on `_runExclusiveTransaction()`, which is public but underscored. The Node suite runs the same adapter (`SPIKE_RPC=pipeline npm run test:pglite`), so an upgrade that breaks it fails the tests.

### 4.5 IndexedDB name and lifecycle

- **Name:** `/pglite/pixa2-demo-<hash12>`. The hash is a sha256 of the PGlite version, every migration, the seed and the settings baked into the snapshot (`scripts/build-snapshot.ts` writes it to `manifest.json`). Any change gives a fresh database; a build can never open a database written by different SQL or a different engine.
- **Lock and channel names come from the same name.** Two deploys of the same database share one leader; different databases never do.
- **PGliteWorker gets this wrong by default.** Its default `id` contains the worker's hashed URL, so two deploys open in two tabs would elect two leaders that write the same IndexedDB database. If PGliteWorker is ever used, set `id` explicitly.
- **Clean up old databases.** After booting, the leader should delete other `/pglite/pixa2-demo-*` databases (`indexedDB.databases()`). Not in the spike.
- **Treat the demo database as disposable.** Call `navigator.storage.persist()`, but expect losses anyway: browsers evict storage under pressure, and Safari deletes a site's script-written storage after 7 days of browser use without a visit to it.

### 4.6 Snapshot (`scripts/build-snapshot.ts`)

The build:

1. **Create with 1 MB WAL segments:** `PGlite.create({ initDbStartParams: ['--wal-segsize=1'] })`. The default is 16 MB, and IndexedDB stores whole files, so every flush rewrites the current segment.
2. **Run the migrations, then the demo seed as one call.**
3. **Drop `template0` and `template1`.** PGlite never runs `CREATE DATABASE`.
4. **Bake in settings:**
   - `ALTER SYSTEM SET max_wal_size = '32MB'`: single-user Postgres checkpoints only when the WAL passes this, 1 GB by default;
   - `min_wal_size = '4MB'`;
   - `shared_buffers = '16MB'`.

   Then `CHECKPOINT`.
5. **Dump it:** `dumpDataDir('none')` gives `snapshot.tar`: 16.3 MB raw, 1.41 MB with brotli.
6. **Write `manifest.json`** (the hash and the IndexedDB name).

What the trimming saves, on the data directory right after the migrations (`npm run inspect:datadir`):

| Data directory | Raw | gzip -9 | brotli -11 |
|---|---:|---:|---:|
| As `initdb` leaves it | 41.1 MB | 4.47 MB | 2.89 MB |
| With 1 MB WAL segments | 31.7 MB | 4.25 MB | 2.69 MB |
| Then templates dropped and a CHECKPOINT | 15.4 MB | 2.35 MB | 1.44 MB |

Ship the `.tar`, not a `.tar.gz`. Vercel compresses `application/x-tar` with brotli, which is 39% smaller here than gzip (1.41 against 2.30 MB), and the worker then has no gunzip to do. Keep a `.tar.gz` only for hosts that do not compress.

Rebuild the snapshot in CI on every build. It is a build artifact, made from SQL in about 0.7 s, and never committed.

### 4.7 Hosting on Vercel

- **Cache hashed assets for good.** Give everything under `/v2/assets/` `Cache-Control: public, max-age=31536000, immutable` (a `headers` entry in `vercel.json`).
- **Compression depends on the content type.** Vercel compresses html, js, json, `application/wasm` and `application/x-tar`, with brotli when the browser asks for it; browsers only ask for `br` over HTTPS. It does not compress `application/octet-stream`, which is what `pglite.data` is served as. So the spike ships `pglite.data.gz` and inflates it in the worker.
- **Possible saving.** Served under a `.tar` name, the same bundle would get brotli: 1.07 MB instead of 1.86 MB, 0.8 MB less on every first visit. Try it on a preview deploy; it was not tested on Vercel itself.
- **Start early.** Begin the download when the screen before the demo opens, by importing the backend module and starting the worker. The iPad has no hover, so "on hover" does not work there.

### 4.8 Errors in JS

PGlite and node-postgres throw errors with the same fields and the same values: `code` (the SQLSTATE), `message`, `detail`, `where`, `routine` and `severity`. Recorded on both engines:

```json
{ "code": "P0001", "message": "unit.not_found", "detail": "{\"unit_id\": \"…\"}",
  "where": "PL/pgSQL function api.sell_unit(jsonb) line 58 at RAISE", "routine": "exec_stmt_raise" }
```

The convention:

```sql
raise exception using errcode = 'P0001', message = 'unit.not_found',
  detail = jsonb_build_object(...)::text;
```

`toRpcError()` turns these into `RpcError { key, code, detail, retryable }`:

| What the error is | Becomes |
|---|---|
| `P0001` | `key` = the message; `detail` parsed from JSON |
| 40001, 40P01, 55P03, 57014 (serialization failure, deadlock, lock not available, statement timeout) | `db.<code>`, `retryable: true` |
| Any other SQLSTATE | `db.<code>` |
| No answer or a broken transport | `rpc.timeout` or `rpc.transport` |

An error raised by a deferred trigger at COMMIT arrives with the same shape, through `rpc()` too (tested).

On the server, PostgREST returns `{ code, message, details, hint }`. Note `details`, plural; the server adapter maps it to the same `RpcError`.

### 4.9 Test harness (`test/global-setup.ts`, `test/harness.ts`)

PGlite in Node (`npm run test:pglite`):

- **`globalSetup` builds the database once:** PGlite, then the migrations, then `dumpDataDir('none')` to a tar file in the temp directory.
- **Every test file loads its own copy:** `PGlite.create({ loadDataDir })`, 62 ms for the untrimmed 41 MB template. That is as fast as `clone()` (59 ms), which would also need the template open in each worker. Trimmed like the demo snapshot (section 4.6), a copy loads in about 40 ms.
- **Every test creates its own shop and users,** so nothing is truncated between tests.
- **`afterEach` checks the invariants:** `select * from private.invariant_violations()` must return nothing.
- **Use the same `rpc()` adapter as the browser leader** (`createPgliteRpc`).
- **Run 2–4 workers** (`maxWorkers`). For 16 files, two workers were fastest (1.4 s) and four close (1.7 s), while eight were slower than one (2.7 against 2.0 s). Each worker peaks at 0.6–0.9 GB.

Postgres 17 (`npm run test:pg17`): the same test files on a real server.

- **The server comes from `embedded-postgres` 17.12,** whose binaries arrive as npm packages: no Docker, nothing installed on the system.
- **One cluster per run.** It gets the same migrations, plus a template database.
- **Each test file gets a copy** with `create database … template …`.
- **API calls log in as `authenticator`,** like PostgREST, through their own pool; setup and assertions use a superuser pool.
- **Run the concurrency tests here.** These include two cashiers selling the same unit and 20 parallel sales getting gapless numbers. On PGlite, which has one connection, they pass without proving anything.

In CI, add `supabase start` for the PostgREST layer: `supabase-js` calls, the `details` field and the JWT claims. The embedded server tests the SQL, not PostgREST.

## 5. Differences between PGlite 0.6.1 and Postgres 17

Every row was measured on both engines (`test/platform.test.ts`, results in `results/platform-*.json`).

| | Postgres 17.12 | PGlite 0.6.1 (Postgres 19.0) | Rule for PIXA SQL |
|---|---|---|---|
| Role a deferred or AFTER trigger runs as | the role active when it fires; at COMMIT that is `authenticated` | the role that queued the event (the DEFINER function's owner) | A trigger function that reads tables is `SECURITY DEFINER` with `set search_path = ''`. **Silent:** passes on PGlite, `permission denied` on 17. |
| `('null'::jsonb)::int` | error 22023 | `NULL` | Read scalars as text: `(p->>'x')::int`, never `(p->'x')::int`. **Silent:** works on PGlite, error on 17. |
| `uuidv7()` | does not exist | exists | `gen_random_uuid()` |
| Generated column without `STORED` | syntax error | virtual column | Always write `STORED`. |
| `RETURNING old.*, new.*` | error | works | Not allowed. |
| Login role | PostgREST logs in as `authenticator` (not a superuser, cannot use schema `auth`) | `postgres`, a superuser | The worker runs `SET ROLE authenticator` after booting. Tests call through an `authenticator` pool on 17. |
| Default collation | whatever the server was created with (the spike's PG 17 used `--locale=C`) | `C` (byte order), ctype `C.UTF-8`; libc `en_US` also sorts by bytes; ICU sorts like its root locale, and `locale = 'ar'` gave the same order | Check the real server. Where users see an order, use `collate "und-x-icu"`, which exists on both and gave the same order (`a A b B e é f أ ا ب`), or sort in the UI with `Intl.Collator('ar')`. |
| Time zone | UTC (the spike sets it; set it on the server too) | UTC | `timestamptz` everywhere; the app formats in Asia/Riyadh. |
| Connections | many | one; every call is serialized | Concurrency tests run only on 17. |
| Error fields seen in JS | `code`, `message`, `detail`, `where`, `routine` | identical | None |
| `alter default privileges in schema x revoke … from public` | does nothing | does nothing | Revoke the global default (`alter default privileges revoke execute on functions from public`), then grant each function explicitly. |
| Extensions | Supabase's set | only what PGlite bundles | None, as the plan says: no pg_cron, pg_net, vault, pg_graphql, uuid-ossp or pgcrypto. `gen_random_uuid()` and `sha256()` are built in on both. |

All 22 tests pass on PGlite 0.3.16, 0.4.6, 0.5.17 and 0.6.1, and on Postgres 17.12. The parity probes record the differences above and assert them by server version.

A lint for PIXA: reject `uuidv7(`, `returning old`, `returning new`, `generated always as (…)` without `stored`, and `->` followed by a cast to a scalar type, in `pixa/db/**/*.sql`. The Postgres 17 job catches the rest.

## 6. Gotchas

The three that matter most:

1. **PGliteWorker is the wrong transport for this app.**
   - **Cost.** PGliteWorker forwards every step of a transaction as its own message to the leader, and the leader flushes to IndexedDB after each of them. That comes to about 40 messages and about 17 flushes per `rpc()` call, counted in the 0.6.1 source. The result is 58–65 ms per call in Chromium and 228–248 ms in WebKit, against 3–4 ms when IndexedDB is out of the picture.
   - **Failure modes when the leader tab closes:**
     - a request in flight is rejected with `LeaderChangedError`, so it must be retried;
     - a plain `query()` in flight never settled in either browser;
     - a `transaction()` that was between two queries resolved OK, although its first half was gone. The tail no longer saw the head's transaction-local setting or its transaction id, and ran on its own on the new leader. For `rpc()`, the function would then run without the role and claims set at the start of the call. Any transaction of several statements can commit its second half alone, reported as success.
   - **Fix.** The leader worker of section 4.3: one message per call, 0 flushes per read and 1 per command, and calls resent to the next leader.
2. **The pinned PGlite is Postgres 19, and production is 17.** SQL that passes on PGlite can fail on 17, and two of the differences are silent: the deferred-trigger role and the `jsonb` null cast. The only Postgres 17 build, 0.4.6, is unmaintained, lacks the persistence fixes and breaks under Vite 8. **Fix:** the Postgres 17 tests block merges, the lint above, and the rules in section 5.
3. **Durability is opt-in.**
   - **`transaction()` does not sync after COMMIT.** PGlite syncs to IndexedDB after statements outside a transaction, but not there.
   - **`relaxedDurability` loses sales:** all 3 of 3 when the tab closed right after the answer, in both browsers.
   - **Fix.** Keep durability strict, call `syncToFs()` after each command, and answer only after it. That costs about 6 ms per command in Chromium and 14 ms in WebKit, and is why commands cost more than reads. IndexedDB stores whole files, hence the 1 MB WAL segments.

The others:

4. **The session is a superuser.** PGlite logs in as `postgres`, where RLS and grants do not apply. Run `SET ROLE authenticator` after booting, and switch roles per call with `set_config('role', …, true)`, as PostgREST does. The platform tests prove RLS and grants are enforced after the switch.
5. **`loadDataDir` throws if the database already exists.** Probe IndexedDB first (`idbHasPgData` in `web/boot.ts`).
6. **Vercel does not compress `application/octet-stream`.** `pglite.data` would cost 6.3 MB raw; ship it gzipped, or under a `.tar` name (section 4.7).
7. **Browsers only ask for brotli over HTTPS.** Over plain HTTP, WebKit asked for gzip and deflate only. Measure over HTTPS.
8. **Vite specifics:**
   - `optimizeDeps.exclude` and `worker.format: 'es'` are required (section 4.1);
   - pass `pgliteWasmModule`, `fsBundle` and the empty `initdbWasmModule` explicitly. Otherwise PGlite fetches the files itself: `pglite.data` raw (6.3 MB, which Vercel does not compress), and `initdb.wasm`, which a snapshot boot does not need;
   - Vite still emits the raw `pglite.data` (6.3 MB) because PGlite references it. It is never fetched; it only adds to the deploy's size.
9. **PGlite 0.4.6 with Vite 8: "process is not defined"** (section 2). Fixed in 0.5 and later.
10. **Memory.** The wasm heap is 134 MB. A cold boot added 348 MB (Chromium) and 473 MB (WebKit) to the browser's total memory on the Mac. An iPad with 4 GB may discard the tab in the background, so the database must reopen from IndexedDB cleanly; on the Mac it does, in 0.2 s. Check this on the device.
11. **One connection.** The leader runs one call at a time, so a slow report blocks every tab's sales until it ends. Keep demo queries small and indexed.
12. **The one-round-trip adapter uses lower-level API.** It relies on `execProtocol()`, `runExclusive()` and `_runExclusiveTransaction()`. The exact pin and the pipeline test run guard it.
13. **Text order.** PGlite sorts by bytes (`A B a b`, Arabic after Latin), unless a collation is named explicitly (section 5).
14. **WebKit kept nothing in its HTTP cache across browser restarts in these tests**, and re-downloaded 4.61 MB. That is probably the self-signed certificate or Playwright's WebKit profile; Chromium, with the certificate pinned, re-downloaded nothing. Check on the iPad.

## 7. Limits

- **Size of the demo database.** The snapshot is 16.3 MB with 240 units and 120 invoices, nearly all of it system catalog and WAL. Every row is in the first download and in the first IndexedDB write. Measured in Node (`npm run probe:scale`):

  | Demo data | Snapshot, raw | Snapshot, brotli | Load in Node |
  |---|---:|---:|---:|
  | 240 units, 120 invoices (the spike's) | 16.3 MB | 1.41 MB | 41 ms |
  | 2,400 units, 1,200 invoices | 19.5 MB | 1.87 MB | 38 ms |
  | 6,000 units, 3,000 invoices | 27.2 MB | 3.14 MB | 43 ms |

  The download grows with the data; loading barely does. The browser's first IndexedDB write of a bigger snapshot was not measured. Keep the demo data to what the demo shows.
- **Per-call cost.** It should not grow with the database size: a command flushes the current 1 MB WAL segment and the few small files it touched, and table files are written only at checkpoints. Checkpoints, about every 32 MB of WAL, should rewrite the touched table files whole, so expect an occasional slower command after many sales. Neither was measured at larger sizes.
- **One instance per database per browser.** The leader worker guarantees that across tabs. Do not open the same `idb://` name in two workers.
- **No server features:** no `LISTEN/NOTIFY` across tabs, no background jobs and no extensions beyond PGlite's bundle. The plan already avoids all of them; time-based rules use `private.clock_now()`.
- **A snapshot only works with the PGlite build that made it.** The data directory format is the Postgres major version's. The hash in the IndexedDB name handles this.
- **Browsers.** Tested in Chromium 153 and WebKit 26.6 on macOS. Firefox and real iPadOS Safari were not tested.

## 8. Fallback: a TypeScript in-memory backend behind the same `rpc()` port

For when PGlite cannot run:

- no WebAssembly, Web Locks, BroadcastChannel or IndexedDB (some private modes);
- the boot fails or takes more than a few seconds;
- the iPad check fails on memory.

The UI does not change: it only knows `rpc(name, params)` and `RpcError`.

Design:

- **Same port.** `createMemoryRpc(seed): Rpc` has the same signature as `createPgliteRpc`. The leader worker calls it instead of PGlite, so tabs, messages, resending and idempotency stay the same.
- **State.** One plain object of tables (`Map`s keyed by id) inside the leader worker. Each call works on a draft and swaps it in only if the whole call succeeds; the tables are small, so `structuredClone` of the touched tables is enough. A failed call therefore changes nothing and uses no invoice number, like a rolled-back transaction.
- **Same rules, written again in TypeScript, once per command.** A sale, for example, must check:
  - membership (`claims.sub` against the shop's members);
  - the unit's state;
  - the idempotency key;
  - the next gapless number in the branch's series;
  - the invoice balance;
  - and it must throw `new RpcError('unit.not_in_stock', 'P0001', detail, false)` with the same keys and `detail` shapes.

  Reads filter by shop the way the RLS policies do.
- **Parity is enforced by tests, not by care.** The same contract tests (`test/invariants.test.ts` style: isolation, sold once, gapless numbers, error keys) run against three adapters: PGlite, Postgres 17 and Memory. Any command the memory backend does not implement throws `rpc.unavailable`, and the UI shows "not in the offline demo".
- **Seed.** At build time, export the snapshot's tables to JSON (`select json_agg(t) from app.x t`, one query per table). The memory backend loads that JSON, so both backends show the same demo data.
- **Persistence.** After each command, write the state to IndexedDB, under the same hash-named key the PGlite database uses. It is small, so the whole object can be written each time.
- **Time.** Use `options.now`, like `pixa.clock_now`.
- **Cost.** It is cheap to ship (tens of KB, no wasm, boots at once) and costly to keep: every command exists twice, and the copies drift. That is why it is only a fallback. Limit it to the demo's paths, and let the contract tests decide what it may claim to support.
- **Switching.** Feature-detect first. Then use PGlite, and fall back if it fails to boot, or takes more than a few seconds once its files have downloaded. Never switch in the middle of a session: the two backends do not share data.

## 9. How to reproduce

Run everything from `spikes/pglite/` (Node 22 or later):

```sh
npm ci
npx playwright install chromium webkit

npm run probe:versions            # which Postgres each PGlite version runs -> results/versions.json
npm run test:pglite               # the 22 tests on PGlite 0.6.1
SPIKE_RPC=pipeline npm run test:pglite   # the same with the one-round-trip rpc()
SPIKE_PGLITE_PKG=pglite-v04 npm run test:pglite   # on 0.4.6 (also pglite-v03, pglite-v05)
npm run test:pg17                 # the same tests on embedded Postgres 17.12
npm run bench:node                # Node numbers -> results/node-bench-pglite.json

npm run build:web                 # snapshot + Vite build of the test page (0.6.1)
npm run build:web:v046            # the same for 0.4.6
npm run smoke:browser             # boots both transports in Chromium and WebKit
npm run measure:browser -- --variant v061 --runs 3   # -> results/browser-v061-*.json
npm run summarize:browser -- v061 # the tables in section 3
npm run serve -- v061 4173 --https   # the Vercel-like server, to try the page by hand
```

Three more probes:

- `npm run inspect:datadir`: what the snapshot trimming saves;
- `npm run probe:scale`: snapshot size against the amount of demo data;
- `npm run probe:memory`: the wasm heap with different `shared_buffers` settings.

## 10. Caveats

- **Localhost.** There is no network latency, apart from the 20 Mbit/s run. On a real connection, the first visit is the download time plus about 0.3 s.
- **A shared machine.** One Apple M4 (10 cores, 16 GB), with other projects' video renders running at times. Each results file records the load average; for the runs quoted here it was 3–6, and up to 11 for the Node benchmark and the PGliteWorker multi-tab re-run. A first 0.4.6 WebKit run that met a load of 30–60 was thrown away and repeated.
- **A self-signed certificate.** Chromium had its key pinned and cached normally. WebKit re-downloaded the files after a browser restart (gotcha 14).
- **Playwright's WebKit on macOS is not Safari on an iPad.** It has the same engine, but not the same memory limits, background-tab rules or storage policy. One session on a real iPad is needed before the demo is shown to customers:
  - cold and warm boot;
  - two tabs;
  - closing the leader;
  - switching apps;
  - memory.
- **Small samples.** 40 calls per latency figure (20 for the follower tab) and 3 runs per boot figure: enough to rank options, not for exact percentiles.
