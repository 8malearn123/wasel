// Node numbers for the test harness (question 4).
//   npm run bench:node                         # pinned PGlite
//   SPIKE_PGLITE_PKG=pglite-v04 npm run bench:node
// Writes results/node-bench-<pkg>.json.
import { fork } from 'node:child_process'
import { writeFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir, cpus, totalmem } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { randomUUID } from 'node:crypto'
import { MIGRATIONS, packageVersion } from '../src/migrations.node.ts'
import { createPgliteRpc, createRpc, loadCatalog, pgliteRunner, type QueryFn, type Rpc, type Session } from '../src/rpc.ts'

const pkg = process.env.SPIKE_PGLITE_PKG ?? '@electric-sql/pglite'
const { PGlite } = (await import(pkg)) as typeof import('@electric-sql/pglite')
type DB = InstanceType<typeof PGlite>

const gc = () => (globalThis as { gc?: () => void }).gc?.()
const mb = (n: number) => Math.round((n / 1024 / 1024) * 10) / 10
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]
const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))]
const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d

async function time<T>(fn: () => Promise<T>): Promise<[T, number]> {
  const t = performance.now()
  const v = await fn()
  return [v, performance.now() - t]
}

function adminOf(db: DB): QueryFn {
  return async (sql, params) => ({ rows: (await db.query(sql, params)).rows as Record<string, unknown>[] })
}

/** A realistic slice of work: a shop, 2 branches, units, sales, reads. */
export async function workload(db: DB, rpc: Rpc, calls: number): Promise<{ sell: number[]; list: number[] }> {
  const uid = randomUUID()
  await db.query(`insert into auth.users (id, email) values ($1, $2)`, [uid, `${uid}@example.test`])
  const owner: Session = { claims: { sub: uid, role: 'authenticated' } }
  const shop = await rpc<{ shop_id: string; branches: { id: string }[] }>(
    'create_shop', { name: 'Bench', branches: [{ name: 'R', code: 'RUH' }, { name: 'J', code: 'JED' }] }, owner)
  const branch = shop.branches[0].id
  const sell: number[] = []
  const list: number[] = []
  for (let i = 0; i < calls / 2; i++) {
    const imei = `35${String(i).padStart(13, '0')}`
    const { unit_id } = await rpc<{ unit_id: string }>('receive_unit',
      { shop_id: shop.shop_id, branch_id: branch, model: 'iPhone', imei, price_halalas: 100_000 }, owner)
    let t = performance.now()
    await rpc('sell_unit', { shop_id: shop.shop_id, branch_id: branch, unit_id, idempotency_key: randomUUID() }, owner)
    sell.push(performance.now() - t)
    t = performance.now()
    await rpc('list_units', { shop_id: shop.shop_id, status: 'in_stock' }, owner)
    list.push(performance.now() - t)
  }
  return { sell, list }
}

// --- child mode: one simulated test worker -----------------------------------
if (process.argv[2] === '--child') {
  const tarPath = process.argv[3]
  const files = Number(process.argv[4])
  const t0 = performance.now()
  for (let f = 0; f < files; f++) {
    const db = await PGlite.create({ loadDataDir: new Blob([readFileSync(tarPath)], { type: 'application/x-tar' }) })
    const rpc = createRpc(pgliteRunner(db), await loadCatalog(adminOf(db)))
    await workload(db, rpc, 60)
    await db.close()
  }
  process.send!({ ms: performance.now() - t0, maxRssMb: mb(process.resourceUsage().maxRSS * 1024) })
  process.exit(0)
}

// --- main ---------------------------------------------------------------------
const out: Record<string, unknown> = {
  package: `${pkg}@${packageVersion(pkg)}`,
  node: process.version,
  machine: `${cpus()[0].model}, ${cpus().length} cores, ${mb(totalmem())} MB`,
}
console.log(out)

// 1. Cold create (runs initdb) and create + migrations.
const cold: number[] = []
const coldMig: number[] = []
for (let i = 0; i < 5; i++) {
  const [db, ms] = await time(() => PGlite.create())
  cold.push(ms)
  const [, mms] = await time(async () => { for (const m of MIGRATIONS) await db.exec(m.sql) })
  coldMig.push(ms + mms)
  await db.close()
}
out.cold_create_ms = round(median(cold))
out.cold_create_plus_migrations_ms = round(median(coldMig))

