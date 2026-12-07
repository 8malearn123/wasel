import { act, renderHook, waitFor } from '@testing-library/react';
import { useLayoutEffect, type ReactNode } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionOutput } from '@/domain/session';
import { local } from '@/lib/storage';
import { startOn, type Answer, type TestAdapter } from '@/test/session';
import { DEFAULT_FIXTURE, fixtureSession } from './dev/frame-fixtures';
import { AppProviders } from './providers';
import {
  branchStorageKey,
  useActiveBranch,
  useDemoControls,
  useFrameAddons,
  useFrameNow,
  useFrameSession,
  useGlobalSearch,
} from './session';
import { SessionRoot, WELCOMED_KEY } from './session-root';

// jsdom has no Worker for the demo's database: the session runs on the fixtures.
vi.mock('./session-adapter', () => import('@/test/session'));

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

/**
 * Renders `hook` where the frame does, under the session (./session-root.tsx)
 * at /today, and waits until the session is in and the hook has run.
 */
async function inSession<T>(hook: () => T, adapter: TestAdapter = startOn()) {
  let pathname = '';
  function Where() {
    pathname = useLocation().pathname;
    return null;
  }
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <AppProviders>
        <MemoryRouter initialEntries={['/today']}>
          <SessionRoot>{children}</SessionRoot>
          <Where />
        </MemoryRouter>
      </AppProviders>
    );
  }
  const view = renderHook(hook, { wrapper: Wrapper });
  await waitFor(() => expect(view.result.current).not.toBeNull());
  return { ...view, adapter, pathname: () => pathname };
}

/** The calls to one endpoint so far, by their params. */
const paramsOf = (adapter: TestAdapter, name: string) => adapter.calls.filter((call) => call.name === name).map((call) => call.params);

describe('the session (api.get_session)', () => {
  it('is the database’s answer, field for field, the same object until it changes', async () => {
    const { result, rerender, adapter } = await inSession(() => useFrameSession(), startOn({ as: 'cashier' }));
    const first = result.current;
    expect(first).toEqual(fixtureSession({ ...DEFAULT_FIXTURE, as: 'cashier' }));
    rerender();
    expect(result.current).toBe(first);
    // The member's only shop: the database picks it, so nothing is asked for.
    expect(paramsOf(adapter, 'get_session')).toEqual([{}]);
  });

  it('asks for the first shop by its id, for a member of several with none active', async () => {
    const one = fixtureSession(DEFAULT_FIXTURE);
    const shops = [
      { ...one.memberships[0]!, shop_id: 'shop-a', shop_name: 'الأول' },
      { ...one.memberships[0]!, shop_id: 'shop-b', shop_name: 'الثاني' },
    ];
    const getSession: Answer = ({ shop_id }) => ({
      ...one,
      memberships: shops,
      active: typeof shop_id === 'string' ? { ...one.active!, shop_id } : null,
    });
    const { result, adapter } = await inSession(() => useFrameSession(), startOn({}, { get_session: getSession }));
    expect(result.current.active?.shop_id).toBe('shop-a');
    expect(paramsOf(adapter, 'get_session')).toEqual([{}, { shop_id: 'shop-a' }]);
  });

  it('takes a null `active`, as the database sends it, for no shop', async () => {
    const none: SessionOutput = { ...fixtureSession(DEFAULT_FIXTURE), memberships: [], active: null };
    const { result, adapter } = await inSession(
      () => ({ session: useFrameSession(), addons: useFrameAddons() }),
      startOn({}, { get_session: () => none }),
    );
    expect(result.current.session.active).toBeNull();
    // Outside a shop: no member endpoint is called.
    expect(result.current.addons).toBeUndefined();
    expect(paramsOf(adapter, 'list_addons')).toEqual([]);
  });
});

