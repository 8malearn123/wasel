// The PGlite adapter behind rpc() in the browser (plan 3.4). The app imports
// this lazily (dynamic import), so PGlite never lands in the main bundle.
//
// Two transports, same rpc() semantics, measured side by side:
//   'leader'        our own leader election, one BroadcastChannel message per
//                   call, rpc() runs in-process in the leader (recommended);
//   'pgliteworker'  @electric-sql/pglite/worker, which proxies every protocol
//                   message (and IndexedDB sync) separately.
import { PGliteWorker } from '@electric-sql/pglite/worker'
import PgliteWorkerScript from './db.worker.ts?worker'
import LeaderWorkerScript from './leader.worker.ts?worker'
import manifest from '@generated/manifest.json'
import { createRpc, loadCatalog, pgliteRunner, RpcError, toRpcError, type Json, type Session } from '../src/rpc.ts'
import type { BootMeta } from './boot.ts'
import type { CallMsg, RetMsg, SqlMsg } from './leader.worker.ts'

export type Transport = 'leader' | 'pgliteworker'

export interface Backend {
  transport: Transport
  /** What the app uses. Survives a leader change (see each transport). */
  call: <T = Json>(name: string, params: Json, session: Session) => Promise<T>
  /** One attempt (PGliteWorker without the watchdog; same as call() for 'leader'). */
  rpc: <T = Json>(name: string, params: Json, session: Session) => Promise<T>
  isLeader: () => boolean
  /** Spike only: raw SQL as the session role (authenticator). */
  sql: (sql: string) => Promise<unknown>
  meta: BootMeta
  bootTimings: Promise<{ persisted: boolean; timings: Record<string, number> }>
  worker: Worker
  /** 'pgliteworker' only. */
  pg?: PGliteWorker
  watched?: <T>(fn: () => Promise<T>) => Promise<T>
}

export interface BootOptions {
  transport?: Transport
  mode?: BootMeta['mode']
  /** Suffix so benchmarks get a fresh IndexedDB; the app uses none. */
  run?: string
  persist?: boolean
  format?: BootMeta['format']
  relaxedDurability?: boolean
  /** Call syncToFs() after each command (default true). */
  flush?: boolean
  /** 'leader' only, spike comparison: rpc() via transaction() instead of one round trip. */
  rpcImpl?: 'pipeline' | 'transaction'
}

export async function bootBackend(o: BootOptions = {}): Promise<Backend> {
  const mode = o.mode ?? 'snapshot'
  // IndexedDB name carries the database hash (engine + migrations + seed):
  // a new build with different SQL can never open an old, incompatible DB.
  const dataDir =
    o.persist === false ? null : [manifest.dataDir, o.run ? `${mode}-${o.run}` : ''].filter(Boolean).join('-')
  const meta: BootMeta = {
    mode,
    dataDir,
    format: o.format ?? 'tar',
    relaxedDurability: o.relaxedDurability ?? false,
  }
  // One leader per DATABASE, not per build: PGliteWorker's default id contains
  // the worker's hashed URL, so two deploys open in two tabs would elect two
  // leaders writing the same IndexedDB database.
  const id = dataDir ?? `pixa2-memory-${o.run ?? 'default'}`
  return o.transport === 'pgliteworker'
    ? pgliteWorkerBackend(meta, id, o.flush ?? true)
    : leaderBackend(meta, id, o.rpcImpl ?? 'pipeline')
}

function bootTimingsOf(worker: Worker) {
  return new Promise<{ persisted: boolean; timings: Record<string, number> }>((resolve) => {
    worker.addEventListener('message', (e: MessageEvent) => {
      if (e.data?.type === 'spike-boot') resolve(e.data)
    })
  })
}