// 2. Template: build once, dump.
const template = await PGlite.create()
for (const m of MIGRATIONS) await template.exec(m.sql)
const [tar, dumpMs] = await time(() => template.dumpDataDir('none'))
const [tgz, dumpGzMs] = await time(() => template.dumpDataDir('gzip'))
out.template_dump = {
  tar_bytes: tar.size, tar_ms: round(dumpMs),
  tgz_bytes: tgz.size, tgz_ms: round(dumpGzMs),
}
const tarPath = join(tmpdir(), `pixa-bench-${process.pid}.tar`)
writeFileSync(tarPath, Buffer.from(await tar.arrayBuffer()))

// 3. Per-file copy: loadDataDir(tar) vs clone() of an in-memory template.
const load: number[] = []
for (let i = 0; i < 10; i++) {
  const blob = new Blob([readFileSync(tarPath)], { type: 'application/x-tar' })
  const [db, ms] = await time(() => PGlite.create({ loadDataDir: blob }))
  load.push(ms)
  await db.close()
}
out.load_from_tar_ms = round(median(load))
const loadGz: number[] = []
for (let i = 0; i < 5; i++) {
  const [db, ms] = await time(() => PGlite.create({ loadDataDir: tgz }))
  loadGz.push(ms)
  await db.close()
}
out.load_from_tgz_ms = round(median(loadGz))
if (typeof (template as { clone?: unknown }).clone === 'function') {
  const clones: number[] = []
  for (let i = 0; i < 10; i++) {
    const [db, ms] = await time(() => template.clone())
    clones.push(ms)
    await db.close()
  }
  out.clone_ms = round(median(clones))
}

// 4. Call latency in-process (no worker hop).
{
  const db = await PGlite.create({ loadDataDir: new Blob([readFileSync(tarPath)], { type: 'application/x-tar' }) })
  const catalog = await loadCatalog(adminOf(db))
  const viaTransaction = createRpc(pgliteRunner(db), catalog)
  const pipeline = createPgliteRpc(db, catalog)
  await workload(db, viaTransaction, 40) // warm-up
  const a = await workload(db, viaTransaction, 400)
  await workload(db, pipeline, 40)
  const b = await workload(db, pipeline, 400)
  const stats = (xs: number[]) => ({ p50: round(median(xs), 2), p95: round(pct(xs, 0.95), 2) })
  out.rpc_latency_ms = {
    sell_unit: stats(a.sell),
    list_units: stats(a.list),
    one_round_trip: { sell_unit: stats(b.sell), list_units: stats(b.list) },
  }
  await db.close()
}

// 5. Memory per instance (same process): 10 live instances from the template.
gc()
await new Promise((r) => setTimeout(r, 100))
const before = process.memoryUsage()
const live: DB[] = []
for (let i = 0; i < 10; i++) {
  live.push(await PGlite.create({ loadDataDir: new Blob([readFileSync(tarPath)], { type: 'application/x-tar' }) }))
}
gc()
await new Promise((r) => setTimeout(r, 100))
const after = process.memoryUsage()
const heap = (live[0] as unknown as { Module?: { HEAPU8?: { byteLength: number } } }).Module?.HEAPU8?.byteLength
out.memory_per_instance_mb = {
  rss: round(mb(after.rss - before.rss) / 10),
  array_buffers: round(mb(after.arrayBuffers - before.arrayBuffers) / 10),
  wasm_linear_memory: heap ? round(mb(heap)) : null,
}
for (const db of live) await db.close()
await template.close()

// 6. Parallel "test workers": 16 files of work spread over W processes.
const FILES = 16
const parallel: Record<string, unknown> = {}
for (const W of [1, 2, 4, 8]) {
  const per = FILES / W
  const t0 = performance.now()
  const results = await Promise.all(
    Array.from({ length: W }, () =>
      new Promise<{ ms: number; maxRssMb: number }>((resolve, reject) => {
        const child = fork(new URL(import.meta.url).pathname, ['--child', tarPath, String(per)], {
          execArgv: ['--import', 'tsx'],
          env: process.env,
        })
        child.on('message', (m) => resolve(m as { ms: number; maxRssMb: number }))
        child.on('error', reject)
      }),
    ),
  )
  parallel[`workers_${W}`] = {
    wall_ms: Math.round(performance.now() - t0),
    peak_rss_per_worker_mb: Math.max(...results.map((r) => r.maxRssMb)),
    peak_rss_total_mb: Math.round(results.reduce((s, r) => s + r.maxRssMb, 0)),
  }
  console.log(W, parallel[`workers_${W}`])
}
out.parallel_16_files = parallel
rmSync(tarPath, { force: true })

console.log(JSON.stringify(out, null, 2))
mkdirSync(new URL('../results/', import.meta.url), { recursive: true })
writeFileSync(
  new URL(`../results/node-bench-${pkg.replace('@electric-sql/', '')}.json`, import.meta.url),
  JSON.stringify(out, null, 2) + '\n',
)