describe('where every call runs (contracts 1.2)', () => {
  it('sends the shop and the member’s branch with each member endpoint, nothing with the caller’s own', async () => {
    const { result, adapter } = await inSession(() => useFrameAddons(), startOn({ branches: 2 }));
    await waitFor(() => expect(result.current).toBeDefined());
    expect(paramsOf(adapter, 'list_addons')).toEqual([{ shop_id: 'shop-demo', branch_id: 'branch-olaya' }]);
    expect(paramsOf(adapter, 'get_session')).toEqual([{}]);
    expect(paramsOf(adapter, 'get_clock')).toEqual([{}]);
  });

  it('moves to the branch chosen', async () => {
    const { result, adapter } = await inSession(() => ({ addons: useFrameAddons(), branch: useActiveBranch() }), startOn({ branches: 2 }));
    await waitFor(() => expect(result.current.addons).toBeDefined());
    act(() => result.current.branch.choose('branch-naseem'));
    await waitFor(() => expect(paramsOf(adapter, 'list_addons')).toHaveLength(2));
    expect(paramsOf(adapter, 'list_addons')[1]).toEqual({ shop_id: 'shop-demo', branch_id: 'branch-naseem' });
  });

  it('sends no branch while none of the member’s takes commands', async () => {
    const paused = fixtureSession(DEFAULT_FIXTURE);
    const session: SessionOutput = {
      ...paused,
      active: { ...paused.active!, branches: paused.active!.branches.map((branch) => ({ ...branch, operable: false })) },
    };
    const { result, adapter } = await inSession(() => useFrameAddons(), startOn({}, { get_session: () => session }));
    await waitFor(() => expect(result.current).toBeDefined());
    expect(paramsOf(adapter, 'list_addons')).toEqual([{ shop_id: 'shop-demo' }]);
  });
});

describe('the active branch (ia.md rule 5)', () => {
  it('starts in the member’s first branch that takes commands', async () => {
    const { result } = await inSession(() => useActiveBranch(), startOn({ branches: 2 }));
    expect(result.current.branch?.id).toBe('branch-olaya');
    expect(result.current.branches.map((branch) => branch.id)).toEqual(['branch-olaya', 'branch-naseem']);
  });

  it('keeps the choice per shop, under pixa2:, for the next visit', async () => {
    const first = await inSession(() => useActiveBranch(), startOn({ branches: 2 }));
    act(() => first.result.current.choose('branch-naseem'));
    expect(first.result.current.branch?.id).toBe('branch-naseem');
    expect(localStorage.getItem('pixa2:branch:shop-demo')).toBe('branch-naseem');
    first.unmount();

    const next = await inSession(() => useActiveBranch(), startOn({ branches: 2 }));
    expect(next.result.current.branch?.id).toBe('branch-naseem');
  });

  it('moves every screen at once', async () => {
    const { result } = await inSession(() => ({ one: useActiveBranch(), other: useActiveBranch() }), startOn({ branches: 2 }));
    act(() => result.current.one.choose('branch-naseem'));
    expect(result.current.other.branch?.id).toBe('branch-naseem');
  });

  it('never picks a branch outside the member’s branch_ids', async () => {
    local.set(branchStorageKey('shop-demo'), 'branch-naseem');
    const { result } = await inSession(() => useActiveBranch(), startOn({ as: 'cashier', branches: 2 }));
    expect(result.current.branch?.id).toBe('branch-olaya');
    expect(result.current.branches).toHaveLength(1);
    act(() => result.current.choose('branch-naseem'));
    expect(result.current.branch?.id).toBe('branch-olaya');
  });

  it('forgets a branch the shop no longer has', async () => {
    local.set(branchStorageKey('shop-demo'), 'branch-naseem');
    const { result, adapter } = await inSession(() => useActiveBranch(), startOn({ branches: 2 }));
    expect(result.current.branch?.id).toBe('branch-naseem');
    // Another tab took the second branch away: every answer is stale.
    act(() => adapter.setFixture({ ...DEFAULT_FIXTURE, branches: 1 }));
    await waitFor(() => expect(result.current.branch?.id).toBe('branch-olaya'));
  });

  it('never works in a paused branch, over the quota (contracts 1.9)', async () => {
    local.set(branchStorageKey('shop-demo'), 'branch-malaz');
    const { result } = await inSession(() => useActiveBranch(), startOn({ branches: 3 }));
    expect(result.current.branches.map((branch) => branch.operable)).toEqual([true, true, false]);
    expect(result.current.branch?.id).toBe('branch-olaya');
    act(() => result.current.choose('branch-malaz'));
    expect(result.current.branch?.id).toBe('branch-olaya');
  });
});

