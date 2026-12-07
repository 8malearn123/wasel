import { keepPreviousData } from '@tanstack/react-query';
import { createContext, use, useCallback, useMemo, useSyncExternalStore } from 'react';
import { useNow, useRpcQuery, useShopScope } from '@/backend';
import type { AddonListing, SessionBranch } from '@/domain/access';
import {
  GLOBAL_SEARCH_MIN_LENGTH,
  memberBranches,
  pickBranch,
  type GlobalSearchResult,
  type SessionOutput,
  type SystemRole,
} from '@/domain/session';
import { useT } from '@/i18n';
import { local } from '@/lib/storage';

/*
 * The frame's one input (plan 2.5): who is signed in and where they work, as
 * `api.get_session` returns it; the shop's add-ons (`api.list_addons`); the
 * branch they work in; the database's clock; and `api.search_global`.
 * Nothing else in the frame reads the session or the backend.
 *
 * The hooks read the backend port (`@/backend`, src/backend/README.md). Its
 * providers sit above the frame in ./session-root.tsx, a lazy module: the
 * demo's adapter starts the database worker, so it never loads with the
 * entry chunk. Until the session is in, the frame shows ./frame/boot-screen.tsx.
 *
 * - useFrameSession: `get_session`'s output, field for field.
 * - useActiveBranch: the branch the member chose, kept per shop; its id goes
 *   to <ShopScopeProvider> above the frame, only while it takes commands.
 * - useFrameAddons: `list_addons`.
 * - useFrameNow: `useNow()`, the database's clock (D25), not the device's.
 * - useGlobalSearch: `search_global` from two characters.
 * - useFrameSignOut: null in the demo, which has no sign-in.
 * - useDemoControls: the demo's tools (acting as another persona, starting
 *   over from a scenario, moving its clock, its welcome) and the switch
 *   under way; null where the session is not the demo's.
 */

// ---------------------------------------------------------------------------
// The session
// ---------------------------------------------------------------------------

/** `get_session`'s output, set by ./session-root.tsx once it is in. */
export const FrameSessionContext = createContext<SessionOutput | null>(null);

/** `api.get_session`'s output, field for field. The same object until the session changes. */
export function useFrameSession(): SessionOutput {
  const session = use(FrameSessionContext);
  if (session === null) throw new Error('PIXA: the frame reads its session under <SessionRoot> (src/app/session-root.tsx).');
  return session;
}

/** `api.list_addons`'s add-ons, with the owner's prices; undefined while they load. */
export function useFrameAddons(): readonly AddonListing[] | undefined {
  const scope = useShopScope();
  // Another branch is another key, but the same add-ons: keep them meanwhile.
  const { data } = useRpcQuery<{ addons: AddonListing[] }>('list_addons', {}, { enabled: scope !== null, placeholderData: keepPreviousData });
  return data?.addons;
}

/** Signs out, or null where there is no sign-in: the demo (contracts, «الديمو»). Sign-in is the server's (phase 5). */
export function useFrameSignOut(): (() => void) | null {
  return null;
}

// ---------------------------------------------------------------------------
// The demo
// ---------------------------------------------------------------------------

/** The demo's personas: one user for each built-in role (contracts, «الديمو»). */
export type DemoPersona = SystemRole;

/**
 * Where the demo starts over from (`api.demo_reset`): `standard`, a shop in
 * day 4 of its trial; `empty`, no shop, so the visitor creates theirs;
 * `busy`, the same shop 60 days on, paying, with three add-ons.
 */
export type DemoScenario = 'standard' | 'empty' | 'busy';

/**
 * The demo between two members, while the screens on view are still the last
 * one's: they wait, and send nothing (./session-root.tsx).
 * - `switch`: to another persona, here or in another tab;
 * - `start-over`: from a scenario (null when another tab started it).
 */
export type DemoTransition = { kind: 'switch'; persona: DemoPersona | null } | { kind: 'start-over'; scenario: DemoScenario | null };

/** A move of the demo's clock (`api.demo_set_clock`): forward by seconds, or back to now. */
export type ClockMove = { seconds: number } | 'now';

/** The demo's tools: its toolbar (./demo/demo-bar.tsx) and its welcome. */
export interface DemoControls {
  /** The persona every call runs as; null for one that is none of them (the fixtures' custom role). */
  persona: DemoPersona | null;
  /** The five, in the order the demo shows them. */
  personas: readonly DemoPersona[];
  /** Acts as another persona, in every tab of this browser, then opens where that persona starts. */
  actAs: (persona: DemoPersona) => void;
  /**
   * Starts the demo over from a scenario, as the owner, in every tab, then
   * opens where the owner starts. From scratch, `shop` names the shop it
   * creates (`create_shop`), on its 14-day trial. Cannot be undone.
   * Resolves true once done; false when it failed, which a toast has said.
   */
  startOver: (scenario: DemoScenario, shop?: { name: string }) => Promise<boolean>;
  /** Moves the demo's clock, for every tab: the trial's end, its grace period, read-only mode. False when it failed. */
  moveClock: (move: ClockMove) => Promise<boolean>;
  /** Opens the welcome again: what PIXA is, and the two ways in. */
  openWelcome: () => void;
  /** The switch under way, or null. */
  transition: DemoTransition | null;
}

export const DemoControlsContext = createContext<DemoControls | null>(null);

/** The demo's controls, or null where the session is not the demo's. */
export function useDemoControls(): DemoControls | null {
  return use(DemoControlsContext);
}

/** What the demo is doing between two members, in words: «نفتح الديمو ككاشير…», «نبدأ الديمو من جديد…». */
export function useTransitionText(transition: DemoTransition): string {
  const t = useT();
  if (transition.kind === 'start-over') return t('demo.startingOver');
  return transition.persona === null ? t('demo.switchingRole') : t(`demo.switching.${transition.persona}`);
}

// ---------------------------------------------------------------------------
// The clock
// ---------------------------------------------------------------------------

const MINUTE_MS = 60_000;

/**
 * Now, in milliseconds, to the minute: for <NowProvider>, so «اليوم» follows
 * the shop past midnight. The database's clock (`useNow()`, D25): it stands
 * still while the demo's clock is frozen, and is the device's until it is read.
 */
export function useFrameNow(): number {
  const now = useNow(MINUTE_MS);
  return Math.floor(now.getTime() / MINUTE_MS) * MINUTE_MS;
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
 * ./session-root.tsx hands its id to <ShopScopeProvider>, so the port sends
 * it in every call's envelope (contracts 1.2).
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

/** What the member may see of the shop, by IMEI, serial, name, SKU or barcode (contracts M0, M1), in the active branch's envelope. */
export function useGlobalSearch(query: string): GlobalSearch {
  const scope = useShopScope();
  const q = query.trim();
  const enabled = scope !== null && q.length >= GLOBAL_SEARCH_MIN_LENGTH;
  const result = useRpcQuery<{ results: GlobalSearchResult[] }>(
    'search_global',
    { q },
    { enabled, placeholderData: keepPreviousData, staleTime: 30_000 },
  );
  if (!enabled) return IDLE;
  if (result.isError) return { status: 'error', results: [], retry: () => void result.refetch() };
  const results = result.data?.results ?? [];
  if (result.isPending || result.isPlaceholderData) return { status: 'loading', results };
  return { status: 'success', results };
}
