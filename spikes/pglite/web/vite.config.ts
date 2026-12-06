// Vite config for the in-browser PGlite demo backend, served under /v2/.
//
//   SPIKE_VARIANT=v061 (default) -> @electric-sql/pglite (pinned)
//   SPIKE_VARIANT=v046           -> pglite-v04 (PGlite 0.4.6 = Postgres 17.5)
//
// What matters for PGlite (the rest is ordinary Vite):
//   - optimizeDeps.exclude: esbuild pre-bundling breaks PGlite's
//     `new URL('./x.wasm', import.meta.url)` asset references in dev;
//   - worker.format 'es': PGlite's worker code uses dynamic import();
//   - assets imported with ?url get hashed names under /v2/assets/ in the
//     build, so `base` is honoured with no runtime path logic.
import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'

const variant = process.env.SPIKE_VARIANT ?? 'v061'
const here = (p: string) => fileURLToPath(new URL(p, import.meta.url))
const pkgDir = variant === 'v046' ? 'pglite-v04' : '@electric-sql/pglite'

export default defineConfig({
  root: here('.'),
  base: '/v2/',
  define: { __SPIKE_VARIANT__: JSON.stringify(variant) },
  resolve: {
    alias: {
      ...(variant === 'v046' ? { '@electric-sql/pglite': 'pglite-v04' } : {}),
      // Asset files of the selected PGlite build (0.4.x does not export them).
      'pglite-dist': here(`../node_modules/${pkgDir}/dist`),
      // Snapshot + manifest built by scripts/build-snapshot.ts for this variant.
      '@generated': here(variant === 'v046' ? './generated-v046' : './generated'),
    },
  },
  optimizeDeps: { exclude: ['@electric-sql/pglite', 'pglite-v04'] },
  worker: { format: 'es' },
  build: {
    outDir: here(`../dist-web/${variant}`),
    emptyOutDir: true,
    target: 'es2022',
    assetsInlineLimit: 0,
    // Keep PGlite out of the app's entry chunk (plan: main bundle free of PGlite).
    modulePreload: false,
  },
  server: { fs: { allow: [here('..')] } },
})
