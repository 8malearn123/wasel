// @vitest-environment node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint, Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';
import { ARABIC_TEXT_MESSAGE, arabicText } from './arabic-text.mjs';

const PIXA_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const linter = new Linter({ configType: 'flat', cwd: PIXA_ROOT });

/** Enough to parse TypeScript and JSX, and the rule under test. */
const config: Linter.Config[] = [
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
  },
  arabicText,
];

/** The messages of the Arabic-text rule for some source, in a file of src/. */
function problems(source: string, file = 'src/features/example.tsx'): string[] {
  return linter
    .verify(source, config, path.join(PIXA_ROOT, file))
    .map((message) => (message.fatal ? `fatal: ${message.message}` : message.message));
}

describe('arabic-text', () => {
  it.each([
    ['JSX text', 'export const A = () => <p>احفظ</p>;'],
    ['an attribute', 'export const A = () => <img alt="شعار PIXA" />;'],
    ['a string', "export const label = 'احفظ';"],
    ['a template literal', 'export const label = (n: number) => `${n} أجهزة`;'],
    ['Arabic-Indic digits', "export const count = '٣';"],
  ])('fails on Arabic in %s', (_kind, source) => {
    expect(problems(source)).toEqual([ARABIC_TEXT_MESSAGE]);
  });

  it.each([
    ['a comment', '// The home, «اليوم».\nexport const a = 1;'],
    ['a block comment', '/** «لا أجهزة» */\nexport const a = 1;'],
    ['text from the catalog', "export const A = () => <p>{t('actions.save.label')}</p>;"],
    ['Latin text and punctuation', "export const a = 'PIXA — «v2»';"],
  ])('allows %s', (_kind, source) => {
    expect(problems(source)).toEqual([]);
  });

  it.each([
    'src/i18n/catalogs/ar.ts',
    'src/app/dev/gallery-page.tsx',
    'src/test/render.tsx',
    'src/design/button.test.tsx',
    'src/i18n/format-date.test.ts',
  ])('leaves %s alone', (file) => {
    expect(problems("export const label = 'احفظ';", file)).toEqual([]);
  });

  it('is on in the project’s ESLint config, where it should be', async () => {
    const eslint = new ESLint({ cwd: PIXA_ROOT });
    const ruleIn = async (file: string) => {
      const calculated: unknown = await eslint.calculateConfigForFile(file);
      return (calculated as { rules?: Record<string, unknown> }).rules?.['no-restricted-syntax'];
    };

    expect(await ruleIn('src/app/home-page.tsx')).toBeDefined();
    expect(await ruleIn('src/design/button.tsx')).toBeDefined();
    expect(await ruleIn('src/i18n/format-date.ts')).toBeDefined();
    expect(await ruleIn('src/app/dev/gallery-page.tsx')).toBeUndefined();
    expect(await ruleIn('src/i18n/catalogs/en.ts')).toBeUndefined();
  });
});