describe('the add-ons (api.list_addons)', () => {
  it('are the shop’s, with the owner’s prices, and none for the team', async () => {
    const owner = await inSession(() => useFrameAddons(), startOn({ as: 'owner' }));
    await waitFor(() => expect(owner.result.current).toBeDefined());
    expect(owner.result.current?.find((addon) => addon.key === 'repairs')?.price_monthly).toBeGreaterThan(0);
    owner.unmount();

    const cashier = await inSession(() => useFrameAddons(), startOn({ as: 'cashier' }));
    await waitFor(() => expect(cashier.result.current).toBeDefined());
    expect(cashier.result.current?.every((addon) => addon.price_monthly === null)).toBe(true);
  });

  it('are never another persona’s, as the owner, then the cashier, then the owner again', async () => {
    const adapter = startOn();
    // Every answer arrives a while after it is asked, as whom the demo acted as then; the add-ons after the
    // session, so a frame can open before its add-ons are in.
    const answer = adapter.call.bind(adapter);
    adapter.call = async (name, params) => {
      const answered = answer(name, params);
      await new Promise((resolve) => setTimeout(resolve, name === 'list_addons' ? 80 : 40));
      return answered;
    };
    // What the frame shows, at each commit: whose session, and the price of «الصيانة» in it.
    const shown: string[] = [];
    const { result } = await inSession(() => {
      const session = useFrameSession();
      const addons = useFrameAddons();
      const price = addons?.find((addon) => addon.key === 'repairs')?.price_monthly;
      const seen = `${session.user.name}: ${price === undefined ? 'loading' : (price ?? 'no price')}`;
      useLayoutEffect(() => {
        if (shown.at(-1) !== seen) shown.push(seen);
      });
      return { demo: useDemoControls(), name: session.user.name, price };
    }, adapter);
    await waitFor(() => expect(typeof result.current.price).toBe('number'));
    const ownersPrice = result.current.price;

    act(() => result.current.demo?.actAs('cashier'));
    await waitFor(() => expect([result.current.name, result.current.price]).toEqual(['فهد', null]));
    act(() => result.current.demo?.actAs('owner'));
    await waitFor(() => expect([result.current.name, result.current.price]).toEqual(['عبدالله', ownersPrice]));
    // The cashier never sees the owner's price, and the owner never sees the cashier's answer as theirs.
    // (Before each answer was kept under its actor: «فهد: 4900», then «عبدالله: no price».)
    expect(shown.filter((seen) => seen.startsWith('فهد') && !/loading|no price/.test(seen))).toEqual([]);
    expect(shown.filter((seen) => seen.startsWith('عبدالله') && seen.endsWith('no price'))).toEqual([]);
  });
});

describe('the clock (D25)', () => {
  it('is the database’s, to the minute, not the device’s', async () => {
    const frozen: Answer = () => ({ offset_ms: 0, frozen_at: '2026-12-07T09:41:30Z' });
    const { result } = await inSession(() => useFrameNow(), startOn({}, { get_clock: frozen }));
    await waitFor(() => expect(result.current).toBe(Date.parse('2026-12-07T09:41:00Z')));
  });
});

describe('search (api.search_global)', () => {
  it('waits for two characters', async () => {
    const { result, adapter } = await inSession(() => useGlobalSearch('i'));
    expect(result.current).toEqual({ status: 'idle', results: [] });
    expect(paramsOf(adapter, 'search_global')).toEqual([]);
  });

  it('finds the member’s records, in the branch’s envelope', async () => {
    const { result, adapter } = await inSession(() => useGlobalSearch(' iphone '));
    await waitFor(() => expect(result.current.status).toBe('success'));
    // The device, and the repair of another iPhone.
    expect(result.current.results.map((found) => found.id)).toEqual(['unit-1', 'repair-1']);
    expect(paramsOf(adapter, 'search_global')).toEqual([{ shop_id: 'shop-demo', branch_id: 'branch-olaya', q: 'iphone' }]);
  });
});

