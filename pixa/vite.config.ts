import { fileURLToPath, URL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// PIXA v2 is served at /v2 of the same Vercel deployment as v1 (which keeps /).
// It builds into the repo's dist/v2 after v1 has built dist/ (see the root
// `build:all` script), so v1's build never wipes v2's output.
export default defineConfig({
  base: '/v2/',
  // Only VITE_PIXA_* reaches the bundle. v1's VITE_SUPABASE_* (Vercel project
  // env, root .env) must never leak into v2.
  envPrefix: 'VITE_PIXA_',
  plugins: [react(), tailwindcss()],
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
  build: {
    outDir: '../dist/v2',
    // outDir is outside this package, so Vite would not empty it by default.
    // This empties dist/v2 only; v1's files in dist/ are left alone.
    emptyOutDir: true,
  },
});
