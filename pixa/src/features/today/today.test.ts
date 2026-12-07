import { describe, expect, it } from 'vitest';
import { setupSteps, trialDaysLeft } from './today';

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-07T09:00:00Z');

describe('trialDaysLeft', () => {
  it('counts the day under way: 14 when the shop is made, 1 on the last day', () => {
    expect(trialDaysLeft(new Date(NOW + 14 * DAY).toISOString(), NOW)).toBe(14);
    expect(trialDaysLeft(new Date(NOW + 13 * DAY + 1).toISOString(), NOW)).toBe(14);
    expect(trialDaysLeft(new Date(NOW + 2 * DAY).toISOString(), NOW)).toBe(2);
    expect(trialDaysLeft(new Date(NOW + 60_000).toISOString(), NOW)).toBe(1);
  });

  it('is null once the trial ended, and without one', () => {
    expect(trialDaysLeft(new Date(NOW).toISOString(), NOW)).toBeNull();
    expect(trialDaysLeft(new Date(NOW - DAY).toISOString(), NOW)).toBeNull();
    expect(trialDaysLeft(null, NOW)).toBeNull();
    expect(trialDaysLeft(undefined, NOW)).toBeNull();
    expect(trialDaysLeft('not a date', NOW)).toBeNull();
  });
});

describe('setupSteps', () => {
  it('lists the profile’s missing fields in the screens’ order', () => {
    const [profile] = setupSteps({ missing: ['address', 'vat_number', 'legal_name'] });
    expect(profile).toEqual({ id: 'profile', done: false, missing: ['legal_name', 'vat_number', 'address'] });
  });

  it('marks each step done from the data', () => {
    expect(setupSteps({ missing: [], hasProducts: true, hasReceipts: false })).toEqual([
      { id: 'profile', done: true, missing: [] },
      { id: 'products', done: true, missing: [] },
      { id: 'receiving', done: false, missing: [] },
    ]);
  });

  it('keeps the profile open for a field the screens do not know yet, as the database says', () => {
    expect(setupSteps({ missing: ['logo'] })).toEqual([{ id: 'profile', done: false, missing: [] }]);
  });

  it('leaves out what the member may not read', () => {
    expect(setupSteps({ missing: ['cr_number'] }).map((step) => step.id)).toEqual(['profile']);
    expect(setupSteps({ hasProducts: false }).map((step) => step.id)).toEqual(['products']);
    expect(setupSteps({})).toEqual([]);
  });
});
