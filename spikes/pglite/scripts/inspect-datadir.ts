// What is inside a freshly migrated PGlite data dir, and what trimming
// does to the snapshot size. Prints one row per variant.
//   npx tsx scripts/inspect-datadir.ts
import { gzipSync, brotliCompressSync, constants } from 'node:zlib'
import { MIGRATIONS } from '../src/migrations.node.ts'

const pkg = process.env.SPIKE_PGLITE_PKG ?? '@electric-sql/pglite'
const { PGlite } = (await import(pkg)) as typeof import('@electric-sql/pglite')

async function variant(name: string, initDbStartParams: string[], trim: boolean) {
  const db = await PGlite.create({ initDbStartParams })
  for (const m of MIGRATIONS) await db.exec(m.sql)
  if (trim) {
    // PGlite never runs CREATE DATABASE, so the templates are dead weight.
    await db.exec(`alter database template1 is_template false`)
    await db.exec(`drop database template1`)
    await db.exec(`alter database template0 is_template false`)
    await db.exec(`drop database template0`)
    await db.exec(`checkpoint`)
  }
  const wal = (await db.query<{ s: string }>(`select setting as s from pg_settings where name = 'wal_segment_size'`)).rows[0].s
  const dbs = (await db.query<{ datname: string }>(`select datname from pg_database order by 1`)).rows.map((r) => r.datname)
  const tar = Buffer.from(await (await db.dumpDataDir('none')).arrayBuffer())
  await db.close()
  // Reopen from the trimmed tarball to prove it still boots.
  const back = await PGlite.create({ loadDataDir: new Blob([tar], { type: 'application/x-tar' }) })
  const ok = (await back.query<{ n: number }>(`select count(*)::int as n from pg_proc where pronamespace = 'api'::regnamespace`)).rows[0].n
  await back.close()
  const gz = gzipSync(tar, { level: 9 }).length
  const br = brotliCompressSync(tar, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: tar.length } }).length
  const MB = (n: number) => (n / 1e6).toFixed(2)
  console.log({ variant: name, wal_segment_size: wal, databases: dbs.join(','), raw_mb: MB(tar.length), gzip9_mb: MB(gz), brotli11_mb: MB(br), reopened_api_functions: ok })
}

await variant('default', [], false)
await variant('wal-segsize=1', ['--wal-segsize=1'], false)
await variant('wal-segsize=1 + drop templates + checkpoint', ['--wal-segsize=1'], true)
