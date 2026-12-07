import type { FileStore } from '../../port';

/**
 * The demo's files (contracts `create_attachment`: «في الديمو يُحفظ الملف في
 * IndexedDB»): one IndexedDB database beside the demo's, a store of files by
 * their storage path. Shared by the tabs of this browser, as the database
 * is. Starting the demo over empties it (client.ts): the records that named
 * its files are gone.
 */
export interface DemoFiles extends FileStore {
  /** Forgets every file. */
  clear(): Promise<void>;
}

const STORE = 'files';

/**
 * A file as kept: its bytes and its type, not the Blob itself. WebKit's
 * private storage (Safari's private windows, and Playwright's) refuses a
 * Blob in IndexedDB («Error preparing Blob/File data to be stored»), and
 * takes its bytes.
 */
export interface KeptFile {
  type: string;
  bytes: ArrayBuffer;
}

export async function keptFile(file: Blob): Promise<KeptFile> {
  return { type: file.type, bytes: await file.arrayBuffer() };
}

/** The file kept at a path, as a Blob again; null for anything else. */
export function blobOf(kept: unknown): Blob | null {
  if (typeof kept !== 'object' || kept === null) return null;
  const { type, bytes } = kept as Partial<KeptFile>;
  return typeof type === 'string' && bytes instanceof ArrayBuffer ? new Blob([bytes], { type }) : null;
}

/** The IndexedDB database of a demo database's files: `pixa2-demo-<hash12>:files`. */
export const filesDatabaseName = (database: string) => `${database}:files`;

/**
 * The demo database an IndexedDB database belongs to, by its name: its own
 * (PGlite's `/pglite/pixa2-demo-<hash12>`), or its files'. Null for any
 * other, which the demo never deletes (boot.ts, removeOldDatabases).
 */
export function demoDatabaseOf(idbName: string): string | null {
  if (idbName.startsWith('/pglite/pixa2-demo-')) return idbName.slice('/pglite/'.length);
  const files = filesDatabaseName('');
  if (idbName.startsWith('pixa2-demo-') && idbName.endsWith(files)) return idbName.slice(0, -files.length);
  return null;
}

function open(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error(`PIXA: IndexedDB «${name}» did not open.`));
  });
}

export function createDemoFiles(name: string): DemoFiles {
  let database: Promise<IDBDatabase> | undefined;

  /** One request in its own transaction: its result once the transaction has committed. */
  async function run<T>(mode: IDBTransactionMode, request: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    database ??= open(name);
    const db = await database;
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const asked = request(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(asked.result);
      transaction.onabort = () => reject(transaction.error ?? new Error('PIXA: the file store refused the change.'));
    });
  }

  return {
    async put(path, file) {
      const kept = await keptFile(file);
      await run('readwrite', (store) => store.put(kept, path));
    },
    async get(path) {
      const found: unknown = await run('readonly', (store) => store.get(path));
      return blobOf(found);
    },
    async clear() {
      await run('readwrite', (store) => store.clear());
    },
  };
}
