import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useCallback, useMemo, useSyncExternalStore } from 'react';
import type { AddonListing, SessionBranch } from '@/domain/access';
import {
  GLOBAL_SEARCH_MIN_LENGTH,
  memberBranches,
  pickBranch,
  type GlobalSearchResult,
  type SessionOutput,
} from '@/domain/session';
import { local } from '@/lib/storage';
import {
  fixtureAddons,
  fixtureSearch,
  fixtureSession,
  readFixture,
  storeFixture,
  type FrameFixture,
} from './dev/frame-fixtures';

/*
 * The frame's one input (plan 2.5): who is signed in and where they work, as
 * `api.get_session` returns it; the shop's add-ons (`api.list_addons`); the
 * branch they work in; the trusted clock; and `api.search_global`. Nothing
 * else in the frame reads the session, the backend or the URL's fixture.
 *
 * For now these read the fixtures of ./dev/frame-fixtures.ts, switched by
 * the URL (`/v2/?as=cashier&branches=2&shop=read_only`). Wiring the backend
 * port (`@/backend`, src/backend/README.md) changes this module, and puts the
 * port's providers above the frame (frame/frame-root.tsx, FrameRoot). Every
 * hook keeps its signature, so nothing else in the frame changes:
 *
 * - useFrameSession: `useRpcQuery<SessionOutput>('get_session')`, its data,
 *   under <BackendProvider> and <ClockProvider>, set up in a lazy module:
 *   `demoAdapter()` never in the entry chunk. While it loads, the frame's
 *   Suspense fallback (frame/frame-root.tsx); a failure, `useErrorText`.
 * - useActiveBranch: as it is (the choice is the frame's, kept per shop),
 *   its branch handed to <ShopScopeProvider shopId branchId> around the
 *   frame, so every member call carries both (pickBranch gives only an
 *   operable one, as the port asks).
 * - useFrameAddons: `useRpcQuery('list_addons')`, undefined while it loads
 *   (offers show without a price till then).
 * - useFrameNow: `useNow()`, the database's clock (D25), not the device's.
 * - useGlobalSearch: `useRpcQuery('search_global', { q })` from two
 *   characters, keeping the last results while the next load.
 * - useFrameSignOut: the port's sign-out, or null where there is none (the
 *   demo has no sign-in: contracts, «الديمو»).
 */

// ---------------------------------------------------------------------------
// The fixture in use (goes away with the fixtures)
// ---------------------------------------------------------------------------

let fixture: FrameFixture = readFixture(window.location.search);
const fixtureListeners = new Set<() => void>();

function subscribeFixture(onChange: () => void) {
  fixtureListeners.add(onChange);
  return () => fixtureListeners.delete(onChange);
}

const readCurrentFixture = () => fixture;

/** Switches the fixture (tests and development only). Kept for the tab, like a URL's. */
export function setFrameFixture(next: FrameFixture): void {
  fixture = next;
  storeFixture(next);
  for (const listener of fixtureListeners) listener();
}

function useFixture(): FrameFixture {
  return useSyncExternalStore(subscribeFixture, readCurrentFixture);
}

// ---------------------------------------------------------------------------
// The session
// ---------------------------------------------------------------------------

/** `api.get_session`'s output, field for field. The same object until the session changes. */
export function useFrameSession(): SessionOutput {
  const current = useFixture();
  return useMemo(() => fixtureSession(current), [current]);
}

/** `api.list_addons`'s add-ons, with the owner's prices; undefined while they load. */
export function useFrameAddons(): readonly AddonListing[] | undefined {
  const current = useFixture();
  return useMemo(() => fixtureAddons(current), [current]);
}

/** Signs out, or null where there is no sign-in (the demo). */
export function useFrameSignOut(): (() => void) | null {
  return null;
}

// ---------------------------------------------------------------------------
// The clock
// ---------------------------------------------------------------------------

const MINUTE_MS = 60_000;

function subscribeMinute(onTick: () => void) {
  let timer: ReturnType<typeof setTimeout>;
  const schedule = () => {
    timer = setTimeout(() => {
      onTick();
      schedule();
    }, MINUTE_MS - (Date.now() % MINUTE_MS));
  };
  schedule();
  return () => clearTimeout(timer);
}

/** The minute it is now: the same number until the next minute starts. */
const readMinute = () => Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS;

/**
 * Now, in milliseconds, to the minute: for <NowProvider>, so «اليوم» follows
 * the shop past midnight. The device's clock until the port's arrives.
 */
export function useFrameNow(): number {
  return useSyncExternalStore(subscribeMinute, readMinute);
}

// ---------------------------------------------------------------------------
// The branch
// ---------------------------------------------------------------------------

export const branchStorageKey = (shopId: string) => `branch:${shopId}`;

const branchListeners = new Set<() => void>();

function subscribeBranch(onChange: () => void) {
  branchListeners.add(onChange);
  return () => branchListeners.delete(onChange);
}

export interface ActiveBranch {
  /** The branch every screen works in: null only when the shop has none the member may use. */
  branch: SessionBranch | null;
  /** The branches the member may switch to, in the shop's order. The switcher shows from two. */
  branches: readonly SessionBranch[];
  /** Works in another of `branches` from now on, in this browser. */
  choose: (branchId: string) => void;
}

/**
 * The branch the member works in (ia.md rule 5): the one chosen last in this
 * browser for this shop (localStorage, `pixa2:branch:<shop_id>`) if it is
 * still one of theirs and operable, else the first operable one (pickBranch).
 * The backend port sends its id in every call's envelope (contracts 1.2).
 */
export function useActiveBranch(): ActiveBranch {
  const session = useFrameSession();
  const shopId = session.active?.shop_id;
  const key = shopId === undefined ? null : branchStorageKey(shopId);
  const chosen = useSyncExternalStore(subscribeBranch, () => (key === null ? null : local.get(key)));
  const branches = useMemo(() => memberBranches(session), [session]);
  const choose = useCallback(
    (branchId: string) => {
      if (key === null || !branches.some((branch) => branch.id === branchId && branch.operable)) return;
      local.set(key, branchId);
      for (const listener of branchListeners) listener();
    },
    [key, branches],
  );
  const branch = useMemo(() => pickBranch(branches, chosen), [branches, chosen]);
  return useMemo(() => ({ branch, branches, choose }), [branch, branches, choose]);
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

/**
 * `api.search_global` for a query:
 * - `idle`: shorter than the two characters it needs (contracts M0);
 * - `loading`: asked, with the last results still shown;
 * - `error`: failed (offline), with `retry`.
 */
export type GlobalSearch =
  | { status: 'idle'; results: readonly GlobalSearchResult[] }
  | { status: 'loading'; results: readonly GlobalSearchResult[] }
  | { status: 'success'; results: readonly GlobalSearchResult[] }
  | { status: 'error'; results: readonly GlobalSearchResult[]; retry: () => void };

const IDLE: GlobalSearch = { status: 'idle', results: [] };

export function useGlobalSearch(query: string): GlobalSearch {
  const current = useFixture();
  const q = query.trim();
  const enabled = q.length >= GLOBAL_SEARCH_MIN_LENGTH;
  const result = useQuery({
    queryKey: ['search_global', current, q],
    queryFn: () => Promise.resolve({ results: fixtureSearch(current, q) }),
    enabled,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
  if (!enabled) return IDLE;
  if (result.isError) return { status: 'error', results: [], retry: () => void result.refetch() };
  const results = result.data?.results ?? [];
  if (result.isPending || result.isPlaceholderData) return { status: 'loading', results };
  return { status: 'success', results };
}
