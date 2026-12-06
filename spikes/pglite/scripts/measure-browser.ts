// Browser numbers for the spike, in Chromium and WebKit (Playwright's WebKit
// stands in for Safari on iPad). Needs both web builds first:
//   npm run build:web && npm run build:web:v046
//
//   npx tsx scripts/measure-browser.ts [--variant v061|v046] [--browser chromium|webkit]
//        [--transport leader|pgliteworker] [--runs 3] [--only coldwarm|formats|latency|throttled|multitab|durability]
//
// Every scenario uses a fresh on-disk profile (launchPersistentContext), so
// "cold" means empty HTTP cache and empty IndexedDB, and "warm" really reads
// IndexedDB from disk. Served over HTTPS so both browsers negotiate brotli as
// they would on Vercel; the certificate is self-signed but its key is pinned
// in Chromium (so it counts as valid and the HTTP cache works).
// Writes results/browser-<variant>-<browser>-<transport>.json.
import { chromium, webkit, type BrowserContext, type BrowserType, type Page } from 'playwright'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { cpus, loadavg, tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { parseArgs } from 'node:util'
import { compressCached, serve, type ResponseLog } from './serve.ts'

const { values: args } = parseArgs({
  options: {
    variant: { type: 'string', multiple: true },
    browser: { type: 'string', multiple: true },
    transport: { type: 'string', multiple: true },
    runs: { type: 'string', default: '3' },
    only: { type: 'string', multiple: true },
  },
})
const VARIANTS = args.variant ?? ['v061', 'v046']
const BROWSERS = (args.browser ?? ['chromium', 'webkit']).map((n) => ({ chromium, webkit })[n as 'chromium' | 'webkit'])
const TRANSPORTS = args.transport ?? ['leader', 'pgliteworker']
const RUNS = Number(args.runs)
const ONLY = new Set(args.only ?? [])
const want = (name: string) => ONLY.size === 0 || ONLY.has(name)

const here = (p: string) => new URL(p, import.meta.url).pathname
const sleep = (t: number) => new Promise((r) => setTimeout(r, t))
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]
const MB = (b: number) => Math.round((b / 1e6) * 100) / 100

// ---------------------------------------------------------------------------
// Network log: what went over the wire, by asset kind
// ---------------------------------------------------------------------------
let wire: ResponseLog[] = []
function kind(path: string) {
  if (path === '/' || path.endsWith('.html')) return 'html'
  if (/\/pglite-[^/]+\.wasm$/.test(path)) return 'pglite.wasm'
  if (/\/initdb-[^/]+\.wasm$/.test(path)) return 'initdb.wasm'
  if (/\/pglite\.data-[^/]+\.gz$/.test(path)) return 'fs-bundle (pglite.data.gz)'
  if (/\/pglite-[^/]+\.data$/.test(path)) return 'fs-bundle raw (pglite.data)'
  if (/\/snapshot[^/]*\.(tar|gz)$/.test(path)) return 'snapshot'
  if (/\/migrations-[^/]+\.js$/.test(path)) return 'migrations (js)'
  if (path.endsWith('.js')) return 'app + worker js'
  return path
}
function summarizeWire(log: ResponseLog[]) {
  const by: Record<string, { bytes: number; encoding: string | null; requests: number }> = {}
  for (const r of log) {
    const k = kind(r.path)
    by[k] ??= { bytes: 0, encoding: r.encoding, requests: 0 }
    by[k].bytes += r.bytes
    by[k].requests++
  }
  return {
    total_bytes: log.reduce((a, r) => a + r.bytes, 0),
    requests: log.length,
    accept_encoding: log[0]?.acceptEncoding ?? null,
    by_kind: by,
  }
}

// ---------------------------------------------------------------------------
// Memory: resident set of every process of the running browser
// ---------------------------------------------------------------------------
function browserRssMB(name: string) {
  const marker = name === 'webkit' ? /ms-playwright\/webkit-/ : /ms-playwright\/chromium/
  const out = execFileSync('ps', ['-axo', 'rss=,command='], { encoding: 'utf8' })
  let kb = 0
  let n = 0
  for (const line of out.split('\n')) {
    const m = line.trim().match(/^(\d+)\s+(.*)$/)
    if (m && marker.test(m[2])) {
      kb += Number(m[1])
      n++
    }
  }
  return { rss_mb: Math.round(kb / 1024), processes: n }
}

