import type { Change, Envelope, Json } from '@/backend';
import { RpcError } from '@/backend/rpc-error';
import { isSystemRole } from '@/domain/session';
import type { DemoPersona } from '../session';
import type { SessionAdapter, SessionStatus } from '../session-adapter';
import { DEFAULT_FIXTURE, fixtureAddons, fixtureList, fixtureSearch, fixtureSession, fixtureShop, type FrameFixture } from './frame-fixtures';

/**
 * The fixtures as a backend: an adapter of the port that answers the frame's
 * endpoints (`get_session`, `list_addons`, `search_global`, `get_clock`)
 * from ./frame-fixtures.ts, for the unit tests and `npm run dev`
 * (src/app/session-adapter.ts), and what «اليوم» reads (`get_shop`, and the
 * first page of three lists). It also acts as another persona and starts
 * over, as the demo's adapter does, so the demo's toolbar runs on it too;
 * its other tools are the demo's database's alone (`demo: false`). Every
 * other endpoint is refused: the fixtures hold the frame's states, not the
 * screens' data.
 */
export interface FixtureAdapter extends SessionAdapter {
  /** The fixture it answers from now. */
  fixture: () => FrameFixture;
  /**
   * Answers from another fixture, as a change in another tab would: every
   * query is stale. `startsOver`: as the demo starting over does, under a
   * new actor (the demo's `api.demo_reset`).
   */
  setFixture: (next: FrameFixture, startsOver?: boolean) => void;
}

const SERVER_TIME = '2026-12-07T09:00:00Z';

/** What an endpoint answers for a fixture: its envelope's `data`. Throws as the database refuses. */
function answer(fixture: FrameFixture, name: string, input: Record<string, Json>): unknown {
  switch (name) {
    case 'get_session': {
      const asked = input.shop_id;
      // The fixtures' persona is a member of one shop only.
      if (typeof asked === 'string' && asked !== fixtureSession(fixture).active?.shop_id) {
        throw new RpcError('shop_not_member', 'P0001', { shop_id: asked }, false);
      }
      return fixtureSession(fixture);
    }
    case 'list_addons':
      return { addons: fixtureAddons(fixture) };
    case 'search_global':
      return { results: fixtureSearch(fixture, typeof input.q === 'string' ? input.q : '') };
    case 'get_clock':
      return { offset_ms: 0, frozen_at: null };
    case 'get_shop':
      return fixtureShop(fixture);
    case 'list_products':
    case 'list_goods_receipts':
    case 'get_stock_levels':
      return fixtureList(name);
    default:
      throw new RpcError('internal_error', 'PORT', { endpoint: name, reason: 'not_in_fixtures' }, false);
  }
}

export function createFixtureAdapter(initial: FrameFixture = DEFAULT_FIXTURE): FixtureAdapter {
  let fixture = initial;
  // Grows with each start over, as the demo's run does (adapters/pglite/client.ts).
  let run = 0;
  let status: SessionStatus = { state: 'ready', persona: personaOf(initial), run, actor: `${initial.as}:${run}`, error: null };
  const changeListeners = new Set<(change: Change) => void>();
  const statusListeners = new Set<() => void>();

  function switchTo(next: FrameFixture, startsOver = false) {
    fixture = next;
    if (startsOver) run += 1;
    status = { ...status, persona: personaOf(next), run, actor: `${next.as}:${run}` };
    for (const listener of statusListeners) listener();
    for (const listener of changeListeners) listener({ name: '*', local: false });
  }

  return {
    demo: false,
    // In memory, like the demo's database: no call waits for the network.
    networkMode: 'always',
    call(name: string, params: Json): Promise<Envelope> {
      // Rejects, as the port expects, when the answer throws.
      return new Promise((resolve) => {
        const data = answer(fixture, name, (params ?? {}) as Record<string, Json>);
        resolve({ data: data as Json, meta: { server_time: SERVER_TIME } });
      });
    },
    subscribe(listener) {
      changeListeners.add(listener);
      return () => changeListeners.delete(listener);
    },
    actor: () => status.actor,
    status: () => status,
    onStatus(listener) {
      statusListeners.add(listener);
      return () => statusListeners.delete(listener);
    },
    setPersona(persona: DemoPersona) {
      if (persona !== fixture.as) switchTo({ ...fixture, as: persona });
    },
    reset() {
      switchTo(DEFAULT_FIXTURE, true);
      return Promise.resolve();
    },
    fixture: () => fixture,
    setFixture: (next, startsOver = false) => switchTo(next, startsOver),
  };
}

/** The persona a fixture acts as: a built-in role, or none for its custom role. */
function personaOf(fixture: FrameFixture): DemoPersona | null {
  return isSystemRole(fixture.as) ? fixture.as : null;
}
