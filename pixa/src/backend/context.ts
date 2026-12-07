import {
  useMutation,
  useQuery,
  type PlaceholderDataFunction,
  type QueryKey,
  type UseMutationOptions,
  type UseMutationResult,
  type UseQueryOptions,
  type UseQueryResult,
} from '@tanstack/react-query';
import { createContext, useContext, useMemo, useRef, useSyncExternalStore } from 'react';
import { useI18n, type ErrorText } from '@/i18n';
import { DEVICE_CLOCK, type Clock, type ClockData } from './clock';
import { newIdempotencyKey, stableJson } from './idempotency';
import { PixaError } from './pixa-error';
import { withShopScope, type ApiName, type Port, type RpcParams, type ShopScope } from './port';
import type { Json } from './rpc-error';

export const PortContext = createContext<Port | null>(null);
export const ClockContext = createContext<Clock>(DEVICE_CLOCK);
/** Where the member is working (contracts 1.2): set by <ShopScopeProvider>, null outside a shop. */
export const ShopScopeContext = createContext<ShopScope | null>(null);
/** Who the screens below act as («The actor» below): set by <ActorProvider>, null outside one. */
export const ActorContext = createContext<string | null>(null);

/** The port. Needs <BackendProvider> above it. */
export function usePort(): Port {
  const port = useContext(PortContext);
  if (!port) throw new Error('PIXA: usePort() needs <BackendProvider> above it.');
  return port;
}

/** Where the member is working, or null outside a shop. */
export function useShopScope(): ShopScope | null {
  return useContext(ShopScopeContext);
}

/*
 * The actor: who the screens below act as, as the adapter names them
 * (`Adapter.actor`, port.ts). In the demo, a persona and a run: switching
 * persona, or starting over, is another actor, whose answers are not the
 * last one's. <ActorProvider> sets it, and binds the port below to it:
 *
 * - every answer is kept under its actor (rpcKey), so a screen never reads
 *   another actor's, not even while its own loads;
 * - a call is sent only while the adapter acts as the screen's actor
 *   (`as`), so an answer is always the actor's its key names. A query asked
 *   once the adapter acts as another keeps its last answer instead, and is
 *   asked again only if the adapter acts as its actor again;
 * - the answers of an actor no screen acts as any more are left to the
 *   cache's garbage collection.
 *
 * Null: no actor, as with the server's adapter, whose user changes only by
 * signing in or out; signing out clears the whole cache (phase 5).
 */

/** Who the screens here act as («The actor»), or null. */
export function useActor(): string | null {
  return useContext(ActorContext);
}

/** Whether the port's adapter acts as `actor` now: always for no actor, or an adapter without them. */
function actsAs(port: Port, actor: string | null): boolean {
  const now = port.actor();
  return actor === null || now === null || now === actor;
}

/**
 * The query key of an endpoint's answer, which invalidation matches on:
 * ['rpc', name, params, actor], the params with the envelope's shop_id and
 * branch_id, so two shops, branches or actors never share an answer.
 * Without an actor, ['rpc', name, params]: the start of every actor's key,
 * which matches them all.
 */
export function rpcKey(name: ApiName, params: RpcParams = {}, actor?: string | null): QueryKey {
  return actor === undefined ? ['rpc', name, params] : ['rpc', name, params, actor];
}

export type RpcQueryOptions<T> = Omit<UseQueryOptions<T, PixaError, T, QueryKey>, 'queryKey' | 'queryFn'>;

type Placeholder<T> = RpcQueryOptions<T>['placeholderData'];

/** `placeholderData`, never from another actor's query («The actor»). */
function sameActor<T>(placeholder: Placeholder<T>, actor: string | null): Placeholder<T> {
  if (typeof placeholder !== 'function') return placeholder;
  const keep = placeholder as PlaceholderDataFunction<unknown, PixaError, unknown, QueryKey>;
  const fromSameActor: PlaceholderDataFunction<unknown, PixaError, unknown, QueryKey> = (previous, previousQuery) =>
    previousQuery?.queryKey[3] === actor ? keep(previous, previousQuery) : undefined;
  return fromSameActor as Placeholder<T>;
}

/**
 * A query endpoint's `data`, cached by TanStack Query under rpcKey(). A
 * member endpoint gets the active shop_id and branch_id (useShopScope). It
 * is asked only as the screen's actor (useActor), and refetched when a
 * command that changes it commits, in this tab or another (invalidation.ts).
 */
