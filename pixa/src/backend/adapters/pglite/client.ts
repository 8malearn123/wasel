/**
 * The demo's adapter, on the tab's side (plan 3.4). It starts this tab's
 * database worker (leader.worker.ts) and sends each call to whichever worker
 * leads, over the channel (protocol.ts):
 *
 * - a call goes out once, and again only when a new leader announces itself;
 * - it gives up after 60 seconds with `timeout` (contracts 1.3: not sent
 *   again by itself; the user's retry reuses the idempotency key);
 * - a command another tab commits arrives as a change, for invalidation;
 * - the status says whether the database is open, how long that took, and
 *   whether this tab leads.
 *
 * The demo has no sign-in. Every call runs as the active persona: five users
 * with fixed ids (db/pglite/demo.sql, DEMO_PERSONAS), sent as the JWT's
 * subject the way PostgREST passes a signed-in user's. Switching persona is
 * this adapter's alone: the database only ever sees ordinary users. The
 * persona is kept for this browser (localStorage), so every tab acts as the
 * same one, and starting over goes back to the owner.
 */
import type { Adapter, Change, Envelope } from '../../port';
import { RpcError, type Json } from '../../rpc-error';
import { DEMO_DB, DEMO_PERSONAS, type DemoPersona } from './demo-db.generated';
import { channelName, type Broadcast, type FromWorker, type OpenInfo, type Request, type ToWorker } from './protocol';
import type { Session } from './rpc';

export { DEMO_PERSONAS, type DemoPersona };

/** The persona a new visitor, and the demo after starting over, acts as. */
export const FIRST_PERSONA: DemoPersona = 'owner';

export function isDemoPersona(value: unknown): value is DemoPersona {
  return typeof value === 'string' && Object.hasOwn(DEMO_PERSONAS, value);
}

/** The session of a persona: the claims PostgREST would set for that user. */
export function personaSession(persona: DemoPersona): Session {
  return {
    role: 'authenticated',
    claims: { sub: DEMO_PERSONAS[persona], role: 'authenticated', user_metadata: {} },
  };
}

/** Where this browser keeps the persona, per demo database. */
export const personaStorageKey = (name: string) => `${name}:persona`;

function storedPersona(key: string): DemoPersona {
  try {
    const value = localStorage.getItem(key);
    return isDemoPersona(value) ? value : FIRST_PERSONA;
  } catch {
    return FIRST_PERSONA;
  }
}

const TIMEOUT_MS = 60_000;

export interface DemoStatus {
  state: 'opening' | 'ready' | 'failed';
  /** The persona every call runs as. */
  persona: DemoPersona;
  /** This tab's worker holds the lock and runs the database. */
  leader: boolean;
  /** Milliseconds from starting the adapter until the database first answered. */
  openMs: number | null;
  /** How the leader opened it, and its own timings. */
  open: OpenInfo | null;
  /** Why it could not open (demo_unavailable). */
  error: RpcError | null;
}

export interface DemoAdapter extends Adapter {
  readonly name: string;
  status: () => DemoStatus;
  /** Calls `listener` whenever the status changes. */
  onStatus: (listener: () => void) => () => void;
  /** Starts the demo over from the build's snapshot, in every tab, as the owner. */
  reset(): Promise<void>;
  /**
   * Acts as another persona from the next call on, in every tab of this
   * browser. Every query is stale: another user sees other things.
   */
  setPersona(persona: DemoPersona): void;
  /** Stops the worker and the channel (tests). */
  close(): void;
}

interface Pending {
  request: Request;
  resolve: (value: unknown) => void;
  reject: (error: RpcError) => void;
  timer: ReturnType<typeof setTimeout>;
}

export interface DemoAdapterOptions {
  /** The database: DEMO_DB.name by default. Tests use their own. */
  name?: string;
  timeoutMs?: number;
}

