import { keepPreviousData, onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { I18nProvider, setLanguage } from '@/i18n';
import { loadCatalog } from '@/i18n/catalogs';
import { rpcKey, useErrorText, useNow, useRpcMutation, useRpcQuery } from './context';
import { PixaError } from './pixa-error';
import { createPort, type Adapter, type Change, type NetworkMode, type RpcParams } from './port';
import { ActorProvider, BackendProvider, ClockProvider, ShopScopeProvider } from './provider';
import { createQueryClient, retryQuery } from './query-client';
import { RpcError, type Json } from './rpc-error';

interface Call {
  name: string;
  params: Record<string, Json>;
}

/**
 * The real port over an adapter that records its calls and answers each with
 * `answer(call, n)`'s data, or rejects with the error it returns. The wrapper
 * reads `scope` at every render, so a test can switch branch and rerender.
 *
 * With an `actor`, the adapter acts as `actors.adapter`, and the screens as
 * `actors.screen` (<ActorProvider>, read at every render): a test switches
 * the demo's persona by setting the first, and the screen's by the second.
 */
function backend(
  answer: (call: Call, n: number) => unknown = () => ({}),
  options: { actor?: string; networkMode?: NetworkMode; client?: QueryClient } = {},
) {
  const calls: Call[] = [];
  let otherTabs: ((change: Change) => void) | undefined;
  const actors = { adapter: options.actor ?? '', screen: options.actor ?? null };
  const adapter: Adapter = {
    call(name, params) {
      const call = { name, params: params as Record<string, Json> };
      calls.push(call);
      const data = answer(call, calls.length);
      if (data instanceof Error) return Promise.reject(data);
      return Promise.resolve({ data: data as Json, meta: { server_time: '2026-12-07T09:00:00Z' } });
    },
    subscribe(listener) {
      otherTabs = listener;
      return () => undefined;
    },
    ...(options.actor === undefined ? {} : { actor: () => actors.adapter }),
    ...(options.networkMode === undefined ? {} : { networkMode: options.networkMode }),
  };
  const port = createPort(adapter, { sleep: () => Promise.resolve() });
  const queryClient = options.client ?? new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const scope: { shopId: string | null; branchId: string | null } = { shopId: 'shop-1', branchId: 'branch-1' };
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <BackendProvider port={port}>
          <ActorProvider actor={actors.screen}>
            <ShopScopeProvider shopId={scope.shopId} branchId={scope.branchId}>
              <ClockProvider>{children}</ClockProvider>
            </ShopScopeProvider>
          </ActorProvider>
        </BackendProvider>
      </QueryClientProvider>
    );
  }
  const count = (name: string) => calls.filter((c) => c.name === name).length;
  return { calls, count, queryClient, scope, actors, Wrapper, fromOtherTab: (change: Change) => otherTabs?.(change) };
}

const offline = () => new RpcError('network_unavailable', 'PORT', {}, false);
const CLOCK = { offset_ms: 0, frozen_at: null };

afterEach(async () => {
  await setLanguage('ar');
  localStorage.clear();
});

describe('the app’s query client (createQueryClient)', () => {
  const refused = (key: string, retryable = false) => new PixaError(new RpcError(key, 'P0001', {}, retryable));

  it('never asks again what the database refused, unless it may be sent again', () => {
    for (const key of ['permission_denied', 'validation_failed', 'not_found', 'feature_not_entitled', 'demo_unavailable']) {
      expect(retryQuery(0, refused(key))).toBe(false);
    }
    // Asked as an actor the demo no longer acts as: the port refuses it.
    expect(retryQuery(0, new PixaError(new RpcError('internal_error', 'PORT', { reason: 'acting_as_another' }, false)))).toBe(false);
    expect(retryQuery(0, refused('retry_conflict', true))).toBe(true);
  });

  it('asks again after a transport failure, twice at most', () => {
    const lost = new PixaError(offline());
    expect([0, 1, 2].map((failures) => retryQuery(failures, lost))).toEqual([true, true, false]);
    expect([0, 1, 2].map((failures) => retryQuery(failures, new TypeError('Failed to fetch')))).toEqual([true, true, false]);
  });

  it('shows a refusal at once, asked once', async () => {
    const { Wrapper, count } = backend(() => new RpcError('permission_denied', '42501', {}, false), { client: createQueryClient() });
    const { result } = renderHook(() => useRpcQuery('get_shop'), { wrapper: Wrapper });
    // TanStack Query's default asked 3 more times, 1, 2 and 4 s apart: the error showed after 7 s.
    await waitFor(() => expect(result.current.error?.key).toBe('permission_denied'), { timeout: 500 });
    expect(count('get_shop')).toBe(1);
  });

  it('asks a lost query again, then shows why', async () => {
    const client = createQueryClient();
    client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retryDelay: 0 } });
    const { Wrapper, count } = backend(offline, { client });
    const { result } = renderHook(() => useRpcQuery('get_shop'), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.error?.key).toBe('network_unavailable'));
    expect(count('get_shop')).toBe(3);
  });
});

