import type { Plugin } from 'vite';
import { VitePWA, type ManifestOptions } from 'vite-plugin-pwa';
import type { ManifestEntry, RuntimeCaching } from 'workbox-build';
import { palette } from '../src/design/tokens.ts';
import { ar } from '../src/i18n/catalogs/ar.ts';

/**
 * PIXA v2 as an installable app (plan 2.5), with vite-plugin-pwa's
 * generated Workbox service worker.
 *
 * - Scope `/v2/` only: v1 at `/` shares the origin and has no service worker;
 *   nothing here reaches it.
 * - The app shell is precached, versioned by Workbox's revisions: the HTML,
 *   the JavaScript and CSS (every screen's chunk, so a deploy never strands an
 *   open tab on a chunk the server no longer has), the fonts and the brand.
 * - The demo's files are not: the database worker and every chunk only it
 *   loads (PGlite's file systems), WebAssembly, `.data`, the snapshot,
 *   anything under `/v2/demo/`. They are cached on first use, cache-first,
 *   and only when the demo asks for them (`isPrecached`).
 * - Navigations under `/v2/` fall back to the precached `index.html`
 *   offline, as Vercel's rewrite does online.
 * - Requests to other origins are not cached at all.
 * - A new version waits until the member says «حدّث» (src/app/pwa-updates.tsx):
 *   a cashier mid-sale is never reloaded under their hands.
 */

/** Where v2 is served (vite.config.ts `base`). */
export const PWA_BASE = '/v2/';

/** What the shell is made of, as paths in dist/v2. */
export const PRECACHE_GLOBS = ['**/*.{html,js,css,woff2}', 'brand/*.{svg,png}'];

/** Never precached by type: WebAssembly, database files, archives, source maps. */
const HEAVY_EXTENSIONS = ['.wasm', '.data', '.tar', '.tgz', '.gz', '.br', '.zst', '.map'];

/**
 * Never precached by name: the demo database's chunks (PGlite, Postgres,
 * initdb, the snapshot) and web workers, which only the demo runs. A whole
 * word of the file's name, so a hash that happens to spell one does not count.
 */
const DEMO_NAMES = /(?:^|[._-])(?:pglite|postgres|initdb|snapshot|worker)(?:[._-]|$)/i;

/**
 * Whether a file of dist/v2 belongs in the precache: the app shell, not the
 * demo's weight. `url` as Workbox lists it (`assets/index-abc.js`), or with
 * `/v2/` in front; `workerFiles`, the files a web worker brought to the
 * build (`workerOutputs`), as paths in dist/v2.
 */
export function isPrecached(url: string, workerFiles: ReadonlySet<string> = new Set()): boolean {
  const path = (url.split(/[?#]/)[0] ?? '').replace(/^\/?(?:v2\/)?/, '');
  if (path.startsWith('demo/') || workerFiles.has(path)) return false;
  if (HEAVY_EXTENSIONS.some((extension) => path.toLowerCase().endsWith(extension))) return false;
  const name = path.split('/').at(-1) ?? '';
  return !DEMO_NAMES.test(name);
}

/** Workbox's last say on the precache list: what globbing and the plugin add both pass through it. */
export function precacheFilter(workerFiles: ReadonlySet<string> = new Set()) {
  return <T extends ManifestEntry>(entries: T[]): { manifest: T[]; warnings: string[] } => ({
    manifest: entries.filter((entry) => isPrecached(entry.url, workerFiles)),
    warnings: [],
  });
}

/**
 * Collects, into `files`, the JavaScript a web worker brought to the build:
 * the database worker and the chunks only it loads, whatever their names
 * (`opfs-ahp-…js`, PGlite's file systems). Vite adds a worker's output to
 * the app's bundle as assets, where the app's own code is chunks. Read by
 * the precache filter once the bundle is written.
 */
export function workerOutputs(files: Set<string>): Plugin {
  return {
    name: 'pixa:worker-outputs',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      files.clear();
      for (const output of Object.values(bundle)) {
        if (output.type === 'asset' && output.fileName.endsWith('.js')) files.add(output.fileName);
      }
    },
  };
}

/*
 * The runtime rules. Workbox writes these functions into sw.js as their
 * source text, so they use nothing from outside themselves.
 */

/** Same-origin `/v2/assets/` files the precache left out (WebAssembly, the PGlite worker): hashed, so cache-first. */
export function isLateAsset({ url, sameOrigin }: { url: URL; sameOrigin: boolean }): boolean {
  return sameOrigin && url.pathname.startsWith('/v2/assets/');
}

/** The demo's own files under `/v2/demo/`, fetched when the demo starts. */
export function isDemoFile({ url, sameOrigin }: { url: URL; sameOrigin: boolean }): boolean {
  return sameOrigin && url.pathname.startsWith('/v2/demo/');
}

export const runtimeCaching: RuntimeCaching[] = [
  {
    urlPattern: isLateAsset,
    handler: 'CacheFirst',
    options: {
      cacheName: 'pixa2-assets',
      cacheableResponse: { statuses: [200] },
      expiration: { maxEntries: 40, purgeOnQuotaError: true },
    },
  },
  {
    urlPattern: isDemoFile,
    handler: 'CacheFirst',
    options: {
      cacheName: 'pixa2-demo',
      cacheableResponse: { statuses: [200] },
      expiration: { maxEntries: 20, purgeOnQuotaError: true },
    },
  },
];

/** The web app manifest: the app's names from the Arabic catalog, its icons from public/brand. */
export const manifest: Partial<ManifestOptions> = {
  id: PWA_BASE,
  name: ar.shell.app.name,
  short_name: ar.shell.app.shortName,
  description: ar.shell.app.description,
  lang: 'ar',
  dir: 'rtl',
  start_url: PWA_BASE,
  scope: PWA_BASE,
  display: 'standalone',
  // One color each in a manifest: the light surface. index.html's theme-color
  // metas give the browser the dark one when the system is dark.
  theme_color: palette.light.surface,
  background_color: palette.light.surface,
  icons: [
    { src: `${PWA_BASE}brand/app-icon.svg`, sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    { src: `${PWA_BASE}brand/app-icon-180.png`, sizes: '180x180', type: 'image/png', purpose: 'any' },
    { src: `${PWA_BASE}brand/app-icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: `${PWA_BASE}brand/app-icon-1024.png`, sizes: '1024x1024', type: 'image/png', purpose: 'any' },
  ],
};

export function pwa(): Plugin[] {
  const workerFiles = new Set<string>();
  return [workerOutputs(workerFiles), ...pwaPlugin(workerFiles)];
}

function pwaPlugin(workerFiles: ReadonlySet<string>): Plugin[] {
  return VitePWA({
    strategies: 'generateSW',
    registerType: 'prompt',
    // src/app/pwa-updates.tsx registers it, in production builds only.
    injectRegister: false,
    scope: PWA_BASE,
    filename: 'sw.js',
    manifestFilename: 'manifest.webmanifest',
    manifest,
    // The icons are in PRECACHE_GLOBS already.
    includeManifestIcons: false,
    workbox: {
      cacheId: 'pixa2',
      globPatterns: PRECACHE_GLOBS,
      manifestTransforms: [precacheFilter(workerFiles)],
      navigateFallback: 'index.html',
      navigateFallbackAllowlist: [/^\/v2\//],
      navigateFallbackDenylist: [/^\/v2\/(?:assets|demo)\//],
      runtimeCaching,
      cleanupOutdatedCaches: true,
      // One file: no workbox-*.js next to it.
      inlineWorkboxRuntime: true,
      sourcemap: false,
    },
  });
}
