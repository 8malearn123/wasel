// Wasm heap per PGlite instance with default vs reduced shared_buffers.
//   node --expose-gc --import tsx scripts/probe-memory.ts
import { MIGRATIONS } from '../src/migrations.node.ts'

const pkg = process.env.SPIKE_PGLITE_PKG ?? '@electric-sql/pglite'
const { PGlite } = (await import(pkg)) as typeof import('@electric-sql/pglite')
const gc = () => (globalThis as { gc?: () => void }).gc?.()
const MB = (n: number) => Math.round(n / 1024 / 1024)

for (const sharedBuffers of [null, '16MB', '8MB']) {
  const tpl = await PGlite.create()
  for (const m of MIGRATIONS) await tpl.exec(m.sql)
  if (sharedBuffers) await tpl.exec(`alter system set shared_buffers = '${sharedBuffers}'`)
  const tar = await tpl.dumpDataDir('none')
  await tpl.close()
  gc()
  const before = process.memoryUsage()
  const dbs = []
  for (let i = 0; i < 6; i++) dbs.push(await PGlite.create({ loadDataDir: tar }))
  gc()
  const after = process.memoryUsage()
  const sb = (await dbs[0].query<{ s: string }>(`select current_setting('shared_buffers') as s`)).rows[0].s
  const heap = (dbs[0] as unknown as { Module: { HEAPU8: Uint8Array } }).Module.HEAPU8.byteLength
  console.log({
    shared_buffers: sb,
    wasm_heap_mb: MB(heap),
    rss_per_instance_mb: MB((after.rss - before.rss) / 6),
    array_buffers_per_instance_mb: MB((after.arrayBuffers - before.arrayBuffers) / 6),
  })
  for (const d of dbs) await d.close()
}
