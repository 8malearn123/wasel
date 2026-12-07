import { fileURLToPath, URL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { pwa } from './scripts/pwa.ts';

// PIXA v2 is served at /v2 of the same Vercel deployment as v1 (which keeps /).
// It builds into the repo's dist/v2 after v1 has built dist/ (see the root
// `build:all` script), so v1's build never wipes v2's output.
export default defineConfig({
  base: '/v2/',
  // Only VITE_PIXA_* reaches the bundle. v1's VITE_SUPABASE_* (Vercel project
  // env, root .env) must never leak into v2.
  envPrefix: 'VITE_PIXA_',
  // The installable app and its service worker, scoped to /v2/ (scripts/pwa.ts).
  plugins: [react(), tailwindcss(), pwa()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  css: {
    // An inline (empty) PostCSS config means Vite never searches for one. If
    // the search reached v1's postcss.config.js at the repo root (Vite 8 stops
    // at the workspace root, so declaring npm workspaces there would do it),
    // Tailwind 3 would run over v2's CSS and the build would fail. Tailwind 4
    // runs through @tailwindcss/vite instead.
    postcss: {},
  },
  // The demo's database (docs/spikes/pglite.md 4.1): PGlite finds its files
  // with `new URL('./x.wasm', import.meta.url)`, which esbuild's pre-bundling
  // breaks in dev; its worker (adapters/pglite/leader.worker.ts) is an ES module.
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  worker: {
    format: 'es',
    // Every file the worker fetches is the demo's (the engine, its file
    // bundle, the snapshot): under /v2/demo/, with content-hashed names, which
    // the frame's service worker serves cache-first and vercel.json caches for
    // good. A new build is a new name, never a stale file.
    rolldownOptions: { output: { assetFileNames: 'demo/[name]-[hash][extname]' } },
  },
  build: {
    outDir: '../dist/v2',
    // outDir is outside this package, so Vite would not empty it by default.
    // This empties dist/v2 only; v1's files in dist/ are left alone.
    emptyOutDir: true,
    // Every asset is a file with a hashed name (under /v2/assets/, the
    // demo's under /v2/demo/), never a data: URL: the demo's engine and
    // snapshot are fetched by URL.
    assetsInlineLimit: 0,
  },
});
