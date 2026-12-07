import { afterEach, describe, expect, it } from 'vitest';
import { session as tabStorage } from '@/lib/storage';
import {
  DEFAULT_FIXTURE,
  fixtureAddons,
  fixtureQuery,
  fixtureSearch,
  fixtureSession,
  parseFixture,
  readFixture,
  type FrameFixture,
} from './frame-fixtures';

afterEach(() => {
  sessionStorage.clear();
});

const fixture = (query: string): FrameFixture => {
  const parsed = parseFixture(query);
  if (parsed === null) throw new Error(`not a fixture: ${query}`);
  return parsed;
};

describe('the fixture a URL asks for', () => {
  it('is none when the URL names none', () => {
    expect(parseFixture('')).toBeNull();
    expect(parseFixture('?q=1')).toBeNull();
  });

  it('describes the whole session, defaults for what it leaves out', () => {
    expect(fixture('?as=cashier')).toEqual({ ...DEFAULT_FIXTURE, as: 'cashier' });
    expect(fixture('?as=nobody&branches=9&shop=closed')).toEqual(DEFAULT_FIXTURE);
    expect(fixture('?branches=2&shop=read_only')).toMatchObject({ branches: 2, shop: 'read_only' });
  });

  it('reads add-ons on and ended, an add-on that is on not ended', () => {
    expect(fixture('?addons=none').addons).toEqual([]);
    expect(fixture('?addons=repairs,online_store&ended=repairs,accounting')).toMatchObject({
      addons: ['repairs', 'online_store'],
      ended: ['accounting'],
    });
  });

  it('is kept for the tab, as its query string', () => {
    const asked = fixture('?as=technician&branches=3&addons=none&ended=repairs');
    expect(parseFixture(fixtureQuery(asked))).toEqual(asked);
    expect(readFixture('?as=technician&branches=3&addons=none&ended=repairs')).toEqual(asked);
    // The app's own links carry no fixture: the tab's is used.
    expect(readFixture('')).toEqual(asked);
  });

  it('is the default when the tab keeps nothing it can read', () => {
    expect(readFixture('')).toEqual(DEFAULT_FIXTURE);
    tabStorage.set('frame-fixture', '{"as":"owner"');
    expect(readFixture('')).toEqual(DEFAULT_FIXTURE);
  });
});

describe('the session it makes, as api.get_session returns it', () => {
  it('has no shop for shop=none', () => {
    const session = fixtureSession(fixture('?shop=none'));
    expect(session.memberships).toEqual([]);
    expect(session.active).toBeUndefined();
  });

  it('gives the shop its branches, the one over the quota paused, with «فرع إضافي» from two', () => {
    const one = fixtureSession(fixture('?branches=1')).active;
    const three = fixtureSession(fixture('?branches=3')).active;
    expect(one?.branches).toHaveLength(1);
    expect(one?.features.find((feature) => feature.key === 'transfers')?.state).toBe('none');
    expect(three?.branches.map((branch) => branch.operable)).toEqual([true, true, false]);
    expect(three?.features.find((feature) => feature.key === 'transfers')?.state).toBe('active');
  });

  it('puts the cashier and the technician in the first branch, the owner in all', () => {
    const branchIds = (as: string) => fixtureSession(fixture(`?as=${as}&branches=2`)).memberships[0]?.branch_ids;
    expect(branchIds('owner')).toBe('all');
    expect(branchIds('cashier')).toEqual(['branch-olaya']);
    expect(branchIds('technician')).toEqual(['branch-olaya']);
    expect(branchIds('custom')).toEqual(['branch-olaya', 'branch-naseem']);
  });

  it('names a custom role by its own name', () => {
    expect(fixtureSession(fixture('?as=custom')).memberships[0]?.role).not.toMatch(/^(owner|manager|cashier|technician|accountant)$/);
  });

  it('entitles nothing in read-only mode, keeping what the shop had', () => {
    const active = fixtureSession(fixture('?shop=read_only&ended=accounting')).active;
    expect(active?.shop_mode).toBe('read_only');
    expect(active?.features.every((feature) => !feature.entitled)).toBe(true);
    expect(active?.features.find((feature) => feature.key === 'repairs')?.state).toBe('active');
    expect(active?.features.find((feature) => feature.key === 'accounting')?.state).toBe('lapsed');
  });

  it('prices the add-ons for the owner only (api.list_addons)', () => {
    // Message credits are bought by the pack, with no monthly price.
    const owner = fixtureAddons(fixture('?as=owner')).filter((addon) => addon.key !== 'message_credits');
    expect(owner.every((addon) => addon.price_monthly !== null)).toBe(true);
    expect(fixtureAddons(fixture('?as=manager')).every((addon) => addon.price_monthly === null)).toBe(true);
  });
});

describe('search on the fixtures (api.search_global)', () => {
  it('finds a device by its IMEI, as typed off the box', () => {
    expect(fixtureSearch(fixture('?as=owner'), '35 209312 418').map((result) => result.id)).toEqual(['unit-1']);
  });

  it('finds what the member may see only', () => {
    const technician = fixtureSearch(fixture('?as=technician'), 'B01').map((result) => result.type);
    expect(technician).toEqual(['repair']);
    const withoutRepairs = fixtureSearch(fixture('?as=owner&addons=none'), 'B01').map((result) => result.type);
    expect(withoutRepairs).toEqual(['document']);
  });
});
