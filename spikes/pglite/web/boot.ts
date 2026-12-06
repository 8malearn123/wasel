// Boots PGlite inside a worker (leader only). Shared by both transports.
//
//   1. wasm + fs bundle, fetched explicitly so we control caching/compression;
//   2. IndexedDB already holds this database? open it (warm boot);
//      otherwise load the prebuilt snapshot (cold boot), or, for the
//      benchmark only, run initdb + migrations + seed ("migrate" mode);
//   3. SET ROLE authenticator: outside rpc() transactions the session has the
//      same (lack of) rights as PostgREST's login role, not a superuser's.
import { PGlite } from '@electric-sql/pglite'
import wasmUrl from 'pglite-dist/pglite.wasm?url'
import initdbUrl from 'pglite-dist/initdb.wasm?url'
import fsBundleGzUrl from '@generated/pglite.data.gz?url'
import snapshotTarUrl from '@generated/snapshot.tar?url'
import snapshotTgzUrl from '@generated/snapshot.tar.gz?url'

export interface BootMeta {
  mode: 'snapshot' | 'migrate'
  /** IndexedDB name without the /pglite/ prefix; null = in memory only. */
  dataDir: string | null
  format: 'tar' | 'tgz'
  relaxedDurability: boolean
}

// Smallest valid wasm module: stands in for initdb.wasm when we know initdb
// will not run, so PGlite does not download it in the background.
const EMPTY_WASM = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00])

const now = () => Math.round(performance.now())

async function gunzipToBlob(url: string): Promise<Blob> {
  const res = await fetch(url)
  if (!res.ok || !res.body) throw new Error(`fetch ${url}: ${res.status}`)
  return await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).blob()
}

/** Does IndexedDB already hold a Postgres data dir under this name? */
async function idbHasPgData(dataDir: string): Promise<boolean> {
  const dbName = `/pglite/${dataDir}`
  if ('databases' in indexedDB) {
    const list = await indexedDB.databases()
    if (!list.some((d) => d.name === dbName)) return false
  }
  return await new Promise<boolean>((resolve) => {
    const req = indexedDB.open(dbName)
    // The database did not exist: abort so that probing does not create it.
    req.onupgradeneeded = () => req.transaction?.abort()
    req.onerror = () => resolve(false)
    req.onsuccess = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('FILE_DATA')) {
        db.close()
        return resolve(false)
      }
      const get = db.transaction('FILE_DATA', 'readonly').objectStore('FILE_DATA').getKey(`${dbName}/PG_VERSION`)
      get.onsuccess = () => {
        db.close()
        resolve(get.result !== undefined)
      }
      get.onerror = () => {
        db.close()
        resolve(false)
      }
    }
  })
}

export async function bootPglite(meta: BootMeta) {
  const t: Record<string, number> = { worker_init: now() }
  // PGlite 0.4.6 guards `process.exitCode` with `globalThis.process?.env`, and
  // Vite 8's production build folds that guard to true: without this shim the
  // 0.4.6 worker dies with "process is not defined". 0.6.1 does not need it.
  if (__SPIKE_VARIANT__ === 'v046' && !('process' in globalThis)) {
    ;(globalThis as unknown as { process: object }).process = { env: {} }
  }

  const [pgliteWasmModule, fsBundle] = await Promise.all([
    WebAssembly.compileStreaming(fetch(wasmUrl)),
    gunzipToBlob(fsBundleGzUrl),
  ])
  t.engine_assets = now()

  const persisted = meta.dataDir ? await idbHasPgData(meta.dataDir) : false
  t.idb_probe = now()

  let loadDataDir: Blob | undefined
  let initdbWasmModule = await WebAssembly.compile(EMPTY_WASM)
  if (!persisted && meta.mode === 'snapshot') {
    const url = meta.format === 'tgz' ? snapshotTgzUrl : snapshotTarUrl
    const blob = await (await fetch(url)).blob()
    // PGlite detects gzip from the type (or the content); be explicit.
    loadDataDir = new Blob([blob], { type: meta.format === 'tgz' ? 'application/gzip' : 'application/x-tar' })
    t.snapshot_fetched = now()
  } else if (!persisted && meta.mode === 'migrate') {
    initdbWasmModule = await WebAssembly.compileStreaming(fetch(initdbUrl))
  }

  const db = await PGlite.create({
    dataDir: meta.dataDir ? `idb://${meta.dataDir}` : undefined,
    pgliteWasmModule,
    initdbWasmModule,
    fsBundle,
    loadDataDir,
    relaxedDurability: meta.relaxedDurability,
    ...(meta.mode === 'migrate' && !persisted ? { initDbStartParams: ['--wal-segsize=1'] } : {}),
  })
  t.pglite_created = now()

  if (!persisted && meta.mode === 'migrate') {
    const { migrations, seed, tuning } = (await import('@generated/migrations.json')).default as {
      migrations: { name: string; sql: string }[]
      seed: string
      tuning: string[]
    }
    for (const m of migrations) await db.exec(m.sql)
    t.migrations_applied = now()
    await db.exec(seed)
    for (const s of tuning) await db.exec(s)
    t.seeded = now()
  }

  await db.exec('set role authenticator')
  t.ready = now()
  return { db, persisted, timings: t }
}

/** Spike-only hook: wasm heap size of the leader's instance. */
export function answerMemoryProbe(getDb: () => PGlite | undefined) {
  addEventListener('message', (e: MessageEvent) => {
    if (e.data?.type === 'spike-mem') {
      const heap = (getDb() as unknown as { Module?: { HEAPU8?: Uint8Array } } | undefined)?.Module?.HEAPU8
      postMessage({ type: 'spike-mem-result', wasmHeapBytes: heap?.byteLength ?? null })
    }
  })
}
