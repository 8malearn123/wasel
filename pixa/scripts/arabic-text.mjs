// @ts-check
/**
 * arabic-text: no Arabic words in code. Every word a user reads comes from
 * the catalogs (src/i18n/catalogs/), so English has it too (plan 2.6). ESLint
 * fails on an Arabic letter in JSX text, a string or a template literal in
 * src/. Comments may be in Arabic.
 *
 * Exempt: the catalogs, the design gallery (src/app/dev/, Arabic on purpose)
 * and tests (src/test/ and *.test.*).
 *
 * It uses `no-restricted-syntax`. ESLint does not merge a rule's options
 * across config objects, so add any other restricted syntax for src/ here.
 */

/** Any letter of the Arabic script, Arabic-Indic digits included. */
const ARABIC = String.raw`/\p{Script=Arabic}/u`;

export const ARABIC_TEXT_MESSAGE =
  'Arabic text in code: add it to src/i18n/catalogs/ar.ts and en.ts, then show it with t() (src/i18n/README.md).';

/** @type {import('eslint').Linter.Config} */
export const arabicText = {
  name: 'pixa/arabic-text',
  files: ['src/**/*.{ts,tsx}'],
  ignores: ['src/i18n/catalogs/**', 'src/app/dev/**', 'src/test/**', 'src/**/*.test.{ts,tsx}'],
  rules: {
    'no-restricted-syntax': [
      'error',
      { selector: `JSXText[value=${ARABIC}]`, message: ARABIC_TEXT_MESSAGE },
      { selector: `Literal[value=${ARABIC}]`, message: ARABIC_TEXT_MESSAGE },
      { selector: `TemplateElement[value.raw=${ARABIC}]`, message: ARABIC_TEXT_MESSAGE },
    ],
  },
};
