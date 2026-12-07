import { describe, expect, it } from 'vitest';
import type { AddonListing } from '@/domain/access';
import { addonStanding, daysUntil, demoToggleFor, isOn, shopInTrial } from './model';

/** An add-on as `api.list_addons` returns it to the owner, in the demo shop's trial (db/pglite/demo.sql). */
function addon(changes: Partial<AddonListing> = {}): AddonListing {
  return {
    key: 'repairs',
    type: 'toggle',
    features: ['repairs'],
    price_monthly: 4_900,
    price_monthly_with_vat: 5_635,
    effective_status: 'trialing',
    quantity: 1,
    trial_ends_at: '2026-12-18T07:00:00Z',
    current_period_end: null,
    cancel_at_period_end: false,
    trial_used: true,
    usage_hint: null,
    ...changes,
  };
}

// 10:00 in Riyadh on 7 December: day 4 of a trial that ends at 10:00 on the 18th.
const NOW = '2026-12-07T07:00:00Z';

describe('how an add-on stands', () => {
  it('counts the trial’s days left in the shop’s calendar, by the database’s clock', () => {
    expect(addonStanding(addon(), NOW)).toEqual({ kind: 'trial', until: '2026-12-18T07:00:00Z', days: 11 });
    // Just before midnight in Riyadh (20:59Z) is still the 7th; just after, the 8th.
    expect(daysUntil('2026-12-18T07:00:00Z', '2026-12-07T20:59:00Z')).toBe(11);
    expect(daysUntil('2026-12-18T07:00:00Z', '2026-12-07T21:01:00Z')).toBe(10);
    // On its last day, and never below zero.
    expect(daysUntil('2026-12-18T07:00:00Z', '2026-12-18T05:00:00Z')).toBe(0);
    expect(daysUntil('2026-12-18T07:00:00Z', '2026-12-20T05:00:00Z')).toBe(0);
  });

  it('reads each state of contracts 3.10', () => {
    expect(addonStanding(addon({ effective_status: null, trial_ends_at: null, quantity: 0 }), NOW)).toEqual({ kind: 'off' });
    expect(addonStanding(addon({ effective_status: 'active', current_period_end: '2027-01-07T07:00:00Z' }), NOW)).toEqual({
      kind: 'active',
      renews: '2027-01-07T07:00:00Z',
    });
    expect(
      addonStanding(addon({ effective_status: 'active', current_period_end: '2027-01-07T07:00:00Z', cancel_at_period_end: true }), NOW),
    ).toEqual({ kind: 'ending', until: '2027-01-07T07:00:00Z' });
    expect(addonStanding(addon({ effective_status: 'past_due' }), NOW)).toEqual({ kind: 'pastDue' });
    expect(addonStanding(addon({ effective_status: 'lapsed' }), NOW)).toEqual({ kind: 'lapsed' });
    expect(addonStanding(addon({ effective_status: 'canceled' }), NOW)).toEqual({ kind: 'removed' });
    // Message credits are paid by use, whatever the row says.
    expect(addonStanding(addon({ key: 'message_credits', type: 'consumption', effective_status: null }), NOW)).toEqual({ kind: 'byUse' });
  });

  it('is on while in the trial, paid, ending or in its grace period', () => {
    const on = ['trialing', 'active', 'past_due'].map((status) => isOn(addonStanding(addon({ effective_status: status }), NOW)));
    expect(on).toEqual([true, true, true]);
    const off = [null, 'lapsed', 'canceled'].map((status) => isOn(addonStanding(addon({ effective_status: status }), NOW)));
    expect(off).toEqual([false, false, false]);
  });

  it('knows the shop’s trial from get_session, by the database’s clock', () => {
    expect(shopInTrial('2026-12-18T07:00:00Z', NOW)).toBe(true);
    expect(shopInTrial('2026-12-07T06:59:00Z', NOW)).toBe(false);
    expect(shopInTrial(null, NOW)).toBe(false);
  });
});

describe('what the demo’s tool is asked', () => {
  const extraBranch = addon({ key: 'extra_branch', type: 'quantity', effective_status: 'active', trial_ends_at: null, quantity: 1 });

  it('adds into the shop’s trial while it runs, else on at once', () => {
    const removed = addon({ effective_status: 'canceled' });
    expect(demoToggleFor(removed, { kind: 'add' }, true)).toEqual({ addon_key: 'repairs', state: 'trialing' });
    expect(demoToggleFor(removed, { kind: 'add' }, false)).toEqual({ addon_key: 'repairs', state: 'active' });
  });

  it('never puts «فرع إضافي» in the trial, and starts it at one branch', () => {
    const none = { ...extraBranch, effective_status: null, quantity: 0 };
    expect(demoToggleFor(none, { kind: 'add' }, true)).toEqual({ addon_key: 'extra_branch', state: 'active', quantity: 1 });
  });

  it('removes at once; «فرع إضافي» at zero branches, for the database to check what the shop uses', () => {
    expect(demoToggleFor(addon(), { kind: 'remove' }, true)).toEqual({ addon_key: 'repairs', state: 'canceled' });
    expect(demoToggleFor(extraBranch, { kind: 'remove' }, false)).toEqual({ addon_key: 'extra_branch', state: 'canceled', quantity: 0 });
  });

  it('changes how many extra branches, removing the add-on at zero', () => {
    expect(demoToggleFor(extraBranch, { kind: 'quantity', quantity: 2 }, false)).toEqual({
      addon_key: 'extra_branch',
      state: 'active',
      quantity: 2,
    });
    expect(demoToggleFor(extraBranch, { kind: 'quantity', quantity: 0 }, false)).toEqual({
      addon_key: 'extra_branch',
      state: 'canceled',
      quantity: 0,
    });
    expect(() => demoToggleFor(addon(), { kind: 'quantity', quantity: 2 }, false)).toThrow(/not sold by quantity/);
  });
});
