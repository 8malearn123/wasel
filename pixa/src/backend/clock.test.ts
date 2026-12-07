import { describe, expect, it } from 'vitest';
import { clockFrom, DEVICE_CLOCK } from './clock';

const DAY = 86_400_000;

describe('clockFrom', () => {
  it('runs at the database’s offset from the device', () => {
    let device = 1_000;
    const clock = clockFrom({ offset_ms: DAY, frozen_at: null }, () => device);
    expect(clock).toMatchObject({ offsetMs: DAY, frozenAt: null });
    expect(clock.now()).toBe(DAY + 1_000);
    device += 60_000;
    expect(clock.now()).toBe(DAY + 61_000);
  });

  it('stands still while frozen, whatever the device does', () => {
    let device = 1_000;
    const clock = clockFrom({ offset_ms: DAY, frozen_at: '2027-02-01T09:00:00+03:00' }, () => device);
    const frozen = Date.parse('2027-02-01T06:00:00Z');
    expect(clock.frozenAt).toBe(frozen);
    expect(clock.now()).toBe(frozen);
    device += DAY;
    expect(clock.now()).toBe(frozen);
  });

  it('is the device’s own clock in production and before get_clock answers', () => {
    expect(DEVICE_CLOCK).toMatchObject({ offsetMs: 0, frozenAt: null });
    const before = Date.now();
    const now = DEVICE_CLOCK.now();
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(Date.now());
  });
});
