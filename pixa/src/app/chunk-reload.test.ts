import { afterEach, describe, expect, it, vi } from 'vitest';
import { session } from '@/lib/storage';
import { CHUNK_RELOAD_KEY, CHUNK_RELOAD_WINDOW_MS, isChunkLoadError, reloadForChunk, reloadOnChunkErrors, resetChunkReload } from './chunk-reload';

afterEach(() => {
  resetChunkReload();
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe('isChunkLoadError', () => {
  it('knows each browser’s words for a lazy chunk that would not load', () => {
    expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: https://x/v2/assets/session-root-abc.js'))).toBe(true);
    expect(isChunkLoadError(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(isChunkLoadError(new TypeError('error loading dynamically imported module: https://x/a.js'))).toBe(true);
    expect(isChunkLoadError(new Error('Unable to preload CSS for /v2/assets/x.css'))).toBe(true);
  });

  it('leaves every other error to the error page', () => {
    expect(isChunkLoadError(new TypeError('Cannot read properties of undefined'))).toBe(false);
    expect(isChunkLoadError({ status: 404 })).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });
});

describe('reloadForChunk', () => {
  it('reloads once, and says so while the reload is under way', () => {
    const reload = vi.fn();
    expect(reloadForChunk(1_000_000, reload)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(session.get(CHUNK_RELOAD_KEY)).toBe('1000000');
    // Another chunk failing on the same page: the reload is coming already.
    expect(reloadForChunk(1_000_100, reload)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('never loops: failing again right after its reload, the page shows the error', () => {
    const reload = vi.fn();
    reloadForChunk(1_000_000, reload);
    resetChunkReload(); // the reloaded page
    expect(reloadForChunk(1_000_000 + 2_000, reload)).toBe(false);
    expect(reloadForChunk(1_000_000 + CHUNK_RELOAD_WINDOW_MS - 1, reload)).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('reloads again for a later deploy, once the last reload is a while ago', () => {
    const reload = vi.fn();
    reloadForChunk(1_000_000, reload);
    resetChunkReload();
    expect(reloadForChunk(1_000_000 + CHUNK_RELOAD_WINDOW_MS, reload)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('does not reload when it cannot keep the time: without the guard it could loop', () => {
    const reload = vi.fn();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    expect(reloadForChunk(1_000_000, reload)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it('reloads on Vite’s vite:preloadError', () => {
    const reload = vi.fn();
    const target = new EventTarget();
    reloadOnChunkErrors(target, reload);
    target.dispatchEvent(new Event('vite:preloadError'));
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
