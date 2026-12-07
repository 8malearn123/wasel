# backend

The one seam between the screens and the data (plan 3.4, contracts 1.1).
Every read and write is an `api.<name>(p jsonb)` endpoint of the database,
called through the port. An adapter decides where it runs: Postgres in this
browser for the demo (`adapters/pglite`), Supabase for the product
(`adapters/supabase`, phase 5). Both run the same SQL, so screens never
change. Import from `@/backend`.

```tsx
import { useErrorText, useNow, useRpcMutation, useRpcQuery } from '@/backend';
import { useFormat } from '@/i18n';

function ShopName() {
  const format = useFormat();
  const now = useNow();
  const shop = useRpcQuery<Shop>('get_shop');
  const rename = useRpcMutation<unknown, { version: number; trade_name: string }>('update_shop_profile');
  const error = useErrorText(shop.error ?? rename.error);
  // …
  rename.mutate({ version: shop.data.profile.version, trade_name: name });
  // format.relative(shop.data.updated_at, now)
}
```

## What the port does for every call

- **Only the database's endpoints.** `api.generated.ts` lists them, read from
  the database at build time with each one's kind and scope. A name not in it
  is refused (`internal_error`, `reason: 'not_in_api'`). The demo's tools
  (`demo_*`) go only through the demo's adapter.
- **The envelope** (contracts 1.2). Screens never write it:
  - `idempotency_key` on every command (1.4).
  - `shop_id` and the active `branch_id` on every member endpoint, from
    `<ShopScopeProvider>`. The caller's own endpoints get neither:
    `create_shop`, `get_session`, `get_clock` and the demo's tools. The
    database refuses those fields there.
- **Retries.** `retry_conflict` (40001, 40P01) is sent again up to 3 times
  with the same key. Nothing else is retried by itself.
- **Errors.** Every call rejects with a `PixaError`: a key of the error
  catalog (contracts 2.4), its `details`, and its words in the app's
  language.
- **Changes.** Every committed command, in this tab or another, marks the
  queries it changes stale (`invalidation.ts`).
- **The actor.** With `as`, a call is sent only while the adapter acts as
  that actor (below).
- **The network.** The adapter says whether its calls need it
  (`Adapter.networkMode`), and the hooks give every query and command its
  answer as TanStack Query's `networkMode`. The server's do (`'online'`, the
  default): while the device is offline a query waits, and is sent once it
  is back. The demo's run in this browser (`'always'`), so an iPad on a weak
  Wi-Fi keeps working.

## Reading

`useRpcQuery<T>(name, params?, options?)` is TanStack Query's `useQuery` on
one endpoint. It resolves to the envelope's `data` and is keyed
`['rpc', name, params, actor]`, with the scope's `shop_id` and `branch_id`
in `params`. So two shops, branches or actors never share an answer.
`options` are `useQuery`'s, except the key and the function.

A query that fails is asked again only as the app's QueryClient says
(`createQueryClient`, `query-client.ts`): what the database refused is its
answer, shown at once (`permission_denied`, `not_found`…, unless the error
is `retryable`); a transport failure (`network_unavailable`) is asked again
twice at most. TanStack Query's own default asked three more times, the
last 7 s after the first.

## The actor

Who a call runs as is the adapter's to say: in the demo, the persona it acts
as (contracts, «الديمو»); on the server, the signed-in user. The adapter
names it (`Adapter.actor()`), with a new name whenever the answers so far
may not be this one's. The demo's is its persona and its run, and the run
grows each time the demo starts over, here or in another tab (`reset()`,
`api.demo_reset`).

`<ActorProvider actor>` says who the screens below act as. The frame sets
it to the actor of the session it shows (`src/app/session-root.tsx`), so
while the demo switches persona the screens on view stay their member's
until the next member's session is in. Below it:

- **Every answer is kept under its actor.** A screen never reads another
  actor's answer, not even while its own loads: `placeholderData`
  (`keepPreviousData`) keeps only the same actor's.
- **A call is sent only as the screen's actor.** The port below it is bound
  to the actor (`actingAs`), and checks before each try, a retry's too. So
  an answer is always the one of the actor its key names.
- **A query asked as another keeps its last answer.** Once the adapter acts
  as someone else, a screen still up does not refetch (on a change, a
  focus, a retry or by hand). It keeps what it showed, and is asked again
  only if the adapter acts as its actor again.
