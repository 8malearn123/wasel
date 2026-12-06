import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import betterTailwindcss from 'eslint-plugin-better-tailwindcss';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { arabicText } from './scripts/arabic-text.mjs';

export default defineConfig([
  globalIgnores(['node_modules', 'test-results', 'playwright-report', 'blob-report']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommendedTypeChecked,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    // Tailwind classes in the app: a class Tailwind does not know (a typo, or
    // a default the token file reset) does nothing, silently. This catches it.
    // `scripts/check-design.mjs` enforces the design rules themselves.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/**/*.test.{ts,tsx}'],
    extends: [betterTailwindcss.configs['correctness-error']],
    settings: {
      'better-tailwindcss': {
        entryPoint: 'src/index.css',
        // Class maps (`toneClasses`, `buttonSizeClasses`…) hold classes too.
        selectors: {
          extends: [
            {
              kind: 'variable',
              name: '^\\w+Classes$',
              match: [{ type: 'strings' }, { type: 'objectValues' }],
            },
          ],
        },
      },
    },
    rules: {
      // Not `enforce-logical-properties`: it also rewrites the block axis
      // (`h-11` → `block-11`). Only the inline axis flips in RTL, and
      // check-design already rejects `ml-`, `left-`, `text-right` and kin.
      'better-tailwindcss/no-duplicate-classes': 'error',
      'better-tailwindcss/no-deprecated-classes': 'error',
    },
  },
  // Words come from the translation catalogs, not from code (plan 2.6).
  arabicText,
  {
    // Tooling, Playwright specs and the database tests run in Node, not in the browser.
    files: ['*.config.ts', 'scripts/**/*.ts', 'tests/e2e/**/*.ts', 'tests/db/**/*.ts'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['**/*.{js,mjs}'],
    extends: [js.configs.recommended],
    languageOptions: { globals: globals.node },
  },
]);