describe('useRpcQuery', () => {
  it('sends a member endpoint the active shop and branch, and keys its answer by them', async () => {
    const b = backend((call) => (call.name === 'get_clock' ? CLOCK : { trade_name: 'النخبة' }));
    const { result, rerender } = renderHook(() => useRpcQuery('get_shop'), { wrapper: b.Wrapper });
    await waitFor(() => expect(result.current.data).toEqual({ trade_name: 'النخبة' }));
    const first = { shop_id: 'shop-1', branch_id: 'branch-1' };
    expect(b.calls.filter((c) => c.name === 'get_shop')).toEqual([{ name: 'get_shop', params: first }]);
    // No actor here (the server's adapter): null in its place.
    expect(b.queryClient.getQueryData(['rpc', 'get_shop', first, null])).toEqual({ trade_name: 'النخبة' });

    // Another branch is another answer, never the first one's.
    b.scope.branchId = 'branch-2';
    rerender();
    await waitFor(() => expect(b.count('get_shop')).toBe(2));
    expect(b.calls.findLast((c) => c.name === 'get_shop')?.params).toEqual({ shop_id: 'shop-1', branch_id: 'branch-2' });
  });

  it('sends the caller’s own endpoints only what the screen passed', async () => {
    const b = backend((call) => (call.name === 'get_clock' ? CLOCK : { user: { id: 'u' } }));
    const { result } = renderHook(() => useRpcQuery('get_session'), { wrapper: b.Wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(b.calls).toContainEqual({ name: 'get_session', params: {} });
    expect(b.calls).toContainEqual({ name: 'get_clock', params: {} });
  });

  it('fails with a PixaError', async () => {
    const b = backend((call) => (call.name === 'get_clock' ? CLOCK : new RpcError('not_found', 'P0001', { entity: 'shop' }, false)));
    const { result } = renderHook(() => useRpcQuery('get_shop'), { wrapper: b.Wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toBeInstanceOf(PixaError);
    expect(result.current.error).toMatchObject({ key: 'not_found', message: 'لم نجد المحل.' });
  });
});

describe('useRpcMutation', () => {
  it('keeps one idempotency key per action of the user (contracts 1.4)', async () => {
    // The 1st and 4th tries fail: their commands may have committed before the answer was lost.
    const b = backend((call) => {
      if (call.name === 'get_clock') return CLOCK;
      const n = b.count('update_shop_profile');
      return n === 1 || n === 4 ? offline() : { version: n };
    });
    const { result } = renderHook(() => useRpcMutation('update_shop_profile'), { wrapper: b.Wrapper });
    const save = (params: RpcParams) => act(() => result.current.mutateAsync(params).then(() => undefined, () => undefined));

    await save({ version: 1, trade_name: 'أ' }); // fails
    await save({ trade_name: 'أ', version: 1 }); // the same request, sent again: the same key
    await save({ version: 1, trade_name: 'أ' }); // after a success: a new action
    await save({ version: 2, trade_name: 'ب' }); // fails
    await save({ version: 2, trade_name: 'ج' }); // a different request: a new key
    const keys = b.calls.filter((c) => c.name === 'update_shop_profile').map((c) => c.params.idempotency_key);
    expect(keys).toHaveLength(5);
    expect(keys[1]).toBe(keys[0]);
    expect(new Set(keys).size).toBe(4);
    expect(b.calls.find((c) => c.name === 'update_shop_profile')?.params).toMatchObject({
      shop_id: 'shop-1',
      branch_id: 'branch-1',
      version: 1,
      trade_name: 'أ',
    });
  });

  it('sends the key the screen passed', async () => {
    const b = backend((call) => (call.name === 'get_clock' ? CLOCK : {}));
    const { result } = renderHook(() => useRpcMutation('create_role'), { wrapper: b.Wrapper });
    await act(() => result.current.mutateAsync({ name: 'x', idempotency_key: 'from-the-screen' }));
    expect(b.calls.find((c) => c.name === 'create_role')?.params.idempotency_key).toBe('from-the-screen');
  });
});

describe('BackendProvider', () => {
  it('refetches what a command changes, and everything after a change from another tab', async () => {
    const b = backend((call) => (call.name === 'get_clock' ? CLOCK : {}));
    const { result } = renderHook(
      () => ({ shop: useRpcQuery('get_shop'), roles: useRpcQuery('list_roles'), save: useRpcMutation('update_shop_profile') }),
      { wrapper: b.Wrapper },
    );
    await waitFor(() => expect(result.current.shop.isSuccess && result.current.roles.isSuccess).toBe(true));

    await act(() => result.current.save.mutateAsync({ version: 1 }));
    await waitFor(() => expect(b.count('get_shop')).toBe(2));
    expect(b.count('list_roles')).toBe(1);

    act(() => b.fromOtherTab({ name: '*', local: true }));
    await waitFor(() => expect([b.count('get_shop'), b.count('list_roles')]).toEqual([3, 2]));
  });
});

describe('the actor', () => {
  const FIRST = { shop_id: 'shop-1', branch_id: 'branch-1' };
  /** A backend acting as the owner, whose get_shop answers who asked, and from which branch. */
  function asOwner(answer?: (call: Call) => unknown) {
    const b = backend(
      (call) => (call.name === 'get_clock' ? CLOCK : (answer?.(call) ?? { as: b.actors.adapter, branch: call.params.branch_id })),
      { actor: 'owner:0' },
    );
    return b;
  }

  it('keys each answer by the screen’s actor, and asks only as them', async () => {
    const b = asOwner();
    const { result, rerender } = renderHook(() => useRpcQuery('get_shop'), { wrapper: b.Wrapper });
    await waitFor(() => expect(result.current.data).toEqual({ as: 'owner:0', branch: 'branch-1' }));
    expect(b.queryClient.getQueryData(rpcKey('get_shop', FIRST, 'owner:0'))).toEqual({ as: 'owner:0', branch: 'branch-1' });

    // The demo acts as the cashier: everything is stale, and the owner's screen, still up, asks nothing as them.
    b.actors.adapter = 'cashier:0';
    act(() => b.fromOtherTab({ name: '*', local: false }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
    expect(b.count('get_shop')).toBe(1);
    expect(result.current.data).toEqual({ as: 'owner:0', branch: 'branch-1' });

    // The screen acts as the cashier: their own answer, and nothing of the owner's while it loads.
    b.actors.screen = 'cashier:0';
    rerender();
    expect(result.current.data).toBeUndefined();
    await waitFor(() => expect(result.current.data).toEqual({ as: 'cashier:0', branch: 'branch-1' }));
    expect(b.queryClient.getQueryData(rpcKey('get_shop', FIRST, 'owner:0'))).toEqual({ as: 'owner:0', branch: 'branch-1' });
    // Every actor's, for invalidation.
    expect(b.queryClient.getQueriesData({ queryKey: rpcKey('get_shop', FIRST) })).toHaveLength(2);
  });

  it('keeps the last answer meanwhile only from the same actor', async () => {
    const b = asOwner();
    const { result, rerender } = renderHook(() => useRpcQuery('get_shop', {}, { placeholderData: keepPreviousData }), {
      wrapper: b.Wrapper,
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    // Another branch, the same owner: their last answer stays while the new one loads.
    b.scope.branchId = 'branch-2';
    rerender();
    expect(result.current).toMatchObject({ isPlaceholderData: true, data: { as: 'owner:0', branch: 'branch-1' } });
    await waitFor(() => expect(result.current.data).toEqual({ as: 'owner:0', branch: 'branch-2' }));
    // Another actor: nothing meanwhile.
    b.actors.adapter = 'cashier:0';
    b.actors.screen = 'cashier:0';
    rerender();
    expect(result.current.data).toBeUndefined();
    await waitFor(() => expect(result.current.data).toEqual({ as: 'cashier:0', branch: 'branch-2' }));
  });

  it('is not sent by hand as another, and keeps its last answer', async () => {
    const b = asOwner();
    const { result } = renderHook(() => useRpcQuery('get_shop'), { wrapper: b.Wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    b.actors.adapter = 'cashier:0';
    await act(() => result.current.refetch());
    expect(b.count('get_shop')).toBe(1);
    expect(result.current).toMatchObject({ data: { as: 'owner:0', branch: 'branch-1' }, isError: false, fetchStatus: 'idle' });
  });

  it('is not tried again as another: no error, no answer, until the demo acts as its actor again', async () => {
    const b = asOwner(() => {
      if (b.count('get_shop') > 1) return undefined;
      // The first try fails, and the demo switches persona before the retry.
      b.actors.adapter = 'cashier:0';
      return offline();
    });
    const { result } = renderHook(() => useRpcQuery('get_shop', {}, { retry: 1, retryDelay: 1 }), { wrapper: b.Wrapper });
    // Undone at the retry, as if never asked.
    await waitFor(() => expect(result.current.fetchStatus).toBe('idle'));
    expect(result.current).toMatchObject({ status: 'pending', isError: false, data: undefined });
    expect(b.count('get_shop')).toBe(1);

    b.actors.adapter = 'owner:0';
    act(() => b.fromOtherTab({ name: '*', local: false }));
    await waitFor(() => expect(result.current.data).toEqual({ as: 'owner:0', branch: 'branch-1' }));
  });

  it('sends a command only as the screen’s actor', async () => {
    const b = asOwner(() => ({}));
    const { result } = renderHook(() => useRpcMutation('update_shop_profile'), { wrapper: b.Wrapper });
    await act(() => result.current.mutateAsync({ version: 1 }));
    b.actors.adapter = 'cashier:0';
    let error: unknown = null;
    await act(async () => {
      error = await result.current.mutateAsync({ version: 2 }).then(
        () => null,
        (e: unknown) => e,
      );
    });
    expect(error).toMatchObject({ key: 'internal_error', details: { reason: 'acting_as_another' } });
    expect(b.count('update_shop_profile')).toBe(1);
  });
});

describe('useNow', () => {
  it('is the device’s clock until get_clock answers, then the database’s', async () => {
    const b = backend((call) => (call.name === 'get_clock' ? { offset_ms: 86_400_000, frozen_at: null } : {}));
    const seen: number[] = [];
    renderHook(
      () => {
        const now = useNow();
        seen.push(now.getTime());
        return now;
      },
      { wrapper: b.Wrapper },
    );
    expect(Math.abs((seen[0] ?? 0) - Date.now())).toBeLessThan(5_000);
    await waitFor(() => expect((seen.at(-1) ?? 0) - Date.now()).toBeGreaterThan(86_400_000 - 5_000));
  });

  it('stands still while the demo’s clock is frozen', async () => {
    const frozen = '2027-02-01T06:00:00.000Z';
    const b = backend((call) => (call.name === 'get_clock' ? { offset_ms: 0, frozen_at: frozen } : {}));
    const { result } = renderHook(() => useNow(), { wrapper: b.Wrapper });
    await waitFor(() => expect(result.current.toISOString()).toBe(frozen));
  });
});

describe('useErrorText', () => {
  it('writes the error again when the language changes', async () => {
    await loadCatalog('en');
    const error = new PixaError(new RpcError('version_conflict', 'P0001', {}, false));
    const { result } = renderHook(() => useErrorText(error), { wrapper: I18nProvider });
    expect(result.current?.message).toBe('عدّل شخص آخر هذا السجل قبلك.');
    await act(() => setLanguage('en'));
    expect(result.current).toEqual({
      message: 'Someone else changed this record before you.',
      hint: 'Refresh the page and make your change again.',
    });
    expect(renderHook(() => useErrorText(null), { wrapper: I18nProvider }).result.current).toBeNull();
  });
});

describe('the network (Adapter.networkMode)', () => {
  afterEach(() => onlineManager.setOnline(true));

  it('waits for the network to send, for an adapter that needs it (the server’s, by default)', async () => {
    const b = backend((call) => (call.name === 'get_clock' ? CLOCK : { trade_name: 'النخبة' }));
    onlineManager.setOnline(false);
    const { result } = renderHook(() => useRpcQuery('get_shop'), { wrapper: b.Wrapper });
    await waitFor(() => expect(result.current.fetchStatus).toBe('paused'));
    expect(b.count('get_shop')).toBe(0);

    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(result.current.data).toEqual({ trade_name: 'النخبة' }));
  });

  it('sends regardless, queries and commands, for the demo’s, which runs in this browser', async () => {
    const b = backend((call) => (call.name === 'get_clock' ? CLOCK : { trade_name: 'النخبة' }), { networkMode: 'always' });
    onlineManager.setOnline(false);
    const { result } = renderHook(() => ({ shop: useRpcQuery('get_shop'), save: useRpcMutation('update_shop_profile') }), {
      wrapper: b.Wrapper,
    });
    await waitFor(() => expect(result.current.shop.data).toEqual({ trade_name: 'النخبة' }));
    await act(() => result.current.save.mutateAsync({ version: 1, trade_name: 'النخبة' }));
    expect(b.count('update_shop_profile')).toBe(1);
  });
});