// ---------------------------------------------------------------------------
// Transport 'leader'
// ---------------------------------------------------------------------------
function leaderBackend(meta: BootMeta, id: string, rpcImpl: 'pipeline' | 'transaction'): Backend {
  const worker = new LeaderWorkerScript()
  const bootTimings = bootTimingsOf(worker)
  const channel = `pixa-db:${id}`
  const chan = new BroadcastChannel(channel)
  type Pending = { msg: CallMsg | SqlMsg; resolve: (v: unknown) => void; reject: (e: unknown) => void; timer: ReturnType<typeof setTimeout> }
  const pending = new Map<string, Pending>()
  let leader = false

  chan.onmessage = (e: MessageEvent<RetMsg | { t: 'leader' }>) => {
    const m = e.data
    if (m?.t === 'ret') {
      const p = pending.get(m.id)
      if (!p) return // another tab's call, or an answer we already have
      pending.delete(m.id)
      clearTimeout(p.timer)
      if (m.ok) p.resolve(m.value)
      else p.reject(new RpcError(m.error.key, m.error.code, m.error.detail, m.error.retryable))
    } else if (m?.t === 'leader') {
      // A new leader knows nothing of calls sent to the old one (or sent
      // while there was none): send them again. Commands carry idempotency
      // keys, so one that did commit replays its stored result.
      for (const p of pending.values()) chan.postMessage(p.msg)
    }
  }
  worker.addEventListener('message', (e: MessageEvent) => {
    if (e.data?.t === 'leader-now') leader = true
  })
  worker.postMessage({ t: 'init', meta, channel, rpcImpl })

  const send = <T>(msg: CallMsg | SqlMsg) =>
    new Promise<T>((resolve, reject) => {
      // Safety net only; nothing is expected to take this long.
      const timer = setTimeout(() => {
        pending.delete(msg.id)
        reject(new RpcError('rpc.timeout', 'TIMEOUT', null, true))
      }, 60_000)
      pending.set(msg.id, { msg, resolve: resolve as (v: unknown) => void, reject, timer })
      chan.postMessage(msg)
    })
  const call = <T = Json>(name: string, params: Json, session: Session) =>
    send<T>({ t: 'call', id: crypto.randomUUID(), name, params, session })

  return {
    transport: 'leader',
    call,
    rpc: call,
    isLeader: () => leader,
    sql: (sql) => send({ t: 'sql', id: crypto.randomUUID(), sql }),
    meta,
    bootTimings,
    worker,
  }
}

// ---------------------------------------------------------------------------
// Transport 'pgliteworker'
// ---------------------------------------------------------------------------
async function pgliteWorkerBackend(meta: BootMeta, id: string, flush: boolean): Promise<Backend> {
  const worker = new PgliteWorkerScript()
  const bootTimings = bootTimingsOf(worker)
  const pg = await PGliteWorker.create(worker, {
    id,
    dataDir: meta.dataDir ? `idb://${meta.dataDir}` : undefined,
    meta,
  })
  const q = async (sql: string, params?: unknown[]) => ({
    rows: (await pg.query(sql, params)).rows as Record<string, unknown>[],
  })
  const catalog = await loadCatalog(q)
  // flush: persist the commit before resolving (see pgliteRunner).
  const rpc = createRpc(pgliteRunner(pg, { flush }), catalog)

  // PGliteWorker rejects a request in flight with LeaderChangedError when a new
  // leader announces itself, but (results/browser-*-pgliteworker.json, multitab):
  //   - a plain query() in flight never settled (requests sent while this tab
  //     is between leaders are not answered);
  //   - a transaction() that sat between two queries when the leader went away
  //     resolved OK: its remaining queries ran on the new leader, outside the
  //     transaction it had begun, and the part before the leader change was lost.
  // So the app must not wait for PGliteWorker to settle: fail any call in
  // flight when the leader changes, and retry with the same idempotency key
  // once reconnected.
  const watched = <T>(fn: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const off = pg.onLeaderChange(() => {
        off()
        reject(new RpcError('rpc.leader_changed', 'LEADER', null, true))
      })
      fn().then(resolve, reject).finally(off)
    })

  const call = async <T = Json>(name: string, params: Json, session: Session): Promise<T> => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await watched(() => rpc<T>(name, params, session))
      } catch (e) {
        const err = toRpcError(e)
        if (!err.retryable || attempt >= 3) throw err
        await pg.waitReady
      }
    }
  }
  return {
    transport: 'pgliteworker',
    call,
    rpc,
    isLeader: () => pg.isLeader,
    sql: async (sql) => (await pg.query(sql)).rows,
    meta,
    bootTimings,
    worker,
    pg,
    watched,
  }
}