// ---------------------------------------------------------------------------
// Browser plumbing
// ---------------------------------------------------------------------------
let chromiumArgs: string[] = []
interface Profile {
  dir: string
  ctx: BrowserContext
}
async function launch(bt: BrowserType, dir?: string): Promise<Profile> {
  const d = dir ?? mkdtempSync(join(tmpdir(), `pixa-spike-${bt.name()}-`))
  const ctx = await bt.launchPersistentContext(d, {
    ignoreHTTPSErrors: true,
    headless: true,
    args: bt.name() === 'chromium' ? chromiumArgs : [],
  })
  return { dir: d, ctx }
}
async function firstPage(ctx: BrowserContext) {
  return ctx.pages()[0] ?? (await ctx.newPage())
}
async function dispose(p: Profile) {
  await p.ctx.close().catch(() => {})
  rmSync(p.dir, { recursive: true, force: true })
}
const errors: string[] = []
function watch(page: Page, label: string) {
  page.on('pageerror', (e) => errors.push(`${label} pageerror: ${e.message}`))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`${label} console: ${m.text().slice(0, 300)}`)
  })
}

interface BootResult {
  error?: string
  isLeader: boolean
  ms_since_navigation: { script_start: number; backend_module: number; backend_created: number; first_rpc_done: number }
}
/** Navigate and wait until the first rpc() returned. */
async function open(page: Page, url: string) {
  wire = []
  const t0 = Date.now()
  await page.goto(url)
  const boot = (await page.evaluate(() => window.spikeBoot)) as BootResult
  if (boot.error) throw new Error(`boot failed: ${boot.error}`)
  const worker = (await page.evaluate(() => window.spike.workerBoot())) as {
    persisted: boolean
    timings: Record<string, number>
  } | null
  await sleep(50) // let the last responses be logged
  return {
    ready_ms: boot.ms_since_navigation.first_rpc_done,
    wall_ms: Date.now() - t0,
    boot,
    worker: worker && { persisted: worker.persisted, steps_ms: steps(worker.timings) },
    wire: summarizeWire(wire),
  }
}
/** Worker timestamps -> duration of each step. */
function steps(t: Record<string, number>) {
  const keys = Object.keys(t)
  const out: Record<string, number> = {}
  for (let i = 1; i < keys.length; i++) out[keys[i]] = t[keys[i]] - t[keys[i - 1]]
  out.total = t[keys[keys.length - 1]] - t[keys[0]]
  return out
}

// ---------------------------------------------------------------------------
// Scenarios
// ---------------------------------------------------------------------------
type Url = (q: string) => string

/** Cold first visit, warm reload (same browser), warm relaunch (new browser process, same profile). */
async function coldWarm(bt: BrowserType, url: Url, run: number) {
  const prof = await launch(bt)
  try {
    const page = await firstPage(prof.ctx)
    watch(page, `${bt.name()} cold`)
    await page.goto('about:blank')
    await sleep(300)
    const base = browserRssMB(bt.name())
    const cold = await open(page, url(`run=cw${run}`))
    const afterBoot = browserRssMB(bt.name())
    const heap = await page.evaluate(() => window.spike.wasmHeap())

    wire = []
    const t0 = Date.now()
    await page.reload()
    const reloadBoot = (await page.evaluate(() => window.spikeBoot)) as BootResult
    const reloadWorker = await page.evaluate(() => window.spike.workerBoot())
    await sleep(50)
    const warmReload = {
      ready_ms: reloadBoot.ms_since_navigation.first_rpc_done,
      wall_ms: Date.now() - t0,
      worker: reloadWorker && { persisted: reloadWorker.persisted, steps_ms: steps(reloadWorker.timings) },
      wire: summarizeWire(wire),
    }
    await prof.ctx.close()

    const again = await launch(bt, prof.dir)
    prof.ctx = again.ctx
    const page2 = await firstPage(again.ctx)
    watch(page2, `${bt.name()} relaunch`)
    const warmRelaunch = await open(page2, url(`run=cw${run}`))

    let latency: unknown
    let memory: unknown
    if (run === 0) {
      latency = await page2.evaluate(() => window.spike.bench(40))
      memory = {
        browser_rss_blank_page_mb: base.rss_mb,
        browser_rss_after_cold_boot_mb: afterBoot.rss_mb,
        delta_mb: afterBoot.rss_mb - base.rss_mb,
        browser_rss_after_bench_mb: browserRssMB(bt.name()).rss_mb,
        processes: afterBoot.processes,
        wasm_heap_mb: heap === null ? null : MB(heap),
      }
    }
    return { cold, warm_reload: warmReload, warm_relaunch: warmRelaunch, latency_idb: latency, memory }
  } finally {
    await dispose(prof)
  }
}

