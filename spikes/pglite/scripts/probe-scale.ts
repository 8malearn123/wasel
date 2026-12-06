// How the demo snapshot grows with the amount of demo data (question 6,
// limits). Builds the snapshot like build-snapshot.ts, with the seed's
// "4 units a day" scaled up, and reports its size and Node load time.
//   npx tsx scripts/probe-scale.ts [scales, default 1,10,25]
// Writes results/scale-<pkg>.json.
import { mkdirSync, writeFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'
import { DEMO_SEED, MIGRATIONS, packageVersion, paddedMigrations, SNAPSHOT_TUNING } from '../src/migrations.node.ts'

const pkg = process.env.SPIKE_PGLITE_PKG ?? '@electric-sql/pglite'
const { PGlite } = (await import(pkg)) as typeof import('@electric-sql/pglite')
const scales = (process.argv[2] ?? '1,10,25').split(',').map(Number)
const MB = (n: number) => Math.round((n / 1e6) * 100) / 100
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]

/** The demo seed with k times as many units per day (half of them sold). */
function scaledSeed(k: number): string {
  const seed = DEMO_SEED.replace('for i in 1..4 loop', `for i in 1..${4 * k} loop`)
    .replace(/\]\)\[i\]/g, '])[1 + (i - 1) % 4]')
    .replace('(d * 10 + i)', '(d * 10000 + i)')
    .replace('if i <= 2 then', 'if i % 2 = 1 then')
  if (k > 1 && seed === DEMO_SEED) throw new Error('seed template changed: update scaledSeed()')
  return seed
}

const out: Record<string, unknown>[] = []
for (const k of scales) {
  const db = await PGlite.create({ initDbStartParams: ['--wal-segsize=1'] })
  for (const m of [...MIGRATIONS, ...paddedMigrations(1)]) await db.exec(m.sql)
  let t = performance.now()
  await db.exec(scaledSeed(k))
  const seedMs = performance.now() - t
  await db.exec(`alter database template1 is_template false`)
  await db.exec(`drop database template1`)
  await db.exec(`alter database template0 is_template false`)
  await db.exec(`drop database template0`)
  for (const s of SNAPSHOT_TUNING) await db.exec(s)
  await db.exec(`checkpoint`)
  const rows = (
    await db.query<{ units: number; invoices: number; db_bytes: number }>(
      `select (select count(*)::int from app.device_units) as units,
              (select count(*)::int from app.invoices) as invoices,
              pg_database_size(current_database())::int as db_bytes`,
    )
  ).rows[0]
  const tar = Buffer.from(await (await db.dumpDataDir('none')).arrayBuffer())
  await db.close()

  const loads: number[] = []
  for (let i = 0; i < 3; i++) {
    t = performance.now()
    const copy = await PGlite.create({ loadDataDir: new Blob([tar], { type: 'application/x-tar' }) })
    loads.push(performance.now() - t)
    await copy.close()
  }
  const br = brotliCompressSync(tar, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: tar.length },
  })
  const row = {
    scale: k,
    units: rows.units,
    invoices: rows.invoices,
    database_mb: MB(rows.db_bytes),
    seed_ms: Math.round(seedMs),
    snapshot_tar_mb: MB(tar.length),
    snapshot_gzip9_mb: MB(gzipSync(tar, { level: 9 }).length),
    snapshot_brotli11_mb: MB(br.length),
    node_load_ms_median: Math.round(median(loads)),
  }
  console.log(row)
  out.push(row)
}
mkdirSync(new URL('../results/', import.meta.url), { recursive: true })
writeFileSync(
  new URL(`../results/scale-${pkg.replace('@electric-sql/', '')}.json`, import.meta.url),
  JSON.stringify({ package: `${pkg}@${packageVersion(pkg)}`, rows: out }, null, 2) + '\n',
)
