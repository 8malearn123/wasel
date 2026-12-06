// Spike harness page. Playwright drives it through window.spike.
// URL params: transport=leader|pgliteworker, mode=snapshot|migrate, run=<id>,
//             persist=0|1, format=tar|tgz, relaxed=0|1, flush=0|1, autoboot=0|1
import type { Backend, Transport } from './backend.ts'
import type { Json, Session } from '../src/rpc.ts'

const params = new URLSearchParams(location.search)
const status = document.getElementById('status')!
const out = document.getElementById('out')!

const OWNER: Session = {
  claims: { sub: '00000000-0000-4000-8000-00000000d3e0', role: 'authenticated' },
}

type Shop = { shop_id: string; branches: { id: string; code: string }[] }
let backend: Backend | undefined
let shop: Shop | undefined

const ms = (t: number) => Math.round(t * 100) / 100
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]
const p95 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * 0.95))]
const sleep = (t: number) => new Promise((r) => setTimeout(r, t))

let imeiSeq = 0
const tabSalt = Math.floor(Math.random() * 90) + 10
const imei = () => `8${tabSalt}${String(Date.now() % 1e8).padStart(8, '0')}${String(++imeiSeq % 1e4).padStart(4, '0')}`

function describe(e: unknown) {
  const err = e as { key?: string; message?: string; retryable?: boolean; cause?: { message?: string } }
  return { key: err.key ?? null, retryable: err.retryable ?? null, message: err.cause?.message ?? err.message ?? String(e) }
}

/** Resolve with the outcome, or { hung: true } if the promise does not settle in time. */
async function settle<T>(p: Promise<T>, timeoutMs: number) {
  const t0 = performance.now()
  const r = await Promise.race([
    p.then(
      (value) => ({ ok: true as const, value }),
      (e) => ({ ok: false as const, error: describe(e) }),
    ),
    sleep(timeoutMs).then(() => ({ hung: true as const })),
  ])
  return { ...r, ms: ms(performance.now() - t0) }
}

type TxLike = { query: <R>(sql: string) => Promise<{ rows: R[] }> }
/**
 * Body of the open-transaction probe (PGliteWorker only), see txAcrossFailover.
 * The head sets a transaction-local setting and takes a transaction id; the
 * tail, after the hold, reads both back. Same transaction = head_visible and
 * same_xid; otherwise the head's work is gone and the tail ran on its own.
 */
const txProbe = (holdMs: number) => async (tx: TxLike) => {
  window.spikeInTx = 'starting'
  const head = await tx.query<{ xid: string }>(
    `select set_config('spike.head', 'yes', true), pg_current_xact_id()::text as xid`,
  )
  window.spikeInTx = 'open'
  await sleep(holdMs)
  const tail = await tx.query<{ head_visible: boolean; xid: string | null }>(
    `select coalesce(current_setting('spike.head', true), '') = 'yes' as head_visible,
            pg_current_xact_id_if_assigned()::text as xid`,
  )
  window.spikeInTx = 'done'
  const headXid = head.rows[0].xid
  const tailXid = tail.rows[0].xid
  return { head_visible: tail.rows[0].head_visible, same_xid: tailXid === headXid, head_xid: headXid, tail_xid: tailXid }
}

