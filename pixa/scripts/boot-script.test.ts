// @vitest-environment node
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { LANGUAGE_STORAGE_KEY } from '../src/i18n/languages.ts';
import { prefixed } from '../src/lib/storage.ts';

/** index.html's little script that sets <html lang dir> before the first paint (plan 2.6). */
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const inlineScripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1] ?? '');
const bootScript = inlineScripts.find((script) => script.includes('documentElement.dir')) ?? '';

/** Runs the script on a bare <html>, with `stored` in localStorage, or with storage blocked. */
function boot(stored: string | null, { blocked = false } = {}) {
  const root = { lang: 'ar', dir: 'rtl' };
  const localStorage = {
    getItem(key: string) {
      if (blocked) throw new Error('SecurityError: storage is blocked');
      return key === prefixed(LANGUAGE_STORAGE_KEY) ? stored : null;
    },
  };
  runInNewContext(bootScript, { localStorage, document: { documentElement: root } });
  return root;
}

describe('the language boot script in index.html', () => {
  it('runs in <head>, before the app’s own script', () => {
    const at = html.indexOf(bootScript);
    expect(bootScript).not.toBe('');
    expect(at).toBeLessThan(html.indexOf('</head>'));
    expect(at).toBeLessThan(html.indexOf('type="module"'));
  });

  it('leaves the page in Arabic, right to left, by default', () => {
    expect(html).toContain('<html lang="ar" dir="rtl">');
    expect(boot(null)).toEqual({ lang: 'ar', dir: 'rtl' });
    expect(boot('ar')).toEqual({ lang: 'ar', dir: 'rtl' });
    expect(boot('fr')).toEqual({ lang: 'ar', dir: 'rtl' });
  });

  it('turns the page to English, left to right, from the key the store writes', () => {
    expect(boot('en')).toEqual({ lang: 'en', dir: 'ltr' });
  });

  it('survives blocked storage', () => {
    expect(boot('en', { blocked: true })).toEqual({ lang: 'ar', dir: 'rtl' });
  });
});
