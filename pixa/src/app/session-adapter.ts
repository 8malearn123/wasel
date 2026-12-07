import type { Adapter } from '@/backend';
import { demoAdapter } from '@/backend/adapters/pglite/client';
import type { RpcError } from '@/backend/rpc-error';
import { createFixtureAdapter } from './dev/fixture-adapter';
import { parseFixture } from './dev/frame-fixtures';
import type { DemoPersona } from './session';

/** Whether the database is open, as whom every call runs, and why it could not open. */
export interface SessionStatus {
  state: 'opening' | 'ready' | 'failed';
  /** Null for a session that is none of the demo's personas (the fixtures' custom role). */
  persona: DemoPersona | null;
  /** How many times the demo started over since this tab opened it, here or in another tab. */
  run: number;
  /** Who every call runs as, for the cache (`Adapter.actor`): a new one for another persona, and after each start over. */
  actor: string;
  /** Why it could not open: demo_unavailable. */
  error: RpcError | null;
}

/** What the frame's session runs on: the demo's adapter (adapters/pglite/client.ts), or the fixtures'. */
export interface SessionAdapter extends Adapter {
  /** The status's actor. */
  actor: () => string;
  status: () => SessionStatus;
  /** Calls `listener` whenever the status changes (useSyncExternalStore). */
  onStatus: (listener: () => void) => () => void;
  /** Acts as another persona from the next call on, in every tab of this browser. */
  setPersona: (persona: DemoPersona) => void;
  /** Starts the demo over from its first state, as the owner, in every tab. */
  reset: () => Promise<void>;
}

let chosen: SessionAdapter | undefined;

/**
 * Where the frame's session runs: the demo's database in this browser, one
 * worker per tab (`demoAdapter()`), started on first use. This module loads
 * only with ./session-root.tsx, never with the entry chunk.
 *
 * Only under `npm run dev`, a fixture named in the URL runs it on
 * ./dev/frame-fixtures.ts instead, until the page reloads: the states the
 * demo cannot reach yet (`/v2/?as=custom`, `?shop=none`). A production build
 * has no such switch: `import.meta.env.DEV` is false there, so the branch and
 * the fixtures are left out of it (`npm run check:bundle` makes sure).
 */
export function sessionAdapter(): SessionAdapter {
  chosen ??= pick();
  return chosen;
}

function pick(): SessionAdapter {
  if (import.meta.env.DEV) {
    const fixture = parseFixture(window.location.search);
    if (fixture !== null) return createFixtureAdapter(fixture);
  }
  return demoAdapter();
}
