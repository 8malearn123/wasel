// @vitest-environment node
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkBundle, demoFilesMisplaced, initialChunks, precacheOffenders, precacheUrls } from './check-bundle.mjs';

const dirs: string[] = [];

/** A dist/v2 as the build writes it: an entry that imports a chunk, a lazy page, the worker, the demo's files. */
function fakeDist(files: Record<string, string | Buffer> = {}): string {
  const dist = mkdtempSync(join(tmpdir(), 'pixa-bundle-'));
  dirs.push(dist);
  const all: Record<string, string | Buffer> = {
    'index.html':
      '<script type="module" crossorigin src="/v2/assets/index-AAAA1111.js"></script>' +
      '<link rel="modulepreload" crossorigin href="/v2/assets/vendor-BBBB2222.js">',
    'assets/index-AAAA1111.js': 'import{a}from"./vendor-BBBB2222.js";import("./demo-page-CCCC3333.js");',
    'assets/vendor-BBBB2222.js': 'import"./shared-DDDD4444.js";export const a=1;',
    'assets/shared-DDDD4444.js': 'export const b=2;',
    'assets/demo-page-CCCC3333.js': 'export const page=1;',
    // The minifier's quotes: template literals for strings.
    'assets/demo-bar-JJJJ0000.js': 'export const bar=()=>u(`div`,{role:`region`,"data-slot":`demo-toolbar`});',
    'assets/leader.worker-EEEE5555.js': 'function execProtocol(){}',
    'demo/snapshot-FFFF6666.tar': 'tar',
    'demo/pglite-GGGG7777.wasm': 'wasm',
    'demo/pglite.data-HHHH8888.gz': 'gz',
    ...files,
  };
  for (const [path, content] of Object.entries(all)) {
    mkdirSync(join(dist, path, '..'), { recursive: true });
    writeFileSync(join(dist, path), content);
  }
  return dist;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('check-bundle', () => {
  it('follows the entry and its static imports, not the lazy ones', () => {
    expect(initialChunks(fakeDist()).sort()).toEqual(['index-AAAA1111.js', 'shared-DDDD4444.js', 'vendor-BBBB2222.js']);
  });

  it('passes a build that keeps the rules', () => {
    const { problems, report } = checkBundle(fakeDist());
    expect(problems).toEqual([]);
    expect(report).toContain('no service worker');
  });

  it('fails when PGlite reaches an initial chunk', () => {
    const { problems } = checkBundle(fakeDist({ 'assets/shared-DDDD4444.js': 'function dumpDataDir(){}' }));
    expect(problems).toEqual([expect.stringContaining('PGlite is in the app')]);
  });

  it('fails when the demo’s adapter, which starts the worker, reaches an initial chunk; lazily it may', () => {
    const starts = 'new Worker(new URL("/v2/assets/leader.worker-EEEE5555.js",import.meta.url),{type:"module"});';
    expect(checkBundle(fakeDist({ 'assets/demo-page-CCCC3333.js': starts })).problems).toEqual([]);
    expect(checkBundle(fakeDist({ 'assets/shared-DDDD4444.js': starts })).problems).toEqual([
      expect.stringContaining("the demo's adapter, which starts the database worker, is in the app's initial chunks: shared-DDDD4444.js"),
    ]);
  });

  it('fails when the frame’s fixtures are in any chunk, lazy or not', () => {
    const fixtures = 'throw new R("internal_error","PORT",{endpoint:e,reason:"not_in_fixtures"},!1)';
    expect(checkBundle(fakeDist({ 'assets/demo-page-CCCC3333.js': fixtures })).problems).toEqual([
      expect.stringContaining("the frame's fixtures are in the build"),
    ]);
  });

  it('wants the demo’s toolbar in a lazy chunk, loaded with its session, and in no initial one', () => {
    expect(checkBundle(fakeDist()).report).toContain("the demo's toolbar is in demo-bar-JJJJ0000.js");
    const toolbar = 'u("div",{"data-slot":"demo-toolbar",className:"shrink-0"})';
    expect(checkBundle(fakeDist({ 'assets/shared-DDDD4444.js': toolbar })).problems).toEqual([
      expect.stringContaining("the demo's toolbar is in the app's initial chunks, though only the demo's session has it: shared-DDDD4444.js"),
    ]);
    // Its marker must still find it.
    expect(checkBundle(fakeDist({ 'assets/demo-bar-JJJJ0000.js': 'export const bar=1;' })).problems).toEqual([
      expect.stringContaining("expected the demo's toolbar in a lazy chunk"),
    ]);
  });

  it('fails over 250 kB gzipped, and counts only the initial chunks', () => {
    // Random bytes do not compress: 300 kB of them stays over the limit.
    const heavy = randomBytes(300_000).toString('base64');
    expect(checkBundle(fakeDist({ 'assets/demo-page-CCCC3333.js': heavy })).problems).toEqual([]);
    expect(checkBundle(fakeDist({ 'assets/shared-DDDD4444.js': heavy })).problems).toEqual([
      expect.stringMatching(/initial chunks are \d+ kB gzipped, over the plan's 250 kB/),
    ]);
  });

  it('wants the demo’s files in demo/ with hashed names, and none in assets/', () => {
    expect(demoFilesMisplaced(fakeDist())).toBeNull();
    expect(demoFilesMisplaced(fakeDist({ 'assets/snapshot-IIII9999.tar': 'tar' }))).toContain('not assets/');
    const dist = fakeDist();
    rmSync(join(dist, 'demo', 'pglite-GGGG7777.wasm'));
    expect(demoFilesMisplaced(dist)).toContain('pglite-<hash>.wasm');
  });

  it('reads the precache manifest Workbox writes into sw.js', () => {
    const sw =
      'define(["./workbox-1a2b3c4d"],(function(e){"use strict";self.skipWaiting(),e.precacheAndRoute([' +
      '{url:"assets/index-AAAA1111.js",revision:null},{"url":"index.html","revision":"abc"},' +
      "{url:'assets/leader.worker-EEEE5555.js',revision:null}],{})}));";
    expect(precacheUrls(sw)).toEqual(['assets/index-AAAA1111.js', 'index.html', 'assets/leader.worker-EEEE5555.js']);
  });

  it.each([
    ['assets/leader.worker-EEEE5555.js', true],
    ['assets/initdb-D0Jz49v4.wasm', true],
    ['assets/pglite-Nhgtrg8E.data', true],
    ['assets/snapshot-C2RGFGO1.tar', true],
    ['demo/pglite.data-BzUGAYMy.gz', true],
    ['/v2/demo/anything.txt', true],
    ['assets/index-AAAA1111.js', false],
    ['assets/demo-page-CCCC3333.js', false],
    ['index.html', false],
  ])('a precached %s is refused: %s', (url, refused) => {
    expect(precacheOffenders([url])).toEqual(refused ? [url] : []);
  });

  it('checks sw.js only when the frame has one', () => {
    const clean = 'e.precacheAndRoute([{url:"assets/index-AAAA1111.js",revision:null},{url:"index.html",revision:"1"}])';
    expect(checkBundle(fakeDist({ 'sw.js': clean })).report).toContain('sw.js precaches 2 file(s)');
    const greedy = 'e.precacheAndRoute([{url:"assets/leader.worker-EEEE5555.js",revision:null},{url:"demo/snapshot-FFFF6666.tar",revision:null}])';
    expect(checkBundle(fakeDist({ 'sw.js': greedy })).problems).toEqual([
      expect.stringContaining("sw.js precaches the demo's files"),
    ]);
  });
});
