import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, type ReactNode } from 'react';
import { clockFrom, DEVICE_CLOCK } from './clock';
import { ActorContext, ClockContext, PortContext, ShopScopeContext, useClockQuery, usePort } from './context';
import { staleAfter } from './invalidation';
import { actingAs, type ApiName, type Port } from './port';

/**
 * The port for everything below it (usePort, useRpcQuery, useRpcMutation).
 * Needs a QueryClientProvider above it. Every command that commits, here or
 * in another tab, marks the queries it changes stale (invalidation.ts).
 */
export function BackendProvider({ port, children }: { port: Port; children: ReactNode }) {
  const queryClient = useQueryClient();
  useEffect(
    () =>
      port.onChange((change) => {
        const stale = staleAfter(change);
        void queryClient.invalidateQueries({
          predicate: ({ queryKey }) =>
            queryKey[0] === 'rpc' && (stale === 'all' || stale.includes(queryKey[1] as ApiName)),
        });
      }),
    [port, queryClient],
  );
  return <PortContext.Provider value={port}>{children}</PortContext.Provider>;
}

/**
 * Who the screens below act as (`Adapter.actor`; «The actor» in context.ts):
 * the hooks below key every answer by it, and the port below sends a call
 * only while the adapter acts as it. Null: no actor (the server's adapter).
 * Needs <BackendProvider>.
 */
export function ActorProvider({ actor, children }: { actor: string | null; children: ReactNode }) {
  const port = usePort();
  const acting = useMemo(() => actingAs(port, actor), [port, actor]);
  return (
    <PortContext.Provider value={acting}>
      <ActorContext.Provider value={actor}>{children}</ActorContext.Provider>
    </PortContext.Provider>
  );
}

/**
 * The database's clock for everything below it (useClock, useNow), read once
 * from api.get_clock and again after demo_set_clock or demo_reset. Until it
 * answers, and if it cannot, the device's clock. Needs <BackendProvider>.
 */
export function ClockProvider({ children }: { children: ReactNode }) {
  const { data } = useClockQuery();
  const clock = useMemo(() => (data ? clockFrom(data) : DEVICE_CLOCK), [data]);
  return <ClockContext.Provider value={clock}>{children}</ClockContext.Provider>;
}

/**
 * Where the member is working, for everything below it (contracts 1.2): the
 * hooks add this shop_id and branch_id to every member endpoint, and key
 * their answers by them, so switching shop or branch never shows another's
 * data. The frame sets it from api.get_session and the branch the member
 * picked. A null shopId: outside a shop (sign-up, choosing a shop).
 */
export function ShopScopeProvider({
  shopId,
  branchId = null,
  children,
}: {
  shopId: string | null;
  branchId?: string | null;
  children: ReactNode;
}) {
  const scope = useMemo(() => (shopId === null ? null : { shopId, branchId }), [shopId, branchId]);
  return <ShopScopeContext.Provider value={scope}>{children}</ShopScopeContext.Provider>;
}
