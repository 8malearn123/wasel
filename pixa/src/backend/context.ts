import {
  useMutation,
  useQuery,
  type QueryKey,
  type UseMutationOptions,
  type UseMutationResult,
  type UseQueryOptions,
  type UseQueryResult,
} from '@tanstack/react-query';
import { createContext, useContext, useMemo, useRef, useSyncExternalStore } from 'react';
import { useI18n, type ErrorText } from '@/i18n';
import { DEVICE_CLOCK, type Clock } from './clock';
import { newIdempotencyKey, stableJson } from './idempotency';
import { PixaError } from './pixa-error';
import { withShopScope, type ApiName, type Port, type RpcParams, type ShopScope } from './port';
import type { Json } from './rpc-error';

export const PortContext = createContext<Port | null>(null);
export const ClockContext = createContext<Clock>(DEVICE_CLOCK);
/** Where the member is working (contracts 1.2): set by <ShopScopeProvider>, null outside a shop. */
export const ShopScopeContext = createContext<ShopScope | null>(null);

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

/**
 * The query key of an endpoint's answer, which invalidation matches on:
 * ['rpc', name, params], the params with the envelope's shop_id and
 * branch_id, so two shops or branches never share an answer.
 */
export function rpcKey(name: ApiName, params: RpcParams = {}): QueryKey {
  return ['rpc', name, params];
}

export type RpcQueryOptions<T> = Omit<UseQueryOptions<T, PixaError, T, QueryKey>, 'queryKey' | 'queryFn'>;

/**
 * A query endpoint's `data`, cached by TanStack Query under rpcKey(). A
 * member endpoint gets the active shop_id and branch_id (useShopScope). It
 * is refetched when a command that changes it commits, in this tab or
 * another (invalidation.ts).
 */
export function useRpcQuery<T = Json>(
  name: ApiName,
  params: RpcParams = {},
  options: RpcQueryOptions<T> = {},
): UseQueryResult<T, PixaError> {
  const port = usePort();
  const input = withShopScope(name, params, useShopScope());
  return useQuery<T, PixaError, T, QueryKey>({
    ...options,
    queryKey: rpcKey(name, input),
    queryFn: async () => (await port.rpc<T>(name, input)).data,
  });
}

export type RpcMutationOptions<T, P> = Omit<UseMutationOptions<T, PixaError, P>, 'mutationFn'>;

/**
 * A command, with one idempotency key per action of the user (contracts
 * 1.4): trying the same request again after an error reuses its key, so a
 * command that did commit before its answer was lost is not run twice. A
 * success, or a different request, starts a new action with a new key. A
 * member endpoint gets the active shop_id and branch_id (useShopScope).
 */
export function useRpcMutation<T = Json, P extends RpcParams = RpcParams>(
  name: ApiName,
  options: RpcMutationOptions<T, P> = {},
): UseMutationResult<T, PixaError, P> {
  const port = usePort();
  const scope = useShopScope();
  const action = useRef<{ request: string; key: string } | null>(null);
  return useMutation<T, PixaError, P>({
    ...options,
    mutationFn: async (params) => {
      const input = withShopScope(name, params, scope);
      const request = stableJson(input);
      if (action.current?.request !== request) action.current = { request, key: newIdempotencyKey() };
      const key = params.idempotency_key ?? action.current.key;
      const result = await port.rpc<T>(name, { ...input, idempotency_key: key });
      action.current = null;
      return result.data;
    },
  });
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
