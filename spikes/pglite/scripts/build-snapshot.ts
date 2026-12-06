// Builds the demo database snapshot the browser boots from (plan 3.4).
//
//   npm run snapshot                                   # pinned PGlite -> web/generated
//   SPIKE_PGLITE_PKG=pglite-v04 npx tsx scripts/build-snapshot.ts --out web/generated-v046
//
// 1. fresh PGlite with 1 MB WAL segments (default 16 MB; IDBFS stores whole
//    files, so smaller segments mean less to rewrite per sync);
// 2. migrations (~52 KB with --pad 1), then the demo seed in ONE call;
// 3. trim and tune: drop template0/template1 (PGlite never runs CREATE
//    DATABASE), cap WAL growth (single-user Postgres only checkpoints when
//    WAL passes max_wal_size, 1 GB by default), shared_buffers 16MB (the
//    default 128MB is most of PGlite's wasm heap), CHECKPOINT;
// 4. dumpDataDir -> snapshot.tar (Vercel brotli-compresses application/x-tar)
//    and snapshot.tar.gz (for hosts that do not compress);
// 5. pglite.data.gz: Vercel does NOT compress application/octet-stream, so
//    the 6.3 MB fs bundle is shipped pre-gzipped and inflated in the worker;
// 6. manifest.json (hash -> IndexedDB name) + migrations.json (for the
//    "replay migrations instead" benchmark).
// Output is git-ignored: it is a build artifact, rebuilt from SQL.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { DEMO_SEED, MIGRATIONS, packageVersion, paddedMigrations, SNAPSHOT_TUNING as TUNING } from '../src/migrations.node.ts'

const args = process.argv.slice(2)
const arg = (name: string, def: string) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : def
}
const pkg = process.env.SPIKE_PGLITE_PKG ?? '@electric-sql/pglite'
const outDir = new URL(`../${arg('out', 'web/generated')}/`, import.meta.url)
const pad = Number(arg('pad', '1'))

const { PGlite } = (await import(pkg)) as typeof import('@electric-sql/pglite')
const version = packageVersion(pkg)
const migrations = [...MIGRATIONS, ...paddedMigrations(pad)]
const migrationBytes = migrations.reduce((s, m) => s + Buffer.byteLength(m.sql), 0)

// Identity of this database: engine + migrations + seed + tuning. It goes
// into the IndexedDB name, so any change gets a fresh database.
const h = createHash('sha256').update(`pglite@${version}\n`)
for (const m of migrations) h.update(`-- ${m.name}\n${m.sql}\n`)
h.update(DEMO_SEED).update(TUNING.join('\n'))
const hash = h.digest('hex').slice(0, 12)

const t0 = performance.now()
const db = await PGlite.create({ initDbStartParams: ['--wal-segsize=1'] })
const tInit = performance.now()
for (const m of migrations) await db.exec(m.sql)
const tMig = performance.now()
await db.exec(DEMO_SEED)
const tSeed = performance.now()
await db.exec(`alter database template1 is_template false`)
await db.exec(`drop database template1`)
await db.exec(`alter database template0 is_template false`)
await db.exec(`drop database template0`)
for (const s of TUNING) await db.exec(s)
await db.exec(`checkpoint`)
const stats = (
  await db.query<{ units: number; invoices: number }>(
    `select (select count(*)::int from app.device_units) as units, (select count(*)::int from app.invoices) as invoices`,
  )
).rows[0]
const tar = Buffer.from(await (await db.dumpDataDir('none')).arrayBuffer())
await db.close()
const tEnd = performance.now()

const gz = (b: Buffer) => gzipSync(b, { level: 9 })
const br = (b: Buffer) =>
  brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: b.length } })
const tgz = gz(tar)
const fsBundle = readFileSync(new URL(`../node_modules/${pkg}/dist/pglite.data`, import.meta.url))
const fsBundleGz = gz(fsBundle)

rmSync(outDir, { recursive: true, force: true })
mkdirSync(outDir, { recursive: true })
writeFileSync(new URL('snapshot.tar', outDir), tar)
writeFileSync(new URL('snapshot.tar.gz', outDir), tgz)
writeFileSync(new URL('pglite.data.gz', outDir), fsBundleGz)
writeFileSync(new URL('migrations.json', outDir), JSON.stringify({ migrations, seed: DEMO_SEED, tuning: TUNING }))
const manifest = {
  hash,
  dataDir: `pixa2-demo-${hash}`,
  pglite: `${pkg}@${version}`,
  bytes: {
    snapshot: { raw: tar.length, gzip9: tgz.length, brotli11: br(tar).length },
    fs_bundle: { raw: fsBundle.length, gzip9: fsBundleGz.length, brotli11: br(fsBundle).length },
  },
  migrations: { count: migrations.length, bytes: migrationBytes },
  seed: stats,
  build_ms: {
    initdb: Math.round(tInit - t0),
    migrations: Math.round(tMig - tInit),
    seed: Math.round(tSeed - tMig),
    trim_and_dump: Math.round(tEnd - tSeed),
  },
}
writeFileSync(new URL('manifest.json', outDir), JSON.stringify(manifest, null, 2) + '\n')
console.log(manifest)
