import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    globalSetup: ['test/global-setup.ts'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    // Each worker holds one database (~100-150 MB for PGlite): keep it small.
    maxWorkers: Number(process.env.SPIKE_WORKERS ?? 4),
  },
})
