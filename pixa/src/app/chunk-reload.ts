import { session } from '@/lib/storage';

/*
 * A page that outlives its build. Every deploy gives the chunks new names,
 * and the host serves only the latest build's, so a page loaded from the
 * build before asks for lazy chunks that are no longer there: a first visit
 * during a deploy, before the service worker holds a whole version. Under a
 * controlling service worker this does not happen to the app's own chunks:
 * its precache holds the page and every chunk of one build (scripts/pwa.ts),
 * and a new version waits for «حدّث».
 *
 * The way back is to load the page again, once: it then comes whole from one
 * build, the service worker's (its precached index.html and chunks) or the
 * network's. If a chunk fails again soon after, the build itself is broken,
 * so the route's error page says so, with «أعد تحميل PIXA», and the page
 * never reloads in a loop.
 */

/** The browsers' words for a dynamic import whose file would not load, and Vite's for a chunk's CSS. */
const CHUNK_ERRORS = [
  'Failed to fetch dynamically imported module', // Chromium
  'Importing a module script failed', // Safari
  'error loading dynamically imported module', // Firefox
  'Unable to preload CSS', // Vite's preload helper
];

/** A lazy chunk that would not load (a 404 after a deploy, or the network gone mid-load). */
export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  return CHUNK_ERRORS.some((words) => message.includes(words));
}

/** When this tab last reloaded for a chunk (sessionStorage `pixa2:chunk-reload`): a new tab starts afresh. */
export const CHUNK_RELOAD_KEY = 'chunk-reload';

/** A chunk failing again within this time of the reload: not a deploy in between, so no second reload. */
export const CHUNK_RELOAD_WINDOW_MS = 30_000;

let reloading = false;

/**
 * Loads the page again, once, for a chunk that would not load. True while
 * that reload is under way: show the loading screen meanwhile. False when it
 * did so a moment ago, or cannot keep the time (storage refused): show the
 * error instead.
 */
export function reloadForChunk(now: number = Date.now(), reload: () => void = () => window.location.reload()): boolean {
  if (reloading) return true;
  const last = Number(session.get(CHUNK_RELOAD_KEY));
  if (last > 0 && now >= last && now - last < CHUNK_RELOAD_WINDOW_MS) return false;
  if (!session.set(CHUNK_RELOAD_KEY, String(now))) return false;
  reloading = true;
  reload();
  return true;
}

/**
 * Vite's event for a dynamic import, or a chunk's CSS, that failed
 * (`vite:preloadError`): reloads once. The import still rejects, so the
 * route's error page shows the loading screen until the reload, or the
 * error when there is none. From the first line of main.tsx: the English
 * catalog is a chunk too, loaded before the first render.
 */
export function reloadOnChunkErrors(target: Pick<Window, 'addEventListener'> = window, reload?: () => void): void {
  target.addEventListener('vite:preloadError', () => {
    reloadForChunk(Date.now(), reload);
  });
}

/** For the tests: as a new page. */
export function resetChunkReload(): void {
  reloading = false;
}
