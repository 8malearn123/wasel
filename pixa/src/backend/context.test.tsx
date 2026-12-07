import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { I18nProvider, setLanguage } from '@/i18n';
import { loadCatalog } from '@/i18n/catalogs';
import { useErrorText, useNow, useRpcMutation, useRpcQuery } from './context';
import { PixaError } from './pixa-error';
import { createPort, type Adapter, type Change, type RpcParams } from './port';
import { BackendProvider, ClockProvider, ShopScopeProvider } from './provider';
import { RpcError, type Json } from './rpc-error';

interface Call {
  name: string;
  params: Record<string, Json>;
}

/**
 * The real port over an adapter that records its calls and answers each with
 * `answer(call, n)`'s data, or rejects with the error it returns. The wrapper
 * reads `scope` at every render, so a test can switch branch and rerender.
 */
function backend(answer: (call: Call, n: number) => unknown = () => ({})) {
  const calls: Call[] = [];
  let otherTabs: ((change: Change) => void) | undefined;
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
  };
  const port = createPort(adapter, { sleep: () => Promise.resolve() });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const scope: { shopId: string | null; branchId: string | null } = { shopId: 'shop-1', branchId: 'branch-1' };
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <BackendProvider port={port}>
          <ShopScopeProvider shopId={scope.shopId} branchId={scope.branchId}>
            <ClockProvider>{children}</ClockProvider>
          </ShopScopeProvider>
        </BackendProvider>
      </QueryClientProvider>
    );
  }
  const count = (name: string) => calls.filter((c) => c.name === name).length;
  return { calls, count, queryClient, scope, Wrapper, fromOtherTab: (change: Change) => otherTabs?.(change) };
}

const offline = () => new RpcError('network_unavailable', 'PORT', {}, false);
const CLOCK = { offset_ms: 0, frozen_at: null };

afterEach(async () => {
  await setLanguage('ar');
  localStorage.clear();
});

describe('useRpcQuery', () => {
  it('sends a member endpoint the active shop and branch, and keys its answer by them', async () => {
    const b = backend((call) => (call.name === 'get_clock' ? CLOCK : { trade_name: 'النخبة' }));
    const { result, rerender } = renderHook(() => useRpcQuery('get_shop'), { wrapper: b.Wrapper });
    await waitFor(() => expect(result.current.data).toEqual({ trade_name: 'النخبة' }));
    const first = { shop_id: 'shop-1', branch_id: 'branch-1' };
    expect(b.calls.filter((c) => c.name === 'get_shop')).toEqual([{ name: 'get_shop', params: first }]);
    expect(b.queryClient.getQueryData(['rpc', 'get_shop', first])).toEqual({ trade_name: 'النخبة' });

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