- **A command from a screen whose actor is gone is not sent:** it fails with
  `internal_error` (`details.reason: 'acting_as_another'`), which reads
  «لم يُرسل: تبدّل الدور أو بدأ الديمو من جديد قبل إرساله.» (`portErrors` in
  the i18n catalogs: the database's catalog has no key for it). A call that
  must run as whoever the adapter acts as now passes `{ as: null }`. The
  frame holds its screens while the demo switches, so this is rare
  (`src/app/session-root.tsx`).
- **Old actors' answers are left to the cache's garbage collection** (five
  minutes unseen). Acting as a persona again shows their last answers at
  once, while they refetch.

`useActor()` reads it. `rpcKey(name, params)` without an actor is the start
of every actor's key, so invalidating by it reaches them all. A list that
keeps its own query (`useCursorRows`) keys it by
`rpcKey(name, withShopScope(name, params, useShopScope()), useActor())`,
calls through `usePort()`, already bound to the actor, and passes its
`networkMode`.

In production the server's adapter has no actor: its user changes only by
signing in or out, and **signing out (phase 5) clears the whole cache**
(`queryClient.clear()`), so nothing of one user is ever there for the next.

## Writing

`useRpcMutation<T, P>(name, options?)` is `useMutation` on one command, with
**one idempotency key per action of the user**:

- Trying the same request again after an error reuses its key. A command
  that committed before its answer was lost is not run twice: the database
  replays its answer (`meta.replayed`).
- A success, or a different request, starts a new action with a new key.
- A key in `params` wins, for a screen that keeps its own (an outbox).

After it commits, the queries it changes are refetched, here and in every
other tab.

## Stored files

A logo or a photo is a file first, then its record (contracts
`create_attachment`): `usePort().files` keeps the file at its
`storage_path`, and the command records it there. The path names one file
for good (`<shop_id>/logo/<sha256>.png`), so a screen reads it back by its
path and keeps it (`staleTime: Infinity`).

- The demo's adapter keeps them in this browser, in IndexedDB beside its
  database (`adapters/pglite/files.ts`); starting the demo over empties it.
- The server's will use Supabase Storage (phase 5).
- The fixtures keep none: `files` is null, and a screen leaves out what
  needs one.

## Errors

- `useErrorText(error)` gives `{ message, hint }` in the app's language. It
  is written again when the language changes, so show it, not
  `error.message`.
- `isPixaError(error, 'version_conflict')` tells one error from another.
- `error.details` holds what the database said (`{ field, rule }`,
  `{ entity }`…), for a screen that points at the field.

The words come from `private.error_catalog`, exported to
`src/i18n/catalogs/errors.{ar,en}.generated.ts`. A key the catalog lacks,
as from a newer server, reads as `internal_error`.

## Time

Screens count «منذ 5 دقائق», today and countdowns from the database's clock,
never `Date.now()` (contracts 1.8, D25).

- `useNow(everyMs = 60_000)` is the database's now as a `Date`. It moves
  every `everyMs` and stands still while the demo's clock is frozen.
- `useClock()` gives the clock itself (`now()`, `offsetMs`, `frozenAt`), for
  code outside render.

`<ClockProvider>` reads `api.get_clock` once, and again after
`demo_set_clock` and `demo_reset`. Until it answers, and in production
(offset 0, never frozen), it is the device's clock.

## Scope

`<ShopScopeProvider shopId branchId>` says where the member is working. The
frame sets it from `get_session` and the branch the member picked, and the
hooks below it send both. `shopId={null}` means outside a shop (sign-up,
choosing a shop). Pass only an `operable` branch from `get_session`: the
database refuses a branch the member may not use now.

`useShopScope()` reads it. `withShopScope(name, params, scope)` does what the
hooks do, for a call outside them (`usePort().rpc(…)`).

## Setting it up: the frame (plan 2.5)

The frame owns `src/app/session.ts` (`useFrameSession()`, `useActiveBranch()`
and `now`). Wired to the port, it reads:

```tsx
import {
  ActorProvider, BackendProvider, ClockProvider, createPort, ShopScopeProvider,
  useErrorText, useNow, useRpcQuery, useShopScope,
} from '@/backend';
import { demoAdapter } from '@/backend/adapters/pglite/client';
import { NowProvider } from '@/design';

// In a lazy route's module, never the main bundle's: demoAdapter() starts the
// demo's worker, which downloads its engine and snapshot (about 6 MB over the
// wire the first time, docs/spikes/pglite.md).
const adapter = demoAdapter();
const port = createPort(adapter);

export function SessionRoot({ children }: { children: ReactNode }) {
  // Who the demo acts as now: a new actor for another persona, and after each start over.
  const { actor } = useSyncExternalStore(adapter.onStatus, adapter.status);
  return (
    <BackendProvider port={port}>        {/* under the app's QueryClientProvider */}
      <ActorProvider actor={actor}>
        <ClockProvider>
          <DatabaseNow>
            <SessionGate>{children}</SessionGate>
          </DatabaseNow>
        </ClockProvider>
      </ActorProvider>
    </BackendProvider>
  );
}

/** The design system's «today» (DataTable, periods) from the database's clock. */
function DatabaseNow({ children }: { children: ReactNode }) {
  return <NowProvider now={useNow()}>{children}</NowProvider>;
}

function SessionGate({ children }: { children: ReactNode }) {
  const chosenShop = useChosenShop(); // the frame's: the shop the member picked, or null
  const session = useRpcQuery<FrameSession>('get_session', chosenShop ? { shop_id: chosenShop } : {});
  const error = useErrorText(session.error);
  if (session.isPending) return <BootScreen />;
  if (error) return <ErrorState title={error.message} fix={error.hint ?? ''} />;
  const active = session.data.active ?? null;
  // The branch the member picked, if it is still operable; else the first operable one.
  const branchId = pickBranch(active?.branches ?? []);
  return (
    <FrameSessionContext value={session.data}>
      <ShopScopeProvider shopId={active?.shop_id ?? null} branchId={branchId}>
        {children}
      </ShopScopeProvider>
    </FrameSessionContext>
  );
}

export const useFrameSession = () => use(FrameSessionContext);
export const useActiveBranch = () => useShopScope()?.branchId ?? null;
export { useNow };
```

- `get_session` is the caller's own endpoint: the port adds no scope to it,
  so the frame passes the shop it picked (`in: { shop_id?: uuid }`).
- It is refetched after the commands that change it (`update_shop_profile`,
  `update_role`, and every command not in `INVALIDATES`), and after a demo
  reset or persona switch. A new `perm_version` arrives that way.
- Switching branch is a new `branchId` on `<ShopScopeProvider>`: every query
  below is keyed by it, so it refetches and never shows the other branch's
  answer.
- Switching persona, or starting over, is a new actor: as above, the screens
  below never show the last one's answers. The frame goes further
  (`src/app/session-root.tsx`): it keeps the last member's screens, with
  their own answers, until the next member's session and clock are in, then
  opens where that member starts.

`src/app/dev/demo-page.tsx` is the same wiring, small, with a test in two
browsers (`tests/e2e/demo.spec.ts`).

## Adding an endpoint

1. Write `api.<name>` in a migration (contracts 1.5), and its row in
   contracts 6.
2. `npm run demo-db` regenerates `api.generated.ts` (kind and scope), the
   error catalogs and the demo's snapshot. Commit the TypeScript. CI runs
   `npm run demo-db -- --check` and fails on a stale file.
3. If the command changes only some queries, add a row to `INVALIDATES`
   (`invalidation.ts`). Without one it refetches everything: always right,
   only slower. A test checks each row names a command and queries.

## Files

| File | What |
|---|---|
| `port.ts` | `createPort(adapter)`, the allow-list, the envelope, retries, changes, the actor (`as`, `actingAs`) |
| `context.ts` | the hooks: `useRpcQuery`, `useRpcMutation`, `useNow`, `useErrorText`, `useShopScope`, `useActor` |
| `provider.tsx` | `BackendProvider`, `ActorProvider`, `ClockProvider`, `ShopScopeProvider` |
| `query-client.ts` | the app's QueryClient: which failed queries are asked again (`retryQuery`) |
| `api.generated.ts` | the endpoints, and the read-only and wind-down lists (contracts 1.9), from the database |
| `pixa-error.ts`, `rpc-error.ts` | errors: SQLSTATE to catalog key (contracts 1.3) |
| `idempotency.ts` | UUIDv7 keys, and the request's stable JSON |
| `clock.ts` | the database's clock (contracts 1.8) |
| `invalidation.ts` | which queries a command makes stale |
| `adapters/pglite/` | the demo: Postgres in a leader worker ([README](adapters/pglite/README.md)) |
| `adapters/supabase/` | the product, once v2 has a server ([README](adapters/supabase/README.md)) |
