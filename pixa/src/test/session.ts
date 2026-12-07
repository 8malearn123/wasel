import type { Envelope, Json } from '@/backend';
import { createFixtureAdapter, type FixtureAdapter } from '@/app/dev/fixture-adapter';
import { DEFAULT_FIXTURE, type FrameFixture } from '@/app/dev/frame-fixtures';

/*
 * The frame's session in the unit tests. jsdom has no Worker, so the demo's
 * database cannot open here: a test that renders the frame runs it on the
 * fixtures instead (src/app/dev/fixture-adapter.ts), in place of the app's
 * src/app/session-adapter.ts:
 *
 *   vi.mock('@/app/session-adapter', () => import('@/test/session'));
 *   …
 *   const adapter = startOn({ as: 'cashier' });
 *   render(…);
 *   expect(adapter.calls.map((call) => call.name)).toContain('get_session');
 */

/** What an endpoint answers instead of the fixtures, from the params it got. */
export type Answer = (params: Record<string, Json>) => unknown;

export interface TestAdapter extends FixtureAdapter {
  /** Every call so far, in order: the endpoint, and its params as the port sent them. */
  calls: { name: string; params: Record<string, Json> }[];
}

let current: TestAdapter = withCalls(createFixtureAdapter(), {});

function withCalls(fixtures: FixtureAdapter, answers: Partial<Record<string, Answer>>): TestAdapter {
  const calls: TestAdapter['calls'] = [];
  return {
    ...fixtures,
    calls,
    async call(name: string, params: Json): Promise<Envelope> {
      const input = (params ?? {}) as Record<string, Json>;
      calls.push({ name, params: input });
      const answer = answers[name];
      if (answer === undefined) return fixtures.call(name, params);
      return { data: answer(input) as Json, meta: { server_time: '2026-12-07T09:00:00Z' } };
    },
  };
}

/** The app's src/app/session-adapter.ts, as the mock gives it: the test's adapter. */
export function sessionAdapter(): TestAdapter {
  return current;
}

/**
 * The session from now on, as a new page would open it: these fixtures (the
 * rest from DEFAULT_FIXTURE), with `answers` instead of theirs where given.
 */
export function startOn(fixture: Partial<FrameFixture> = {}, answers: Partial<Record<string, Answer>> = {}): TestAdapter {
  current = withCalls(createFixtureAdapter({ ...DEFAULT_FIXTURE, ...fixture }), answers);
  return current;
}