const spike = {
  variant: __SPIKE_VARIANT__,
  async boot() {
    const t0 = performance.now()
    // Dynamic import: in the app, PGlite is loaded only when the demo starts.
    const { bootBackend } = await import('./backend.ts')
    const tImport = performance.now()
    backend = await bootBackend({
      transport: (params.get('transport') as Transport) ?? 'leader',
      mode: (params.get('mode') as 'snapshot' | 'migrate') ?? 'snapshot',
      run: params.get('run') ?? undefined,
      persist: params.get('persist') !== '0',
      format: (params.get('format') as 'tar' | 'tgz') ?? 'tar',
      relaxedDurability: params.get('relaxed') === '1',
      flush: params.get('flush') !== '0',
      rpcImpl: params.get('rpc') === 'transaction' ? 'transaction' : 'pipeline',
    })
    const tWorker = performance.now()
    const shops = await backend.call<Shop[]>('my_shops', {}, OWNER)
    shop = shops[0]
    const tReady = performance.now()
    const result = {
      variant: __SPIKE_VARIANT__,
      transport: backend.transport,
      isLeader: backend.isLeader(),
      // performance.now() is measured from navigation start.
      ms_since_navigation: { script_start: ms(t0), backend_module: ms(tImport), backend_created: ms(tWorker), first_rpc_done: ms(tReady) },
      boot_ms: ms(tReady - t0),
      dataDir: backend.meta.dataDir,
    }
    status.textContent = `ready in ${Math.round(tReady)} ms (${backend.transport}, leader: ${backend.isLeader()})`
    out.textContent = JSON.stringify(result, null, 2)
    return result
  },
  async workerBoot() {
    // Only the leader's worker reports; a follower never runs init().
    return backend!.isLeader() ? await backend!.bootTimings : null
  },
  isLeader: () => backend!.isLeader(),
  async waitLeader(timeoutMs = 15_000) {
    const t0 = performance.now()
    while (!backend!.isLeader() && performance.now() - t0 < timeoutMs) await sleep(5)
    return { isLeader: backend!.isLeader(), ms: ms(performance.now() - t0) }
  },
  async call(name: string, p: Json) {
    return await backend!.call(name, p, OWNER)
  },
  /** Latency of typical calls through the worker (and the leader, if this tab follows). */
  async bench(n = 50) {
    const b = backend!
    const s = shop!
    const branch = s.branches[0].id
    const t = { receive_unit: [] as number[], sell_unit: [] as number[], list_units: [] as number[], my_shops: [] as number[] }
    for (let i = 0; i < n; i++) {
      let t0 = performance.now()
      const { unit_id } = await b.call<{ unit_id: string }>('receive_unit', { shop_id: s.shop_id, branch_id: branch, model: 'Bench phone', imei: imei(), price_halalas: 99_900 }, OWNER)
      t.receive_unit.push(performance.now() - t0)
      t0 = performance.now()
      await b.call('sell_unit', { shop_id: s.shop_id, branch_id: branch, unit_id, idempotency_key: crypto.randomUUID() }, OWNER)
      t.sell_unit.push(performance.now() - t0)
      t0 = performance.now()
      await b.call('list_units', { shop_id: s.shop_id, status: 'in_stock' }, OWNER)
      t.list_units.push(performance.now() - t0)
      t0 = performance.now()
      await b.call('my_shops', {}, OWNER)
      t.my_shops.push(performance.now() - t0)
    }
    return Object.fromEntries(Object.entries(t).map(([k, v]) => [k, { p50: ms(median(v)), p95: ms(p95(v)) }]))
  },
  async newUnit() {
    const s = shop!
    const r = await backend!.call<{ unit_id: string }>('receive_unit', { shop_id: s.shop_id, branch_id: s.branches[0].id, model: 'Tab test', imei: imei(), price_halalas: 50_000 }, OWNER)
    return { unit_id: r.unit_id, shop_id: s.shop_id, branch_id: s.branches[0].id }
  },
  /** One attempt through PGliteWorker, no watchdog: what an in-flight call sees on leader change. */
  sellOnce(p: Json, timeoutMs = 10_000) {
    return settle(backend!.rpc('sell_unit', p, OWNER), timeoutMs)
  },
  /** The app's call(): watchdog + retry with the same idempotency key. */
  sellWithRetry(p: Json, timeoutMs = 15_000) {
    return settle(backend!.call('sell_unit', p, OWNER), timeoutMs)
  },
  /**
   * A raw PGliteWorker transaction that is still open when the test closes the
   * leader tab (see txProbe). window.spikeInTx: 'open' during the hold, then 'done'.
   */
  txAcrossFailover(holdMs = 4000, timeoutMs = 12_000) {
    return settle(backend!.pg!.transaction(txProbe(holdMs)), timeoutMs)
  },
  /** The same transaction behind the app's leader-change watchdog. */
  txAcrossFailoverWatched(holdMs = 4000, timeoutMs = 12_000) {
    return settle(backend!.watched!(() => backend!.pg!.transaction(txProbe(holdMs))), timeoutMs)
  },
  /** A raw query in flight on the leader when it goes away (no watchdog for PGliteWorker). */
  queryAcrossFailover(n = 40_000_000, timeoutMs = 10_000) {
    return settle(backend!.sql(`select count(*) from generate_series(1, ${Number(n)})`), timeoutMs)
  },
  /** Keep the leader busy (CPU-bound, ~1-3 s) so a follower's call queues behind it. */
  async busy(n = 30_000_000) {
    const t0 = performance.now()
    try {
      await backend!.sql(`select count(*) from generate_series(1, ${Number(n)})`)
    } catch {
      // the tab may be closing
    }
    return ms(performance.now() - t0)
  },
  async unitStatus(unitId: string) {
    const r = await backend!.call<{ id: string; status: string }[]>('list_units', { shop_id: shop!.shop_id }, OWNER)
    return r.find((u) => u.id === unitId)?.status ?? null
  },
  async invoiceCount() {
    const inv = await backend!.call<unknown[]>('list_invoices', { shop_id: shop!.shop_id }, OWNER)
    return inv.length
  },
  async wasmHeap(): Promise<number | null> {
    const w = backend!.worker
    return await new Promise((resolve) => {
      const on = (e: MessageEvent) => {
        if (e.data?.type === 'spike-mem-result') {
          w.removeEventListener('message', on)
          resolve(e.data.wasmHeapBytes)
        }
      }
      w.addEventListener('message', on)
      w.postMessage({ type: 'spike-mem' })
      setTimeout(() => resolve(null), 2000)
    })
  },
}

declare global {
  interface Window {
    spike: typeof spike
    spikeBoot?: Promise<unknown>
    spikeInTx?: 'starting' | 'open' | 'done'
  }
}
window.spike = spike

if (params.get('autoboot') !== '0') {
  window.spikeBoot = spike.boot().catch((e) => {
    status.textContent = `boot failed: ${String(e)}`
    console.error(e)
    return { error: String(e) }
  })
}
