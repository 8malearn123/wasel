import type { ClockMove } from '../session';

/** A day and a week, in the seconds `api.demo_set_clock` advances by. */
export const DAY_SECONDS = 86_400;
export const WEEK_SECONDS = 7 * DAY_SECONDS;

/** Past the end itself, so the shop is on the other side of it: a minute. */
const PAST_THE_END_SECONDS = 60;

export type ClockMoveId = 'day' | 'week' | 'trialEnd' | 'graceEnd' | 'now';

export interface ClockMoveOption {
  id: ClockMoveId;
  move: ClockMove;
}

/** The two ends a visitor wants to see, from `get_session`'s active shop. */
export interface ShopDeadlines {
  trial_ends_at: string | null;
  grace_ends_at: string | null;
}

/**
 * The moves the demo's toolbar offers (contracts, `demo_set_clock`): a day
 * forward, a week forward, to the trial's end while it is ahead (then to its
 * grace period's end, which leads to read-only mode), and back to now.
 * `now` is the database's clock (useNow), in milliseconds.
 */
export function clockMoves(now: number, shop: ShopDeadlines | null): ClockMoveOption[] {
  const moves: ClockMoveOption[] = [
    { id: 'day', move: { seconds: DAY_SECONDS } },
    { id: 'week', move: { seconds: WEEK_SECONDS } },
  ];
  const to = (end: string | null): { seconds: number } | null => {
    const at = end === null ? Number.NaN : Date.parse(end);
    if (!Number.isFinite(at) || at <= now) return null;
    return { seconds: Math.ceil((at - now) / 1000) + PAST_THE_END_SECONDS };
  };
  const trialEnd = to(shop?.trial_ends_at ?? null);
  const graceEnd = trialEnd === null ? to(shop?.grace_ends_at ?? null) : null;
  if (trialEnd !== null) moves.push({ id: 'trialEnd', move: trialEnd });
  if (graceEnd !== null) moves.push({ id: 'graceEnd', move: graceEnd });
  moves.push({ id: 'now', move: 'now' });
  return moves;
}
