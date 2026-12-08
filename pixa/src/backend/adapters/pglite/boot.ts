/**
 * Opens the demo's database, in the leader worker only
 * (docs/spikes/pglite.md 4.2):
 *
 * 1. The engine, fetched in parallel: pglite.wasm compiled as it streams,
 *    and the file bundle gunzipped (Vercel does not compress
 *    application/octet-stream, so the build ships it gzipped).
 * 2. IndexedDB already holds this database? Open it. Otherwise load the
 *    build's snapshot (scripts/build-demo-db.ts): PGlite refuses a snapshot
 *    over an existing database, hence the probe. The snapshot downloads
 *    alongside the engine, not after it: on a phone's 4G the three files
 *    share the line, and a snapshot that waited for the engine added its
 *    whole download to the first visit (9 Mbps: «اليوم» at 19.7s, the
 *    snapshot starting at 9.2s).
 * 3. private.demo_boot() as the owner (D25: the first opening of a snapshot
 *    moves the clock back to the moment it was seeded).
 * 4. The allow-list, then SET ROLE authenticator: outside rpc() the session
 *    has no more rights than PostgREST's login role.
 *
 * Every asset is imported with ?url, so Vite gives it a hashed name under
 * /v2/demo/ (vite.config.ts, worker.rolldownOptions), which the frame's
 * service worker serves cache-first, and nothing here knows the base.
 */
import { PGlite } from '@electric-sql/pglite';
import wasmUrl from '@electric-sql/pglite/pglite.wasm?url';
import fsBundleUrl from './generated/pglite.data.gz?url';
import snapshotUrl from './generated/snapshot.tar?url';
import { demoDatabaseOf } from './files.ts';
import { loadCatalog, type Catalog } from './rpc.ts';

/** The smallest valid wasm module: stands in for initdb.wasm, which a snapshot never needs. */
const EMPTY_WASM = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);

export interface Opened {
  db: PGlite;
  catalog: Catalog;
  from: 'snapshot' | 'browser';
  /** Milliseconds since `startedAt` at each step. */
  timings: Record<string, number>;
}

/** PGlite keeps `idb://<name>` in the IndexedDB database `/pglite/<name>`. */
export const indexedDbName = (name: string) => `/pglite/${name}`;

async function fetchOk(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`${url}: HTTP ${response.status}`);
  return response;
}

async function compileEngine(): Promise<WebAssembly.Module> {
  try {
    return await WebAssembly.compileStreaming(fetchOk(wasmUrl));
  } catch {
    // A server that sends wasm without application/wasm: compile it whole.
    return await WebAssembly.compile(await (await fetchOk(wasmUrl)).arrayBuffer());
  }
}

async function gunzip(url: string): Promise<Blob> {
  const response = await fetchOk(url);
  // Vite's dev server sends a .gz file as gzip-encoded (sirv), and the
  // browser has already gunzipped it: gunzipping again failed the demo there.
  if (response.headers.get('content-encoding') === 'gzip') return await response.blob();
  return await new Response(response.body?.pipeThrough(new DecompressionStream('gzip'))).blob();
}

/** Does IndexedDB already hold a Postgres data directory under this name? */
export async function hasDatabase(name: string): Promise<boolean> {
  const idbName = indexedDbName(name);
  if ('databases' in indexedDB) {
    const list = await indexedDB.databases();
    if (!list.some((d) => d.name === idbName)) return false;
  }
  return await new Promise<boolean>((resolve) => {
    const request = indexedDB.open(idbName);
    // It did not exist: abort, so probing does not create it.
    request.onupgradeneeded = () => request.transaction?.abort();
    request.onerror = () => resolve(false);
    request.onsuccess = () => {
      const idb = request.result;
      if (!idb.objectStoreNames.contains('FILE_DATA')) {
        idb.close();
        resolve(false);
        return;
      }
      const get = idb.transaction('FILE_DATA', 'readonly').objectStore('FILE_DATA').getKey(`${idbName}/PG_VERSION`);
      get.onsuccess = () => {
        idb.close();
        resolve(get.result !== undefined);
      };
      get.onerror = () => {
        idb.close();
        resolve(false);
      };
    };
  });
}

/** Deletes the database's IndexedDB storage. PGlite must be closed first. */
export async function deleteDatabase(name: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(indexedDbName(name));
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error(`could not delete ${name}`));
  });
}

export async function openDemoDb(name: string, startedAt: number): Promise<Opened> {
  const at = () => Math.round(performance.now() - startedAt);
  const timings: Record<string, number> = { start: at() };

  // Undefined when IndexedDB has the database; else the snapshot, fetched while the engine is.
  const snapshot = hasDatabase(name).then(async (stored) => {
    if (stored) return undefined;
    const blob = new Blob([await (await fetchOk(snapshotUrl)).blob()], { type: 'application/x-tar' });
    timings.snapshot = at();
    return blob;
  });
  const [pgliteWasmModule, fsBundle, initdbWasmModule, loadDataDir] = await Promise.all([
    compileEngine(),
    gunzip(fsBundleUrl),
    WebAssembly.compile(EMPTY_WASM),
    snapshot,
  ]);
  timings.engine = at();

  const db = await PGlite.create({
    dataDir: `idb://${name}`,
    pgliteWasmModule,
    initdbWasmModule,
    fsBundle,
    loadDataDir,
  });
  timings.created = at();

  await db.query('select private.demo_boot()');
  const catalog = await loadCatalog(async (sql) => ({ rows: (await db.query<Record<string, unknown>>(sql)).rows }));
  await db.exec('set role authenticator');
  timings.ready = at();
  return { db, catalog, from: loadDataDir === undefined ? 'browser' : 'snapshot', timings };
}

/**
 * Deletes other builds' demo databases (`/pglite/pixa2-demo-*`) and their
 * files, unless a tab of that build is still open: its leader holds that
 * database's lock.
 */
export async function removeOldDatabases(current: string): Promise<void> {
  if (!('databases' in indexedDB)) return;
  const { held = [] } = await navigator.locks.query();
  const inUse = new Set(held.map((lock) => lock.name));
  for (const { name } of await indexedDB.databases()) {
    const other = name === undefined ? null : demoDatabaseOf(name);
    if (name === undefined || !other || other === current || inUse.has(`pixa-db:${other}:leader`)) continue;
    indexedDB.deleteDatabase(name);
  }
}