/** One cold boot with extra URL params (format, mode, persist...), optional bench. */
async function coldOnce(bt: BrowserType, url: Url, q: string, bench = 0) {
  const prof = await launch(bt)
  try {
    const page = await firstPage(prof.ctx)
    watch(page, `${bt.name()} ${q}`)
    const r = await open(page, url(q))
    const latency = bench ? await page.evaluate((n) => window.spike.bench(n), bench) : undefined
    const heap = bench ? await page.evaluate(() => window.spike.wasmHeap()) : undefined
    return { ...r, latency, wasm_heap_mb: heap == null ? undefined : MB(heap) }
  } finally {
    await dispose(prof)
  }
}

/** Two (then more) tabs on one database: election, follower calls, leader loss. */
async function multiTab(bt: BrowserType, url: Url, pgw: boolean) {
  const prof = await launch(bt)
  const out: Record<string, unknown> = {}
  const u = url('run=mt')
  const tab = async (label: string) => {
    const p = await prof.ctx.newPage()
    watch(p, label)
    await open(p, u)
    return p
  }
  // invoiceCount(), or { hung: true } if the tab cannot get an answer any more.
  const probe = (p: Page) =>
    p.evaluate(() =>
      Promise.race([
        window.spike.invoiceCount().then((n) => ({ ok: true, n })),
        new Promise((r) => setTimeout(() => r({ hung: true }), 5000)),
      ]),
    )
  try {
    const a = await firstPage(prof.ctx)
    watch(a, 'A')
    const bootA = await open(a, u)
    const b = await prof.ctx.newPage()
    watch(b, 'B')
    const bootB = await open(b, u)
    out.election = {
      a_is_leader: await a.evaluate(() => window.spike.isLeader()),
      b_is_leader: await b.evaluate(() => window.spike.isLeader()),
      a_ready_ms: bootA.ready_ms,
      b_ready_ms_as_follower: bootB.ready_ms,
      b_downloaded_bytes: bootB.wire.total_bytes,
    }
    out.latency_follower = await b.evaluate(() => window.spike.bench(20))
    out.latency_leader = await a.evaluate(() => window.spike.bench(20))

    // 1. A follower's command queued behind a busy leader; the leader tab closes.
    {
      const unit = await b.evaluate(() => window.spike.newUnit())
      const p = { ...unit, idempotency_key: randomUUID() }
      const before = await b.evaluate(() => window.spike.invoiceCount())
      void a.evaluate(() => window.spike.busy(60_000_000)).catch(() => null)
      await sleep(150)
      const inflight = b.evaluate((p) => window.spike.sellOnce(p, 10_000), p)
      await sleep(150)
      const tClose = Date.now()
      await a.close()
      const result = await inflight
      const tSettled = Date.now()
      const leader = await b.evaluate(() => window.spike.waitLeader(15_000))
      const tLeader = Date.now()
      const again = await b.evaluate((p) => window.spike.sellWithRetry(p), p)
      out.inflight_command = {
        first_attempt: result,
        settled_after_close_ms: tSettled - tClose,
        b_became_leader: leader.isLeader,
        b_leader_after_close_ms: tLeader - tClose,
        again_same_key: again,
        invoices_before: before,
        invoices_after: await b.evaluate(() => window.spike.invoiceCount()),
        unit_status: await b.evaluate((id) => window.spike.unitStatus(id), unit.unit_id),
      }
    }

    if (pgw) {
      // 2. A transaction still open when the leader goes away, raw and behind
      // the app's watchdog. The head sets a transaction-local setting and the
      // tail reads it back (txAcrossFailover in web/main.ts). One at a time:
      // the leader runs transactions from different tabs one after another,
      // so a second one would only start after the first had finished.
      const leaderOf = async (pages: Page[]) => {
        for (const p of pages) if (await p.evaluate(() => window.spike.isLeader())) return p
        return null
      }
      const openTx = async (subject: Page, leaderTab: Page, watched: boolean) => {
        const run = watched
          ? subject.evaluate(() => window.spike.txAcrossFailoverWatched(4000, 12_000))
          : subject.evaluate(() => window.spike.txAcrossFailover(4000, 12_000))
        await subject.waitForFunction(() => window.spikeInTx === 'open', null, { timeout: 5000 })
        const state = await subject.evaluate(() => window.spikeInTx)
        await leaderTab.close()
        const r = await run
        await sleep(1000)
        return { state_when_leader_closed: state, ...r, subject_became_leader: await subject.evaluate(() => window.spike.isLeader()) }
      }
      const c = await tab('C')
      const d = await tab('D')
      const rawR = await openTx(c, b, false)
      const lead2 = (await leaderOf([c, d]))!
      const other = lead2 === c ? d : c
      const guardedR = await openTx(other, lead2, true)
      out.open_transaction = {
        raw_pgliteworker_transaction: rawR,
        with_app_watchdog: guardedR,
        call_after: await probe(other),
      }

      // 3. A plain query() in flight on the leader when it goes away.
      const follower = await tab('E')
      const inflight = follower.evaluate(() => window.spike.queryAcrossFailover(80_000_000, 8000))
      await sleep(300)
      await other.close()
      out.inflight_query = { raw_query: await inflight, call_after: await probe(follower) }

      // 4. The app's call() (watchdog + retry) through the same kind of failover.
      const e = await tab('F')
      const unit = await e.evaluate(() => window.spike.newUnit())
      const p = { ...unit, idempotency_key: randomUUID() }
      const before = await e.evaluate(() => window.spike.invoiceCount())
      void follower.evaluate(() => window.spike.busy(60_000_000)).catch(() => null)
      await sleep(150)
      const call = e.evaluate((p) => window.spike.sellWithRetry(p, 15_000), p)
      await sleep(150)
      const tClose = Date.now()
      await follower.close()
      const r4 = await call
      out.app_call_through_failover = {
        result: r4,
        settled_after_close_ms: Date.now() - tClose,
        invoices_before: before,
        invoices_after: await e.evaluate(() => window.spike.invoiceCount()),
        unit_status: await e.evaluate((id) => window.spike.unitStatus(id), unit.unit_id),
      }
    } else {
      // 2'. A long query in flight on the leader when it goes away: re-sent to the next one.
      const c = await tab('C')
      const inflight = c.evaluate(() => window.spike.queryAcrossFailover(30_000_000, 15_000))
      await sleep(300)
      const tClose = Date.now()
      await b.close()
      out.inflight_query = { result: await inflight, settled_after_close_ms: Date.now() - tClose, call_after: await probe(c) }

      // 3'. The leader goes away while two followers have commands queued.
      const d = await tab('D')
      const e = await tab('E')
      const unitD = await d.evaluate(() => window.spike.newUnit())
      const unitE = await e.evaluate(() => window.spike.newUnit())
      const pD = { ...unitD, idempotency_key: randomUUID() }
      const pE = { ...unitE, idempotency_key: randomUUID() }
      const before = await d.evaluate(() => window.spike.invoiceCount())
      void c.evaluate(() => window.spike.busy(60_000_000)).catch(() => null)
      await sleep(150)
      const callD = d.evaluate((p) => window.spike.sellWithRetry(p, 15_000), pD)
      const callE = e.evaluate((p) => window.spike.sellWithRetry(p, 15_000), pE)
      await sleep(150)
      const tClose2 = Date.now()
      await c.close()
      const [rD, rE] = await Promise.all([callD, callE])
      const settled = Date.now() - tClose2
      out.two_followers_through_failover = {
        d: rD,
        e: rE,
        settled_after_close_ms: settled,
        new_leader: (await d.evaluate(() => window.spike.isLeader())) ? 'D' : (await e.evaluate(() => window.spike.isLeader())) ? 'E' : 'none',
        invoices_before: before,
        invoices_after: await d.evaluate(() => window.spike.invoiceCount()),
        d_again_from_e_same_key: await e.evaluate((p) => window.spike.sellWithRetry(p), pD),
      }
    }
    return out
  } catch (err) {
    out.error = String(err)
    return out
  } finally {
    await dispose(prof)
  }
}