export function createDemoAdapter(options: DemoAdapterOptions = {}): DemoAdapter {
  const name = options.name ?? DEMO_DB.name;
  const timeoutMs = options.timeoutMs ?? TIMEOUT_MS;
  const startedAt = performance.now();
  const worker = new Worker(new URL('./leader.worker.ts', import.meta.url), { type: 'module', name: 'pixa-db' });
  const channel = new BroadcastChannel(channelName(name));
  const pending = new Map<string, Pending>();
  /** This tab's recent requests: their `changed` is already known here. */
  const mine = new Set<string>();
  const changeListeners = new Set<(change: Change) => void>();
  const statusListeners = new Set<() => void>();
  const personaKey = personaStorageKey(name);
  let status: DemoStatus = {
    state: 'opening',
    persona: storedPersona(personaKey),
    leader: false,
    openMs: null,
    open: null,
    error: null,
  };

  const setStatus = (next: Partial<DemoStatus>) => {
    status = { ...status, ...next };
    for (const listener of statusListeners) listener();
  };
  const changed = (change: Change) => {
    for (const listener of changeListeners) listener(change);
  };

  /** Another persona: every answer so far was another user's. */
  function actAs(persona: DemoPersona, local: boolean) {
    if (persona === status.persona) return;
    setStatus({ persona });
    changed({ name: '*', local });
  }
  // Another tab of this browser switched.
  const onStorage = (event: StorageEvent) => {
    if (event.key === personaKey) actAs(isDemoPersona(event.newValue) ? event.newValue : FIRST_PERSONA, false);
  };
  window.addEventListener('storage', onStorage);
  function setPersona(persona: DemoPersona) {
    if (!isDemoPersona(persona)) throw new RpcError('validation_failed', 'PORT', { field: 'persona', rule: 'enum' }, false);
    try {
      localStorage.setItem(personaKey, persona);
    } catch {
      // Storage refused (a private window): this tab still switches.
    }
    actAs(persona, true);
  }

  function send<T>(request: Request): Promise<T> {
    mine.add(request.id);
    if (mine.size > 200) mine.delete(mine.values().next().value ?? '');
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(request.id);
        reject(new RpcError('timeout', 'PORT', { after_ms: timeoutMs }, false));
      }, timeoutMs);
      pending.set(request.id, { request, resolve: resolve as (value: unknown) => void, reject, timer });
      channel.postMessage(request);
    });
  }

  channel.onmessage = (event: MessageEvent<Broadcast>) => {
    const message = event.data;
    switch (message.t) {
      case 'ret': {
        const waiting = pending.get(message.id);
        if (!waiting) return; // another tab's, or answered already
        pending.delete(message.id);
        clearTimeout(waiting.timer);
        if (message.ok) waiting.resolve(message.value);
        else {
          const { key, code, details, retryable } = message.error;
          waiting.reject(new RpcError(key, code, details, retryable));
        }
        return;
      }
      case 'leader':
        // A new leader knows nothing of what was sent before it.
        for (const waiting of pending.values()) channel.postMessage(waiting.request);
        return;
      case 'changed': {
        if (mine.has(message.id) && message.name !== '*') return; // the port saw it already
        const change: Change = { name: message.name as Change['name'], local: false };
        for (const listener of changeListeners) listener(change);
        return;
      }
    }
  };

  worker.addEventListener('message', (event: MessageEvent<FromWorker>) => {
    if (event.data.t === 'leading') setStatus({ leader: true });
    else if (event.data.t === 'following') setStatus({ leader: false });
  });
  const post = (message: ToWorker) => worker.postMessage(message);
  const onVisibility = () => post({ t: 'visibility', hidden: document.hidden });
  document.addEventListener('visibilitychange', onVisibility);
  post({ t: 'visibility', hidden: document.hidden });
  post({ t: 'init', name });

  send<OpenInfo>({ t: 'status', id: crypto.randomUUID() }).then(
    (open) => setStatus({ state: 'ready', open, openMs: Math.round(performance.now() - startedAt) }),
    (error: RpcError) => setStatus({ state: 'failed', error }),
  );

  return {
    name,
    demo: true,
    async call(fn: string, params: Json): Promise<Envelope> {
      const session = personaSession(status.persona);
      return await send<Envelope>({ t: 'call', id: crypto.randomUUID(), name: fn, params, session });
    },
    subscribe(listener) {
      changeListeners.add(listener);
      return () => changeListeners.delete(listener);
    },
    status: () => status,
    onStatus: (listener) => {
      statusListeners.add(listener);
      return () => statusListeners.delete(listener);
    },
    async reset() {
      setStatus({ state: 'opening', openMs: null, open: null, error: null });
      const resetAt = performance.now();
      try {
        await send<null>({ t: 'reset', id: crypto.randomUUID() });
        const open = await send<OpenInfo>({ t: 'status', id: crypto.randomUUID() });
        // The snapshot starts with the owner, in every tab.
        setPersona(FIRST_PERSONA);
        setStatus({ state: 'ready', open, openMs: Math.round(performance.now() - resetAt) });
      } catch (e) {
        setStatus({ state: 'failed', error: e as RpcError });
        throw e;
      }
    },
    setPersona,
    close() {
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisibility);
      for (const waiting of pending.values()) clearTimeout(waiting.timer);
      pending.clear();
      channel.close();
      worker.terminate();
    },
  };
}

let shared: DemoAdapter | undefined;

/** This tab's demo adapter: one worker per tab, started on first use. */
export function demoAdapter(): DemoAdapter {
  shared ??= createDemoAdapter();
  return shared;
}
