import type { z } from 'zod';

/**
 * v1 and v2 are served from the same origin, so they share localStorage and
 * sessionStorage. v2 reads and writes browser storage only through these
 * helpers, which put every key under `pixa2:`. v2 therefore never reads,
 * overwrites or clears a v1 key.
 */
export const STORAGE_PREFIX = 'pixa2:';

export type StorageArea = 'local' | 'session';

export interface PixaStorage {
  /** The stored string, or null when it is missing or storage is unavailable. */
  get(key: string): string | null;
  /** False when the browser refuses the write (storage disabled, quota full). */
  set(key: string, value: string): boolean;
  remove(key: string): void;
  /** The stored JSON when it parses and matches `schema`, otherwise null. */
  getJSON<T>(key: string, schema: z.ZodType<T>): T | null;
  setJSON(key: string, value: unknown): boolean;
  /** v2's own keys, without the prefix. */
  keys(): string[];
  /** Removes v2's keys only. v1's keys stay. */
  clear(): void;
}

export function prefixed(key: string): string {
  return `${STORAGE_PREFIX}${key}`;
}

function open(area: StorageArea): Storage | null {
  try {
    return area === 'local' ? window.localStorage : window.sessionStorage;
  } catch {
    // Reading window.localStorage throws when the browser blocks storage.
    return null;
  }
}

export function createStorage(area: StorageArea): PixaStorage {
  const storage: PixaStorage = {
    get(key) {
      try {
        return open(area)?.getItem(prefixed(key)) ?? null;
      } catch {
        return null;
      }
    },
    set(key, value) {
      try {
        const target = open(area);
        target?.setItem(prefixed(key), value);
        return target !== null;
      } catch {
        return false;
      }
    },
    remove(key) {
      try {
        open(area)?.removeItem(prefixed(key));
      } catch {
        // Nothing to remove when storage is unavailable.
      }
    },
    getJSON(key, schema) {
      const raw = storage.get(key);
      if (raw === null) return null;
      try {
        const result = schema.safeParse(JSON.parse(raw));
        return result.success ? result.data : null;
      } catch {
        return null;
      }
    },
    setJSON(key, value) {
      const raw = JSON.stringify(value) as string | undefined;
      return raw !== undefined && storage.set(key, raw);
    },
    keys() {
      const target = open(area);
      if (!target) return [];
      const keys: string[] = [];
      for (let index = 0; index < target.length; index += 1) {
        const key = target.key(index);
        if (key?.startsWith(STORAGE_PREFIX)) keys.push(key.slice(STORAGE_PREFIX.length));
      }
      return keys;
    },
    clear() {
      for (const key of storage.keys()) storage.remove(key);
    },
  };
  return storage;
}

export const local = createStorage('local');
export const session = createStorage('session');
