// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { palette } from '../src/design/tokens.ts';
import { ar } from '../src/i18n/catalogs/ar.ts';
import type { Rolldown } from 'vite';
import { isDemoFile, isLateAsset, isPrecached, manifest, precacheFilter, PWA_BASE, runtimeCaching, workerOutputs } from './pwa.ts';

describe('the precache (the app shell only)', () => {
  it.each([
    'index.html',
    'manifest.webmanifest',
    'assets/index-BB6mFJPC.js',
    'assets/index-BsjqHxvL.css',
    'assets/command-palette-raVjv5iV.js',
    'assets/noto-kufi-arabic-arabic-400-normal-BvgpXdLf.woff2',
    'brand/app-icon-512.png',
    'brand/lockup-horizontal.svg',
    '/v2/assets/en-Y4fXP4vL.js',
    // A hash that happens to spell a word is still a hash.
    'assets/index-Aworker1.js',
    'assets/stocktake-Pglitey9.js',
  ])('keeps %s', (url) => {
    expect(isPrecached(url)).toBe(true);
  });

  it.each([
    // WebAssembly, database files, archives, source maps.
    'assets/zxing_reader-DphUacma.wasm',
    'assets/pglite-Bx12abcd.wasm',
    'assets/postgres-Cq9w.data',
    'assets/initdb-x1.WASM',
    'assets/index-BB6mFJPC.js.map',
    'assets/demo-snapshot-abc.tar.gz',
    'assets/seed.tgz',
    // The PGlite worker and the demo database's chunks.
    'assets/leader.worker-AbC123.js',
    'assets/db-worker-AbC123.js',
    'assets/pglite-Bx12abcd.js',
    'assets/postgres_extension-x.js',
    'assets/snapshot-Qw12.js',
    // Anything under /v2/demo/.
    'demo/snapshot.tar.gz',
    'demo/seed.json',
    '/v2/demo/anything.js',
  ])('leaves out %s', (url) => {
    expect(isPrecached(url)).toBe(false);
  });

  it('leaves out what a web worker brought, whatever its name', () => {
    const workerFiles = new Set(['assets/opfs-ahp-DcAEGjQj.js', 'assets/nodefs-C5q48sCL.js']);
    expect(isPrecached('assets/opfs-ahp-DcAEGjQj.js', workerFiles)).toBe(false);
    expect(isPrecached('/v2/assets/nodefs-C5q48sCL.js', workerFiles)).toBe(false);
    expect(isPrecached('assets/index-BB6mFJPC.js', workerFiles)).toBe(true);
  });

  it('filters Workbox’s list, keeping its order and entries', () => {
    const entries = [
      { url: 'index.html', revision: 'a', size: 2 },
      { url: 'assets/pglite-x.wasm', revision: null, size: 9_000_000 },
      { url: 'assets/index-y.js', revision: null, size: 600_000 },
      { url: 'demo/snapshot.tar.gz', revision: 'b', size: 4_000_000 },
      { url: 'assets/memfs2opfs-z.js', revision: null, size: 8_000 },
    ];
    expect(precacheFilter(new Set(['assets/memfs2opfs-z.js']))(entries)).toEqual({ manifest: [entries[0], entries[2]], warnings: [] });
  });

  it('takes a worker’s files from the bundle: its assets that are JavaScript, not the app’s chunks', () => {
    const files = new Set(['assets/stale-from-a-last-build.js']);
    const plugin = workerOutputs(files);
    const bundle = {
      'assets/leader.worker-a.js': { type: 'asset', fileName: 'assets/leader.worker-a.js' },
      'assets/opfs-ahp-b.js': { type: 'asset', fileName: 'assets/opfs-ahp-b.js' },
      'assets/zxing_reader-c.wasm': { type: 'asset', fileName: 'assets/zxing_reader-c.wasm' },
      'assets/index-d.js': { type: 'chunk', fileName: 'assets/index-d.js' },
    } as unknown as Rolldown.OutputBundle;
    const generateBundle = plugin.generateBundle as (options: unknown, bundle: Rolldown.OutputBundle) => void;
    generateBundle({}, bundle);
    expect([...files]).toEqual(['assets/leader.worker-a.js', 'assets/opfs-ahp-b.js']);
  });
});

describe('the runtime rules', () => {
  const at = (href: string, sameOrigin = true) => ({ url: new URL(href, 'https://pixa.example'), sameOrigin });

  it('caches v2’s late assets and the demo’s files, on this origin only', () => {
    expect(isLateAsset(at('/v2/assets/zxing_reader-abc.wasm'))).toBe(true);
    expect(isDemoFile(at('/v2/demo/snapshot.tar.gz'))).toBe(true);
    // v1's assets, other origins and navigations are not theirs.
    expect(isLateAsset(at('/assets/index-abc.js'))).toBe(false);
    expect(isLateAsset(at('https://cdn.example/v2/assets/x.wasm', false))).toBe(false);
    expect(isDemoFile(at('https://cdn.example/v2/demo/x', false))).toBe(false);
    expect(isDemoFile(at('/v2/today'))).toBe(false);
  });

  it('survives being written into sw.js as source text', () => {
    // Workbox serializes the matchers: they must use nothing from outside themselves.
    // A fresh context has nothing of this module's: a matcher that reached for it would throw.
    for (const { urlPattern } of runtimeCaching) {
      expect(typeof urlPattern).toBe('function');
      const copy = runInNewContext(`(${String(urlPattern)})`) as typeof isLateAsset;
      expect([copy(at('/v2/assets/a.wasm')), copy(at('/v2/demo/a.data'))]).toContain(true);
      expect(copy(at('/v2/assets/a.wasm', false))).toBe(false);
    }
  });

  it('caches them cache-first, under v2’s own names', () => {
    expect(runtimeCaching.map((rule) => [rule.handler, rule.options?.cacheName])).toEqual([
      ['CacheFirst', 'pixa2-assets'],
      ['CacheFirst', 'pixa2-demo'],
    ]);
  });
});

/** A PNG's width and height, from its IHDR chunk. */
function pngSize(file: string): string {
  const bytes = readFileSync(file);
  return `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`;
}

describe('the web app manifest', () => {
  it('is scoped to /v2/ and starts there', () => {
    expect(PWA_BASE).toBe('/v2/');
    expect(manifest).toMatchObject({ id: '/v2/', scope: '/v2/', start_url: '/v2/', display: 'standalone', lang: 'ar', dir: 'rtl' });
  });

  it('takes its names from the catalog and its colors from the tokens', () => {
    expect(manifest).toMatchObject({
      name: ar.shell.app.name,
      short_name: ar.shell.app.shortName,
      description: ar.shell.app.description,
      theme_color: palette.light.surface,
      background_color: palette.light.surface,
    });
  });

  it('lists icons that are in public/brand, at the sizes it says', () => {
    const icons = manifest.icons ?? [];
    expect(icons.length).toBeGreaterThan(0);
    for (const icon of icons) {
      expect(icon.src.startsWith(`${PWA_BASE}brand/`)).toBe(true);
      const file = fileURLToPath(new URL(`../public/${icon.src.slice(PWA_BASE.length)}`, import.meta.url));
      if (icon.type === 'image/png') expect(pngSize(file)).toBe(icon.sizes);
      else expect(readFileSync(file, 'utf8')).toContain('<svg');
    }
    // An install needs one of 512px at least.
    expect(icons.some((icon) => icon.sizes === '512x512')).toBe(true);
  });
});
