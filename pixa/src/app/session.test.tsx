import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { local } from '@/lib/storage';
import { DEFAULT_FIXTURE, type FrameFixture } from './dev/frame-fixtures';
import { branchStorageKey, setFrameFixture, useActiveBranch, useFrameSession, useGlobalSearch } from './session';

const as = (fixture: Partial<FrameFixture>) => act(() => setFrameFixture({ ...DEFAULT_FIXTURE, ...fixture }));

afterEach(() => {
  act(() => setFrameFixture(DEFAULT_FIXTURE));
  localStorage.clear();
  sessionStorage.clear();
});

describe('the session boundary', () => {
  it('gives api.get_session’s output, the same object until it changes', () => {
    as({ as: 'cashier' });
    const { result, rerender } = renderHook(() => useFrameSession());
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
    expect(first.memberships[0]?.role).toBe('cashier');
    as({ as: 'technician' });
    expect(result.current.memberships[0]?.role).toBe('technician');
  });
});

describe('the active branch (ia.md rule 5)', () => {
  it('starts in the member’s first branch that takes commands', () => {
    as({ branches: 2 });
    const { result } = renderHook(() => useActiveBranch());
    expect(result.current.branch?.id).toBe('branch-olaya');
    expect(result.current.branches.map((branch) => branch.id)).toEqual(['branch-olaya', 'branch-naseem']);
  });

  it('keeps the choice per shop, under pixa2:, for the next visit', () => {
    as({ branches: 2 });
    const first = renderHook(() => useActiveBranch());
    act(() => first.result.current.choose('branch-naseem'));
    expect(first.result.current.branch?.id).toBe('branch-naseem');
    expect(localStorage.getItem('pixa2:branch:shop-demo')).toBe('branch-naseem');
    first.unmount();

    const next = renderHook(() => useActiveBranch());
    expect(next.result.current.branch?.id).toBe('branch-naseem');
  });

  it('moves every screen at once', () => {
    as({ branches: 2 });
    const one = renderHook(() => useActiveBranch());
    const other = renderHook(() => useActiveBranch());
    act(() => one.result.current.choose('branch-naseem'));
    expect(other.result.current.branch?.id).toBe('branch-naseem');
  });

  it('never picks a branch outside the member’s branch_ids', () => {
    as({ as: 'cashier', branches: 2 });
    local.set(branchStorageKey('shop-demo'), 'branch-naseem');
    const { result } = renderHook(() => useActiveBranch());
    expect(result.current.branch?.id).toBe('branch-olaya');
    expect(result.current.branches).toHaveLength(1);
    act(() => result.current.choose('branch-naseem'));
    expect(result.current.branch?.id).toBe('branch-olaya');
  });

  it('forgets a branch the shop no longer has', () => {
    as({ branches: 2 });
    local.set(branchStorageKey('shop-demo'), 'branch-naseem');
    const { result } = renderHook(() => useActiveBranch());
    expect(result.current.branch?.id).toBe('branch-naseem');
    as({ branches: 1 });
    expect(result.current.branch?.id).toBe('branch-olaya');
  });

  it('never works in a paused branch, over the quota (contracts 1.9)', () => {
    as({ branches: 3 });
    local.set(branchStorageKey('shop-demo'), 'branch-malaz');
    const { result } = renderHook(() => useActiveBranch());
    expect(result.current.branches.map((branch) => branch.operable)).toEqual([true, true, false]);
    expect(result.current.branch?.id).toBe('branch-olaya');
    act(() => result.current.choose('branch-malaz'));
    expect(result.current.branch?.id).toBe('branch-olaya');
  });
});

describe('search (api.search_global)', () => {
  function wrapper({ children }: { children: ReactNode }) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  }

  it('waits for two characters', () => {
    const { result } = renderHook(() => useGlobalSearch('i'), { wrapper });
    expect(result.current).toEqual({ status: 'idle', results: [] });
  });

  it('finds the member’s records', async () => {
    const { result } = renderHook(() => useGlobalSearch('iphone'), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('success'));
    // The device, and the repair of another iPhone.
    expect(result.current.results.map((found) => found.id)).toEqual(['unit-1', 'repair-1']);
  });
});
