// @vitest-environment node
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { THEME_STORAGE_KEY, themeColors } from '../src/design/theme.ts';
import { LANGUAGE_STORAGE_KEY } from '../src/i18n/languages.ts';
import { prefixed } from '../src/lib/storage.ts';

/**
 * index.html's one inline script: it sets <html lang dir> (plan 2.6) and the
 * theme (data-theme, color-scheme, theme-color) before the first paint.
 */
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const inlineScripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1] ?? '');
const bootScript = inlineScripts[0] ?? '';

interface Meta {
  name: string;
  content: string;
  media: string;
}

/** index.html's <meta>s, as the script finds them. */
function metasOfIndex(): Meta[] {
  return [...html.matchAll(/<meta name="([\w-]+)" content="([^"]*)"(?: media="([^"]*)")? \/>/g)].map((match) => ({
    name: match[1] ?? '',
    content: match[2] ?? '',
    media: match[3] ?? '',
  }));
}

/** Runs the script on a bare <html> with `stored` in localStorage (or storage blocked), and returns what it left. */
function boot(stored: Readonly<Record<string, string>>, { blocked = false } = {}) {
  const attributes = new Map<string, string>();
  const root = {
    lang: 'ar',
    dir: 'rtl',
    setAttribute: (name: string, value: string) => attributes.set(name, value),
  };
  const metas = metasOfIndex();
  const named = (selector: string) => metas.filter((meta) => selector === `meta[name="${meta.name}"]`);
  const document = {
    documentElement: root,
    querySelector: (selector: string) => named(selector)[0] ?? null,
    querySelectorAll: (selector: string) => named(selector),
  };
  const localStorage = {
    getItem(key: string) {
      if (blocked) throw new Error('SecurityError: storage is blocked');
      return stored[key] ?? null;
    },
  };
  runInNewContext(bootScript, { localStorage, document });
  return {
    lang: root.lang,
    dir: root.dir,
    theme: attributes.get('data-theme') ?? null,
    colorScheme: metas.find((meta) => meta.name === 'color-scheme')?.content,
    themeColors: metas.filter((meta) => meta.name === 'theme-color').map((meta) => meta.content),
  };
}

const LANG = prefixed(LANGUAGE_STORAGE_KEY);
const THEME = prefixed(THEME_STORAGE_KEY);

describe('index.html’s boot script', () => {
  it('is the page’s only inline script, in <head>, before the app’s own', () => {
    // One script to allow by its hash under a Content-Security-Policy.
    expect(inlineScripts).toHaveLength(1);
    const at = html.indexOf(bootScript);
    expect(at).toBeLessThan(html.indexOf('</head>'));
    expect(at).toBeLessThan(html.indexOf('type="module"'));
  });

  it('reads the keys the language store and the theme write', () => {
    expect(bootScript).toContain(`'${LANG}'`);
    expect(bootScript).toContain(`'${THEME}'`);
  });

  it('survives blocked storage: Arabic, in the system’s theme', () => {
    expect(boot({ [LANG]: 'en', [THEME]: 'dark' }, { blocked: true })).toMatchObject({
      lang: 'ar',
      dir: 'rtl',
      theme: null,
      colorScheme: 'light dark',
    });
  });
});

describe('the language, before the first paint', () => {
  it('leaves the page in Arabic, right to left, by default', () => {
    expect(html).toContain('<html lang="ar" dir="rtl">');
    expect(boot({})).toMatchObject({ lang: 'ar', dir: 'rtl' });
    expect(boot({ [LANG]: 'ar' })).toMatchObject({ lang: 'ar', dir: 'rtl' });
    expect(boot({ [LANG]: 'fr' })).toMatchObject({ lang: 'ar', dir: 'rtl' });
  });

  it('turns the page to English, left to right', () => {
    expect(boot({ [LANG]: 'en' })).toMatchObject({ lang: 'en', dir: 'ltr' });
  });
});

describe('the theme, before the first paint', () => {
  it('follows the system until one is chosen: both theme colors, by media', () => {
    expect(boot({})).toEqual({
      lang: 'ar',
      dir: 'rtl',
      theme: null,
      colorScheme: 'light dark',
      themeColors: [themeColors.light, themeColors.dark],
    });
    const media = metasOfIndex()
      .filter((meta) => meta.name === 'theme-color')
      .map((meta) => meta.media);
    expect(media).toEqual(['(prefers-color-scheme: light)', '(prefers-color-scheme: dark)']);
  });

  it.each(['dark', 'light'] as const)('applies a chosen %s theme to the page and the browser’s own surfaces', (theme) => {
    expect(boot({ [THEME]: theme })).toMatchObject({
      theme,
      colorScheme: theme,
      // tokens.ts's surface color, as theme.ts applies it after a switch.
      themeColors: [themeColors[theme], themeColors[theme]],
    });
  });

  it('ignores «system» and values it does not know', () => {
    expect(boot({ [THEME]: 'system' }).theme).toBeNull();
    expect(boot({ [THEME]: 'sepia' })).toMatchObject({ theme: null, colorScheme: 'light dark' });
  });

  it('sets the language and the theme together', () => {
    expect(boot({ [LANG]: 'en', [THEME]: 'dark' })).toMatchObject({ lang: 'en', dir: 'ltr', theme: 'dark' });
  });
});
