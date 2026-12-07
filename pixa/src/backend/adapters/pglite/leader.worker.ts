/**
 * The demo's database worker (docs/spikes/pglite.md 4.3). Every tab starts
 * one; the one holding the lock opens PGlite and answers every tab's calls,
 * one at a time, in one protocol round trip each (rpc.ts), each command
 * written to IndexedDB before its answer goes out (D21). The others wait for
 * the lock: when the leader's tab closes, the next one takes over, and tabs
 * send again whatever was not answered (protocol.ts).
 *
 * What this adds to the spike:
 * - `changed` after each committed command, so other tabs refetch;
 * - `reset`: close, delete the IndexedDB database, open the snapshot again;
 * - a failed opening answers every call with demo_unavailable, so no tab waits;
 * - a hidden leader gives the lock up when another tab waits for it, and
 *   does not ask for it again until its own tab is visible: iPadOS suspends
 *   background tabs, and a suspended leader would hold every tab up;
 * - other builds' databases are deleted once this one is open.
 */
import type { PGlite } from '@electric-sql/pglite';
import { toRpcError, type RpcError } from '../../rpc-error.ts';
import { deleteDatabase, openDemoDb, removeOldDatabases, type Opened } from './boot.ts';
import { channelName, lockName, type Broadcast, type FromWorker, type OpenInfo, type Request, type ToWorker, type WireError } from './protocol.ts';
import { createPgliteRpc, type Envelope, type Rpc } from './rpc.ts';

/** How long a leader keeps answers, so a request sent twice runs once. */
const ANSWERS_KEPT = 500;
/** While hidden, how often a leader looks for a tab waiting for the lock. */
const HIDDEN_CHECK_MS = 2_000;

let hidden = false;
let visibilityChanged: () => void = () => {};

function tell(message: FromWorker) {
  postMessage(message);
}

function wire(error: RpcError): WireError {
  return { key: error.key, code: error.code, details: error.details, retryable: error.retryable };
}

function unavailable(e: unknown): WireError {
  const reason = e instanceof Error ? e.message : String(e);
  return { key: 'demo_unavailable', code: 'PORT', details: { reason }, retryable: false };
}

interface Database {
  opened: Opened;
  rpc: Rpc;
  info: OpenInfo;
}

/**
 * Leads until it steps down (hidden, with another tab waiting) or the tab
 * goes away. Resolves once the database is closed and the lock can go.
 */
async function lead(name: string, channel: BroadcastChannel): Promise<void> {
  const leader = crypto.randomUUID();
  const startedAt = performance.now();
  tell({ t: 'leading', leader });

  const open = async (): Promise<Database> => {
    const opened = await openDemoDb(name, startedAt);
    const rpc = createPgliteRpc(opened.db, opened.catalog, { flush: true });
    return { opened, rpc, info: { from: opened.from, timings: opened.timings, leader } };
  };
  let database: Promise<Database> = open();
  database.then(() => removeOldDatabases(name)).catch(() => undefined);

  const answers = new Map<string, Promise<Broadcast[]>>();
  let queue: Promise<unknown> = Promise.resolve();

  async function handle(request: Request): Promise<Broadcast[]> {
    let current: Database;
    try {
      current = await database;
    } catch (e) {
      return [{ t: 'ret', id: request.id, ok: false, error: unavailable(e) }];
    }
    switch (request.t) {
      case 'status':
        return [{ t: 'ret', id: request.id, ok: true, value: current.info }];
      case 'call': {
        let envelope: Envelope;
        try {
          envelope = await current.rpc(request.name, request.params, request.session);
        } catch (e) {
          return [{ t: 'ret', id: request.id, ok: false, error: wire(toRpcError(e)) }];
        }
        const out: Broadcast[] = [{ t: 'ret', id: request.id, ok: true, value: envelope }];
        if (current.opened.catalog.get(request.name)?.kind === 'command' && !envelope.meta.replayed) {
          out.push({ t: 'changed', id: request.id, name: request.name });
        }
        return out;
      }
      case 'reset': {
        await current.opened.db.close();
        await deleteDatabase(name);
        answers.clear();
        database = open();
        try {
          await database;
        } catch (e) {
          return [{ t: 'ret', id: request.id, ok: false, error: unavailable(e) }];
        }
        return [
          { t: 'ret', id: request.id, ok: true, value: null },
          { t: 'changed', id: request.id, name: '*' },
        ];
      }
    }
  }

  channel.onmessage = (event: MessageEvent<Request>) => {
    const request = event.data;
    if (request.t !== 'call' && request.t !== 'status' && request.t !== 'reset') return;
    let answer = answers.get(request.id);
    if (!answer) {
      answer = queue.then(() => handle(request));
      queue = answer;
      answers.set(request.id, answer);
      if (answers.size > ANSWERS_KEPT) answers.delete(answers.keys().next().value ?? '');
    }
    void answer.then((messages) => {
      for (const message of messages) channel.postMessage(message);
    });
  };
  channel.postMessage({ t: 'leader', leader } satisfies Broadcast);

  // Step down when hidden and another tab waits for the lock.
  await new Promise<void>((resolve) => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const check = async () => {
      if (!hidden) return;
      const { pending = [] } = await navigator.locks.query();
      if (hidden && pending.some((lock) => lock.name === lockName(name))) {
        clearInterval(timer);
        visibilityChanged = () => {};
        resolve();
      }
    };
    visibilityChanged = () => {
      clearInterval(timer);
      if (hidden) {
        void check();
        timer = setInterval(() => void check(), HIDDEN_CHECK_MS);
      }
    };
    visibilityChanged();
  });

  // Stepping down: answer what was accepted, close (flushing), then let go.
  channel.onmessage = null;
  await queue.catch(() => undefined);
  const db: PGlite | undefined = await database.then((d) => d.opened.db).catch(() => undefined);
  await db?.close();
}

async function untilVisible(): Promise<void> {
  if (!hidden) return;
  await new Promise<void>((resolve) => {
    visibilityChanged = () => {
      if (!hidden) {
        visibilityChanged = () => {};
        resolve();
      }
    };
  });
}

async function start(name: string): Promise<void> {
  const channel = new BroadcastChannel(channelName(name));
  for (;;) {
    await navigator.locks.request(lockName(name), () => lead(name, channel));
    tell({ t: 'following' });
    // A tab that gave the lock up while hidden asks again only once seen,
    // so two hidden tabs never pass it back and forth.
    await untilVisible();
  }
}

let started = false;
addEventListener('message', (event: MessageEvent<ToWorker>) => {
  const message = event.data;
  if (message.t === 'init' && !started) {
    started = true;
    void start(message.name);
  } else if (message.t === 'visibility') {
    hidden = message.hidden;
    visibilityChanged();
  }
});
