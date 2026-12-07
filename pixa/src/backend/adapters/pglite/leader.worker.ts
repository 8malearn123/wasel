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
 * - a failed opening, or a failed reset, answers every call with
 *   demo_unavailable, so no tab waits;
 * - every request gets an answer: one that throws answers with its error,
 *   and the requests after it still run (serial-queue.ts);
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
import { serialQueue } from './serial-queue.ts';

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
  const queue = serialQueue();
  const failed = (id: string, error: WireError): Broadcast[] => [{ t: 'ret', id, ok: false, error }];

  /**
   * One request's answer. Total: whatever throws becomes the request's
   * error, demo_unavailable when the database cannot be opened, and the
   * queue goes on to the next request (serial-queue.ts).
   */
  function handle(request: Request): Promise<Broadcast[]> {
    return queue.run(
      () => step(request),
      (e) => failed(request.id, wire(toRpcError(e))),
    );
  }

  async function step(request: Request): Promise<Broadcast[]> {
    let current: Database;
    try {
      current = await database;
    } catch (e) {
      return failed(request.id, unavailable(e));
    }
    switch (request.t) {
      case 'status':
        return [{ t: 'ret', id: request.id, ok: true, value: current.info }];
      case 'call': {
        let envelope: Envelope;
        try {
          envelope = await current.rpc(request.name, request.params, request.session);
        } catch (e) {
          return failed(request.id, wire(toRpcError(e)));
        }
        const out: Broadcast[] = [{ t: 'ret', id: request.id, ok: true, value: envelope }];
        if (current.opened.catalog.get(request.name)?.kind === 'command' && !envelope.meta.replayed) {
          out.push({ t: 'changed', id: request.id, name: request.name });
        }
        return out;
      }
      case 'reset': {
        answers.clear();
        // The old database is gone for every later request from here, even
        // if closing or deleting it fails: then they all get
        // demo_unavailable, never a closed or half-deleted database. The
        // tabs say so, and a reload starts over.
        database = (async () => {
          await current.opened.db.close();
          await deleteDatabase(name);
          return await open();
        })();
        try {
          await database;
        } catch (e) {
          return failed(request.id, unavailable(e));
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
      answer = handle(request);
      answers.set(request.id, answer);
      if (answers.size > ANSWERS_KEPT) answers.delete(answers.keys().next().value ?? '');
    }
    answer.then(
      (messages) => {
        for (const message of messages) channel.postMessage(message);
      },
      () => undefined, // handle() always answers; this only keeps the promise handled
    );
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
  await queue.idle();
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
