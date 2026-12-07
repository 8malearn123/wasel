/**
 * The database's clock on this device (contracts 1.8). Screens count «5
 * minutes ago», today's date and the trial's days from private.clock_now(),
 * not from Date.now(): the demo's clock runs at an offset (D25), and stands
 * still while frozen. In production the offset is 0, so it is the device's.
 */

/** What api.get_clock answers. */
export interface ClockData {
  offset_ms: number;
  frozen_at: string | null;
}

export interface Clock {
  /** The database's now, in epoch milliseconds: the frozen moment, or Date.now() + offsetMs. */
  now(): number;
  /** Added to the device's clock. */
  offsetMs: number;
  /** Epoch milliseconds the clock stands at, or null while it runs. */
  frozenAt: number | null;
}

/** Before get_clock answers, and in production: the device's own clock. */
export const DEVICE_CLOCK: Clock = clockFrom({ offset_ms: 0, frozen_at: null });

export function clockFrom(data: ClockData, deviceNow: () => number = Date.now): Clock {
  const frozenAt = data.frozen_at === null ? null : Date.parse(data.frozen_at);
  const offsetMs = data.offset_ms;
  return {
    now: frozenAt === null ? () => deviceNow() + offsetMs : () => frozenAt,
    offsetMs,
    frozenAt,
  };
}