describe('the demo’s controls', () => {
  function useDemo() {
    return { demo: useDemoControls(), session: useFrameSession() };
  }

  it('act as another persona, then open where they start, once their session is in', async () => {
    const { result, pathname } = await inSession(useDemo);
    expect(result.current.demo?.persona).toBe('owner');
    expect(result.current.demo?.personas).toEqual(['owner', 'manager', 'cashier', 'technician', 'accountant']);

    act(() => result.current.demo?.actAs('cashier'));
    await waitFor(() => expect(result.current.session.user.name).toBe('فهد'));
    expect(result.current.demo?.persona).toBe('cashier');
    await waitFor(() => expect(pathname()).toBe('/'));
  });

  it('start the demo over as the owner, then open where the owner starts', async () => {
    const { result, pathname } = await inSession(useDemo, startOn({ as: 'technician', branches: 2 }));
    await act(async () => {
      await result.current.demo?.startOver('standard');
    });
    await waitFor(() => expect(result.current.session.user.name).toBe('عبدالله'));
    expect(result.current.session.active?.branches).toHaveLength(1);
    await waitFor(() => expect(pathname()).toBe('/'));
  });

  it('start over as the owner too, though the persona stays the same', async () => {
    const { result, pathname } = await inSession(useDemo, startOn({ branches: 2 }));
    await act(async () => {
      await result.current.demo?.startOver('standard');
    });
    await waitFor(() => expect(pathname()).toBe('/'));
    expect(result.current.session.active?.branches).toHaveLength(1);
  });

  /** The fixtures as the demo's adapter: its tools pass the port, the welcome already answered. */
  function asTheDemo(adapter: TestAdapter): TestAdapter {
    local.set(WELCOMED_KEY, '1');
    return Object.assign(adapter, { demo: true });
  }

  it('hold the frame while the demo starts over, saying so, until the new one is in', async () => {
    let open = () => {};
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const adapter = asTheDemo(
      startOn({ as: 'cashier' }, {
        demo_reset: () => {
          adapter.setFixture(DEFAULT_FIXTURE, true);
          return { scenario: 'busy' };
        },
      }),
    );
    const answer = adapter.call.bind(adapter);
    adapter.call = async (name, params) => {
      if (name === 'demo_reset') await gate;
      return answer(name, params);
    };
    const { result, pathname } = await inSession(useDemo, adapter);

    let done: Promise<boolean | undefined> = Promise.resolve(undefined);
    act(() => {
      done = result.current.demo?.startOver('busy') ?? done;
    });
    await waitFor(() => expect(result.current.demo?.transition).toEqual({ kind: 'start-over', scenario: 'busy' }));
    expect(result.current.session.user.name).toBe('فهد');

    open();
    await act(async () => {
      expect(await done).toBe(true);
    });
    expect(paramsOf(adapter, 'demo_reset')).toEqual([expect.objectContaining({ scenario: 'busy' })]);
    await waitFor(() => expect(result.current.session.user.name).toBe('عبدالله'));
    expect(result.current.demo?.transition).toBeNull();
    await waitFor(() => expect(pathname()).toBe('/'));
  });

  it('start from scratch: the empty demo, then the visitor’s shop, and only then the frame', async () => {
    const adapter = asTheDemo(
      startOn({}, {
        demo_reset: () => {
          adapter.setFixture({ ...DEFAULT_FIXTURE, shop: 'none' }, true);
          return { scenario: 'empty' };
        },
        create_shop: () => {
          adapter.setFixture(DEFAULT_FIXTURE);
          return { shop_id: 'shop-demo', branch_id: 'branch-olaya', member_id: 'member-owner', trial_ends_at: '2026-12-21T09:00:00Z' };
        },
      }),
    );
    // Every session the frame shows, at each commit: never the empty demo's, which has no shop.
    const shops: string[] = [];
    const { result } = await inSession(() => {
      const shown = useDemo();
      const shop = shown.session.active?.shop_id ?? 'none';
      useLayoutEffect(() => {
        if (shops.at(-1) !== shop) shops.push(shop);
      });
      return shown;
    }, adapter);
    const before = adapter.calls.length;

    await act(async () => {
      expect(await result.current.demo?.startOver('empty', { name: 'محل التجربة' })).toBe(true);
    });
    const calls = adapter.calls.slice(before).map((call) => call.name);
    expect(calls.indexOf('demo_reset')).toBeLessThan(calls.indexOf('create_shop'));
    expect(paramsOf(adapter, 'demo_reset')).toEqual([expect.objectContaining({ scenario: 'empty' })]);
    expect(paramsOf(adapter, 'create_shop')).toEqual([
      expect.objectContaining({ trade_name: 'محل التجربة', vat_registered: false, branch: { name: 'الفرع الرئيسي' } }),
    ]);
    await waitFor(() => expect(result.current.session.active?.shop_id).toBe('shop-demo'));
    expect(shops).not.toContain('none');
  });

  it('leave the member where they are when only the data changes', async () => {
    const { result, adapter, pathname } = await inSession(useDemo, startOn({ branches: 1 }));
    act(() => adapter.setFixture({ ...DEFAULT_FIXTURE, branches: 2 }));
    await waitFor(() => expect(result.current.session.active?.branches).toHaveLength(2));
    expect(pathname()).toBe('/today');
  });
});
