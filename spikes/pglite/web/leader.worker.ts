// Transport 2 (recommended): our own leader election, one message per call.
//
// Every tab starts this worker. Each worker asks for the same Web Lock; the
// one that gets it boots PGlite and becomes the leader until its tab goes
// away. Tabs talk to the leader over one BroadcastChannel:
//
//   tab    -> leader  { t: 'call', id, name, params, session }
//   leader -> tabs    { t: 'ret', id, ok, value | error }
//   leader -> tabs    { t: 'leader' }   "I am new: re-send what I have not answered"
//
// The leader runs rpc() in-process with createPgliteRpc() (one protocol round
// trip, one implicit transaction per call; flushed to IndexedDB after commands
// only), one call at a time. Compared with PGliteWorker this is 1 message
// instead of ~40 per call, 0 IndexedDB syncs per read and 1 per command
// instead of ~17, and nothing can hang when the leader goes away: a tab just
// re-sends its unanswered calls to the next leader, and idempotency keys make
// re-sent commands safe.
import type { PGlite } from '@electric-sql/pglite'
import { answerMemoryProbe, bootPglite, type BootMeta } from './boot.ts'
import {
  createPgliteRpc,
  createRpc,
  loadCatalog,
  pgliteRunner,
  toRpcError,
  type Json,
  type Rpc,
  type Session,
} from '../src/rpc.ts'

export type CallMsg = { t: 'call'; id: string; name: string; params: Json; session: Session }
/** Spike only: raw SQL on the leader (to keep it busy in the failover test). */
export type SqlMsg = { t: 'sql'; id: string; sql: string }
export type RetMsg =
  | { t: 'ret'; id: string; ok: true; value: unknown }
  | { t: 'ret'; id: string; ok: false; error: { key: string; code: string; detail: Json | null; retryable: boolean } }
export type InitMsg = {
  t: 'init'
  meta: BootMeta
  channel: string
  /** Spike only: 'transaction' = createRpc(pgliteRunner()), for comparison. */
  rpcImpl?: 'pipeline' | 'transaction'
}

let db: PGlite | undefined
answerMemoryProbe(() => db)

addEventListener('message', (e: MessageEvent) => {
  if (e.data?.t === 'init') void start(e.data as InitMsg)
})

async function start({ meta, channel, rpcImpl }: InitMsg) {
  const chan = new BroadcastChannel(channel)
  // Held until this worker dies (its tab closed or navigated away).
  await navigator.locks.request(`${channel}:leader`, async () => {
    const ready: Promise<{ rpc: Rpc; db: PGlite }> = (async () => {
      const r = await bootPglite(meta)
      db = r.db
      const q = async (sql: string, params?: unknown[]) => ({
        rows: (await r.db.query(sql, params)).rows as Record<string, unknown>[],
      })
      const catalog = await loadCatalog(q)
      const rpc =
        rpcImpl === 'transaction'
          ? createRpc(pgliteRunner(r.db, { flush: true }), catalog)
          : createPgliteRpc(r.db, catalog, { flush: true })
      postMessage({ type: 'spike-boot', persisted: r.persisted, timings: r.timings, variant: __SPIKE_VARIANT__ })
      return { rpc, db: r.db }
    })()

    // One call at a time; answers are kept for a while so that a call
    // re-sent after a leader change is not run twice by the same leader.
    let queue: Promise<unknown> = Promise.resolve()
    const answers = new Map<string, Promise<RetMsg>>()
    const run = (msg: CallMsg | SqlMsg): Promise<RetMsg> => {
      const p = queue.then(async (): Promise<RetMsg> => {
        try {
          const { rpc, db } = await ready
          const value = msg.t === 'call' ? await rpc(msg.name, msg.params, msg.session) : (await db.query(msg.sql)).rows
          return { t: 'ret', id: msg.id, ok: true, value }
        } catch (e) {
          const err = toRpcError(e)
          return { t: 'ret', id: msg.id, ok: false, error: { key: err.key, code: err.code, detail: err.detail, retryable: err.retryable } }
        }
      })
      queue = p
      return p
    }
    chan.onmessage = (e: MessageEvent<CallMsg | SqlMsg>) => {
      const msg = e.data
      if (msg?.t !== 'call' && msg?.t !== 'sql') return
      let answer = answers.get(msg.id)
      if (!answer) {
        answer = run(msg)
        answers.set(msg.id, answer)
        if (answers.size > 500) answers.delete(answers.keys().next().value!)
      }
      void answer.then((ret) => chan.postMessage(ret))
    }
    chan.postMessage({ t: 'leader' })
    postMessage({ t: 'leader-now' })
    await new Promise(() => {})
  })
}