export function useRpcQuery<T = Json>(
  name: ApiName,
  params: RpcParams = {},
  options: RpcQueryOptions<T> = {},
): UseQueryResult<T, PixaError> {
  const port = usePort();
  const actor = useActor();
  const input = withShopScope(name, params, useShopScope());
  const { enabled } = options;
  return useQuery<T, PixaError, T, QueryKey>({
    // The demo's adapter needs no network, the server's does (Adapter.networkMode).
    networkMode: port.networkMode,
    ...options,
    queryKey: rpcKey(name, input, actor),
    // Not refetched, on a change or a focus, while the adapter acts as another: the answer stays the actor's last.
    enabled: (query) => (typeof enabled === 'function' ? enabled(query) : enabled) !== false && actsAs(port, actor),
    placeholderData: sameActor(options.placeholderData, actor),
    queryFn: ({ client, queryKey }) => {
      // Asked anyway (a retry, a refetch by hand): undone as if never asked, so it keeps its last answer.
      // The port refuses to send it (`as`).
      if (!actsAs(port, actor)) void client.cancelQueries({ queryKey, exact: true });
      return port.rpc<T>(name, input, { as: actor }).then((envelope) => envelope.data);
    },
  });
}

export type RpcMutationOptions<T, P> = Omit<UseMutationOptions<T, PixaError, P>, 'mutationFn'>;

/**
 * A command, with one idempotency key per action of the user (contracts
 * 1.4): trying the same request again after an error reuses its key, so a
 * command that did commit before its answer was lost is not run twice. A
 * success, or a different request, starts a new action with a new key. A
 * member endpoint gets the active shop_id and branch_id (useShopScope). It
 * runs as the screen's actor or not at all (useActor): a screen still up
 * once the adapter acts as another gets `internal_error`.
 */
export function useRpcMutation<T = Json, P extends RpcParams = RpcParams>(
  name: ApiName,
  options: RpcMutationOptions<T, P> = {},
): UseMutationResult<T, PixaError, P> {
  const port = usePort();
  const actor = useActor();
  const scope = useShopScope();
  const action = useRef<{ request: string; key: string } | null>(null);
  return useMutation<T, PixaError, P>({
    networkMode: port.networkMode,
    ...options,
    mutationFn: async (params) => {
      const input = withShopScope(name, params, scope);
      const request = stableJson(input);
      if (action.current?.request !== request) action.current = { request, key: newIdempotencyKey() };
      const key = params.idempotency_key ?? action.current.key;
      const result = await port.rpc<T>(name, { ...input, idempotency_key: key }, { as: actor });
      action.current = null;
      return result.data;
    },
  });
}

/** `api.get_clock`, as <ClockProvider> reads it: once, and again after demo_set_clock or demo_reset. */
export function useClockQuery(): UseQueryResult<ClockData, PixaError> {
  return useRpcQuery<ClockData>('get_clock', {}, { staleTime: Infinity, retry: false });
}

/** The database's clock (contracts 1.8). The device's until <ClockProvider> has read it. */
export function useClock(): Clock {
  return useContext(ClockContext);
}

function ticker(clock: Clock, everyMs: number) {
  let current = clock.now();
  return {
    read: () => current,
    subscribe: (notify: () => void) => {
      current = clock.now();
      if (clock.frozenAt !== null) return () => {};
      const timer = setInterval(() => {
        current = clock.now();
        notify();
      }, everyMs);
      return () => clearInterval(timer);
    },
  };
}

/**
 * The database's now, as a Date that moves every `everyMs` (a minute by
 * default) and stands still while the demo's clock is frozen. Pass it to
 * `format.relative(value, now)` and use it for «today» and countdowns,
 * never Date.now().
 */
export function useNow(everyMs = 60_000): Date {
  const clock = useClock();
  const tick = useMemo(() => ticker(clock, everyMs), [clock, everyMs]);
  const now = useSyncExternalStore(tick.subscribe, tick.read, tick.read);
  return useMemo(() => new Date(now), [now]);
}

/** An error's message and hint in the app's language, rewritten when the language changes. Null for no error. */
export function useErrorText(error: unknown): ErrorText | null {
  const { language } = useI18n();
  return useMemo(() => (error == null ? null : PixaError.from(error).describe(language)), [error, language]);
}
