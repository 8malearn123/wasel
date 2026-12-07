import { fileURLToPath } from 'node:url';
import { searchForWorkspaceRoot } from 'vite';
import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config.ts';

export default mergeConfig(
  viteConfig,
  defineConfig({
    server: {
      fs: {
        // src/app/frame/registry.test.ts reads docs/design/ia.md (`?raw`), outside this package. Allowed by
        // name: Vitest's module cache marks only the plain path safe, and refuses `?raw` once the doc changes.
        allow: [searchForWorkspaceRoot(fileURLToPath(new URL('.', import.meta.url))), fileURLToPath(new URL('../docs/design/', import.meta.url))],
      },
    },
    test: {
      environment: 'jsdom',
      include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts'],
      setupFiles: ['./src/test/setup.ts'],
    },
  }),
);