/** Sell, close the tab at once, reopen: is the sale still there? */
async function durability(bt: BrowserType, url: Url, relaxed: boolean, tries: number) {
  const results: { sold_after_reopen: boolean; call_ms: number }[] = []
  for (let i = 0; i < tries; i++) {
    const prof = await launch(bt)
    try {
      const q = `run=dur${i}${relaxed ? '&relaxed=1' : ''}`
      const page = await firstPage(prof.ctx)
      await open(page, url(q))
      const unit = await page.evaluate(() => window.spike.newUnit())
      const r = await page.evaluate((p) => window.spike.sellOnce(p), { ...unit, idempotency_key: randomUUID() })
      await page.close() // right after the call resolved: no unload handlers, no grace
      const page2 = await prof.ctx.newPage()
      await open(page2, url(q))
      const status = await page2.evaluate((id) => window.spike.unitStatus(id), unit.unit_id)
      results.push({ sold_after_reopen: status === 'sold', call_ms: r.ms })
    } finally {
      await dispose(prof)
    }
  }
  return { relaxed_durability: relaxed, tries, lost: results.filter((r) => !r.sold_after_reopen).length, results }
}

// ---------------------------------------------------------------------------
// Static sizes of the build (raw / gzip -9 / brotli -11)
// ---------------------------------------------------------------------------
function staticSizes(root: string) {
  const files = [join(root, 'index.html'), ...readdirSync(join(root, 'assets')).map((f) => join(root, 'assets', f))]
  const cache = join(root, '..', '.compressed-cache')
  return files.map((f) => {
    const body = readFileSync(f)
    return {
      file: f.slice(root.length + 1),
      kind: kind(`/${f.slice(root.length + 1)}`),
      raw: statSync(f).size,
      gzip: compressCached(body, 'gzip', cache).length,
      brotli: compressCached(body, 'br', cache).length,
    }
  })
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
for (const variant of VARIANTS) {
  const root = here(`../dist-web/${variant}`)
  const manifest = JSON.parse(readFileSync(here(`../web/${variant === 'v046' ? 'generated-v046' : 'generated'}/manifest.json`), 'utf8'))
  console.log(`[${variant}] static sizes (the first run compresses with brotli -11, slow)...`)
  const sizes = staticSizes(root)
  const server = await serve({ root, https: true, onResponse: (r) => wire.push(r) })
  // ~20 Mbit/s: a decent shop Wi-Fi / 4G link.
  const slow = await serve({ root, https: true, bytesPerSecond: 2_500_000, onResponse: (r) => wire.push(r) })
  chromiumArgs = [`--ignore-certificate-errors-spki-list=${server.spki}`]

  for (const bt of BROWSERS) {
    const probeBrowser = await bt.launch()
    const version = probeBrowser.version()
    await probeBrowser.close()
    for (const transport of TRANSPORTS) {
      const name = bt.name()
      const t0 = Date.now()
      errors.length = 0
      const url: Url = (q) => `${server.url}?transport=${transport}&${q}`
      const slowUrl: Url = (q) => `${slow.url}?transport=${transport}&${q}`
      const pgw = transport === 'pgliteworker'
      const out: Record<string, unknown> = {
        variant,
        pglite: manifest.pglite,
        browser: name,
        browser_version: version,
        transport,
        date: new Date().toISOString(),
        runs: RUNS,
        // This Mac is shared: other jobs (video renders, antivirus) skew timings.
        machine: { cpus: cpus().length, model: cpus()[0]?.model, load_average_at_start: loadavg().map((x) => Math.round(x * 10) / 10) },
      }
      const log = (s: string) => console.log(`[${variant} ${name} ${transport}] ${s} (${Math.round((Date.now() - t0) / 1000)} s)`)

      if (want('coldwarm')) {
        const runs = []
        for (let i = 0; i < RUNS; i++) runs.push(await coldWarm(bt, url, i))
        out.cold_warm = {
          cold_ready_ms_median: median(runs.map((r) => r.cold.ready_ms)),
          warm_reload_ready_ms_median: median(runs.map((r) => r.warm_reload.ready_ms)),
          warm_relaunch_ready_ms_median: median(runs.map((r) => r.warm_relaunch.ready_ms)),
          cold_wire: runs[0].cold.wire,
          warm_reload_wire: runs[0].warm_reload.wire,
          warm_relaunch_wire: runs[0].warm_relaunch.wire,
          latency_idb: runs[0].latency_idb,
          memory: runs[0].memory,
          runs,
        }
        log('cold/warm done')
      }
      if (want('formats')) {
        const tgz = []
        const migrate = []
        const memory = []
        for (let i = 0; i < RUNS; i++) {
          tgz.push(await coldOnce(bt, url, `run=tgz${i}&format=tgz`))
          migrate.push(await coldOnce(bt, url, `run=mig${i}&mode=migrate`))
          memory.push(await coldOnce(bt, url, `run=mem${i}&persist=0`, i === 0 ? 40 : 0))
        }
        out.boot_variants = {
          snapshot_tgz_ready_ms_median: median(tgz.map((r) => r.ready_ms)),
          migrate_ready_ms_median: median(migrate.map((r) => r.ready_ms)),
          memory_only_ready_ms_median: median(memory.map((r) => r.ready_ms)),
          latency_memory_only: memory[0].latency,
          wasm_heap_mb_memory_only: memory[0].wasm_heap_mb,
          tgz,
          migrate,
          memory,
        }
        log('boot variants done')
      }
      if (want('latency')) {
        out.latency_variants = {
          idb_relaxed_durability: (await coldOnce(bt, url, 'run=lat-relaxed&relaxed=1', 40)).latency,
          ...(pgw
            ? { idb_strict_without_extra_flush: (await coldOnce(bt, url, 'run=lat-noflush&flush=0', 40)).latency }
            : { idb_strict_rpc_via_transaction: (await coldOnce(bt, url, 'run=lat-tx&rpc=transaction', 40)).latency }),
        }
        log('latency variants done')
      }
      if (want('throttled')) {
        const r = await coldOnce(bt, slowUrl, 'run=slow')
        out.throttled_20mbit = { ready_ms: r.ready_ms, wire: r.wire, worker: r.worker }
        log('throttled done')
      }
      if (want('multitab')) {
        out.multitab = await multiTab(bt, url, pgw)
        log('multi-tab done')
      }
      if (want('durability')) {
        out.durability = [await durability(bt, url, false, 3), await durability(bt, url, true, 3)]
        log('durability done')
      }
      ;(out.machine as Record<string, unknown>).load_average_at_end = loadavg().map((x) => Math.round(x * 10) / 10)
      out.static_sizes = sizes
      out.errors = [...errors]
      const suffix = ONLY.size ? `-${[...ONLY].join('-')}` : ''
      const file = here(`../results/browser-${variant}-${name}-${transport}${suffix}.json`)
      writeFileSync(file, JSON.stringify(out, null, 2) + '\n')
      log(`wrote ${file.slice(file.indexOf('results/'))}`)
    }
  }
  await server.close()
  await slow.close()
}
