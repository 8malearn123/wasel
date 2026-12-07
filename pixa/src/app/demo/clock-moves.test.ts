import { describe, expect, it } from 'vitest';
import { clockMoves, DAY_SECONDS, WEEK_SECONDS } from './clock-moves';

const NOW = Date.parse('2026-12-07T09:00:00Z');

describe('clockMoves', () => {
  it('offers a day, a week, the trial’s end while it is ahead, and back to now', () => {
    const moves = clockMoves(NOW, { trial_ends_at: '2026-12-17T09:00:00Z', grace_ends_at: null });
    expect(moves.map((option) => option.id)).toEqual(['day', 'week', 'trialEnd', 'now']);
    expect(moves[0]?.move).toEqual({ seconds: DAY_SECONDS });
    expect(moves[1]?.move).toEqual({ seconds: WEEK_SECONDS });
    // Ten days, and a minute past it: the trial has ended where it lands.
    expect(moves[2]?.move).toEqual({ seconds: 10 * DAY_SECONDS + 60 });
    expect(moves[3]?.move).toBe('now');
  });

  it('offers the grace period’s end once the trial is behind, the way into read-only mode', () => {
    const moves = clockMoves(NOW, { trial_ends_at: '2026-12-01T09:00:00Z', grace_ends_at: '2026-12-08T09:00:00.500Z' });
    expect(moves.map((option) => option.id)).toEqual(['day', 'week', 'graceEnd', 'now']);
    expect(moves[2]?.move).toEqual({ seconds: DAY_SECONDS + 1 + 60 });
  });

  it('offers neither end for a paying shop, a read-only one, or no shop', () => {
    expect(clockMoves(NOW, { trial_ends_at: null, grace_ends_at: null }).map((option) => option.id)).toEqual(['day', 'week', 'now']);
    expect(clockMoves(NOW, { trial_ends_at: '2026-11-01T00:00:00Z', grace_ends_at: '2026-11-08T00:00:00Z' }).map((option) => option.id)).toEqual([
      'day',
      'week',
      'now',
    ]);
    expect(clockMoves(NOW, null).map((option) => option.id)).toEqual(['day', 'week', 'now']);
  });
});
