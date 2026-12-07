// @ts-check
/**
 * check-bundle: the one guard over what the browser downloads (plan 2.3, 3.4,
 * and the plan's performance limits). After `npm run build`, on dist/v2:
 *
 * 1. PGlite stays out of the app's initial chunks: the entry scripts and
 *    modulepreloads of index.html, and every chunk they import statically.
 *    The demo's database runs in its own worker chunk, which must hold it,
 *    so the markers are known to work. So does the demo's adapter, which
 *    starts that worker (a chunk that names its file): it loads with the
 *    frame's session (src/app/session-root.tsx), never up front.
 * 2. Those initial chunks weigh at most 250 kB gzipped (the plan: the
 *    frame's JavaScript under 250 KB compressed, without PGlite).
 * 3. The demo's engine and snapshot are in dist/v2/demo/ with hashed names,
 *    none in assets/: the frame's service worker serves /v2/demo/ cache
 *    first, so a file there must never change under its name.
 * 4. When the frame's service worker exists (dist/v2/sw.js), its precache
 *    manifest lists none of the demo's files: not the database worker
 *    chunk, no .wasm or .data, nothing under demo/. Precaching them would
 *    make every first visit download the demo (about 6 MB over the wire,
 *    30 MB in the cache), demo or not; the frame caches them at run time,
 *    only when the demo opens. Without sw.js this is skipped, so the order
 *    the frame and this check land in does not matter.
 * 5. The frame's fixtures are in no chunk at all: they are for the unit
 *    tests and `npm run dev`, so a production build has no `?as=` switch
 *    (src/app/session-adapter.ts).
 * 6. The demo's toolbar (src/app/demo/demo-bar.tsx) is in a lazy chunk, and
 *    in none of the initial ones: it loads with the demo's session, the
 *    only one with its tools. Today's build is the demo, so it has the
 *    toolbar; the server's build (phase 5) will have none, as rule 5 says
 *    of the fixtures.
 *
 *   npm run check:bundle
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const DIST = resolve(dirname(fileURLToPath(import.meta.url)), '../../dist/v2');

/** Strings only PGlite's own code contains. */
export const PGLITE_MARKERS = /execProtocol|dumpDataDir|Database already exists, cannot load from tarball/;

/** The plan's limit for the initial chunks, gzipped, in bytes. */
export const INITIAL_GZIP_LIMIT = 250_000;

/** The database worker's chunk. */
export const WORKER_CHUNK = /^leader\.worker-[\w-]+\.js$/;

/** The worker's file, as the code that starts it names it: `new Worker(new URL("…/leader.worker-<hash>.js", …))`. */
export const WORKER_REFERENCE = /leader\.worker-[\w-]+\.js/;

/** Strings only the frame's fixtures hold: their adapter's refusal, and a branch of theirs (src/app/dev/). */
export const FIXTURE_MARKER = /not_in_fixtures|branch-naseem/;

/**
 * A string only the demo's toolbar holds: its region's data-slot
 * (src/app/demo/demo-bar.tsx), quoted as the minifier quotes it
 * (`"data-slot":`demo-toolbar``).
 */
export const DEMO_TOOLBAR_MARKER = /["'`]?data-slot["'`]?\s*:\s*["'`]demo-toolbar["'`]/;

/** The files the demo's worker fetches, by their names before the hash. */
export const DEMO_FILES = /^(snapshot|pglite|pglite\.data|initdb)-[\w-]{8,}\.(tar|wasm|gz|data)$/;

/** `import … from "./x.js"` and `import "./x.js"`: the static ones, not import(). */
const STATIC_IMPORT = /\bimport\s*(?:[\w$*{}\s,]+?\s*from\s*)?["']\.\/([\w.-]+\.js)["']/g;

/**
 * The chunks the page loads up front: the entry scripts and modulepreloads of
 * index.html, and every chunk they import statically.
 * @param {string} dist
 * @returns {string[]}
 */
export function initialChunks(dist) {
  const html = readFileSync(join(dist, 'index.html'), 'utf8');
  const queue = [...html.matchAll(/<(?:script[^>]+src|link[^>]+rel="modulepreload"[^>]+href)="\/v2\/assets\/([\w.-]+\.js)"/g)].map(
    (m) => m[1] ?? '',
  );
  const seen = new Set();
  while (queue.length > 0) {
    const file = queue.shift() ?? '';
    if (seen.has(file)) continue;
    seen.add(file);
    const code = readFileSync(join(dist, 'assets', file), 'utf8');
    for (const m of code.matchAll(STATIC_IMPORT)) queue.push(m[1] ?? '');
  }
  return [...seen];
}

/**
 * The demo's engine and snapshot under demo/ with hashed names, and none in
 * assets/.
 * @param {string} dist
 * @returns {string | null} what is wrong, or null
 */
export function demoFilesMisplaced(dist) {
  const demoDir = join(dist, 'demo');
  const found = existsSync(demoDir) ? readdirSync(demoDir).filter((f) => DEMO_FILES.test(f)) : [];
  for (const [stem, ext] of [
    ['snapshot', 'tar'],
    ['pglite', 'wasm'],
    ['pglite.data', 'gz'],
  ]) {
    if (!found.some((f) => f.startsWith(`${stem}-`) && f.endsWith(`.${ext}`))) {
      return `expected the demo's ${stem}-<hash>.${ext} in dist/v2/demo/, found ${JSON.stringify(found)}`;
    }
  }
  const stray = readdirSync(join(dist, 'assets')).filter((f) => DEMO_FILES.test(f));
  return stray.length > 0 ? `the demo's files belong in dist/v2/demo/, not assets/: ${stray.join(', ')}` : null;
}

/**
 * The URLs a Workbox service worker precaches: the `url` of each entry of the
 * manifest generateSW writes into sw.js (`{url:"assets/x.js",revision:null}`,
 * quoted or not).
 * @param {string} source
 * @returns {string[]}
 */
export function precacheUrls(source) {
  return [...source.matchAll(/["']?\burl["']?\s*:\s*["']([^"']+)["']/g)].map((m) => m[1] ?? '');
}

/**
 * The precached URLs that must not be: the database worker chunk, any .wasm
 * or .data file, the demo's snapshot, and anything under demo/.
 * @param {readonly string[]} urls
 * @returns {string[]}
 */
export function precacheOffenders(urls) {
  return urls.filter((url) => {
    const path = url.split(/[?#]/)[0] ?? '';
    const file = path.split('/').pop() ?? '';
    return (
      WORKER_CHUNK.test(file) ||
      /\.(wasm|data)$/.test(file) ||
      /^snapshot-[\w-]+\.tar$/.test(file) ||
      /(^|\/)demo\//.test(path.replace(/^\/?v2\//, ''))
    );
  });
}

/**
 * Every check, on a built dist/v2.
 * @param {string} dist
 * @returns {{ problems: string[], report: string }}
 */
export function checkBundle(dist) {
  if (!existsSync(join(dist, 'index.html'))) {
    return { problems: [`${dist}/index.html is missing. Run the build first.`], report: '' };
  }
  const problems = [];
  const workers = readdirSync(join(dist, 'assets')).filter((f) => WORKER_CHUNK.test(f));
  if (workers.length !== 1 || !PGLITE_MARKERS.test(readFileSync(join(dist, 'assets', workers[0] ?? ''), 'utf8'))) {
    problems.push(`expected one database worker chunk holding PGlite, found ${JSON.stringify(workers)}.`);
  }

  const chunks = initialChunks(dist);
  const offenders = chunks.filter((f) => PGLITE_MARKERS.test(readFileSync(join(dist, 'assets', f), 'utf8')));
  if (offenders.length > 0) problems.push(`PGlite is in the app's initial chunks: ${offenders.join(', ')}`);
  const starters = chunks.filter((f) => WORKER_REFERENCE.test(readFileSync(join(dist, 'assets', f), 'utf8')));
  if (starters.length > 0) {
    problems.push(`the demo's adapter, which starts the database worker, is in the app's initial chunks: ${starters.join(', ')}`);
  }
  const fixtures = readdirSync(join(dist, 'assets')).filter(
    (f) => f.endsWith('.js') && FIXTURE_MARKER.test(readFileSync(join(dist, 'assets', f), 'utf8')),
  );
  if (fixtures.length > 0) problems.push(`the frame's fixtures are in the build, for the unit tests and npm run dev only: ${fixtures.join(', ')}`);
  const toolbar = readdirSync(join(dist, 'assets')).filter(
    (f) => f.endsWith('.js') && DEMO_TOOLBAR_MARKER.test(readFileSync(join(dist, 'assets', f), 'utf8')),
  );
  const earlyToolbar = toolbar.filter((f) => chunks.includes(f));
  if (toolbar.length === 0) {
    problems.push(`expected the demo's toolbar in a lazy chunk, found none: is DEMO_TOOLBAR_MARKER still its data-slot?`);
  } else if (earlyToolbar.length > 0) {
    problems.push(`the demo's toolbar is in the app's initial chunks, though only the demo's session has it: ${earlyToolbar.join(', ')}`);
  }
  const bytes = chunks.reduce((sum, f) => sum + readFileSync(join(dist, 'assets', f)).length, 0);
  const gzip = chunks.reduce((sum, f) => sum + gzipSync(readFileSync(join(dist, 'assets', f))).length, 0);
  const kB = (/** @type {number} */ n) => `${(n / 1000).toFixed(0)} kB`;
  if (gzip > INITIAL_GZIP_LIMIT) {
    problems.push(`the initial chunks are ${kB(gzip)} gzipped, over the plan's ${kB(INITIAL_GZIP_LIMIT)}: ${chunks.join(', ')}`);
  }

  const misplaced = demoFilesMisplaced(dist);
  if (misplaced) problems.push(misplaced);

  let sw = 'no service worker';
  const swPath = join(dist, 'sw.js');
  if (existsSync(swPath)) {
    const urls = precacheUrls(readFileSync(swPath, 'utf8'));
    const precached = precacheOffenders(urls);
    if (precached.length > 0) {
      problems.push(`sw.js precaches the demo's files; runtime-cache them instead: ${precached.join(', ')}`);
    }
    sw = `sw.js precaches ${urls.length} file(s), none of the demo's`;
  }

  return {
    problems,
    report:
      `no PGlite or demo adapter in the ${chunks.length} initial chunk(s), ${kB(bytes)} (${kB(gzip)} gzip, limit ${kB(INITIAL_GZIP_LIMIT)}); ` +
      `the database worker is ${workers[0] ?? '?'}; the demo's files are in demo/; no fixtures; ` +
      `the demo's toolbar is in ${toolbar.join(', ') || '?'}, loaded with its session; ${sw}.`,
  };
}

function main() {
  const { problems, report } = checkBundle(DIST);
  if (problems.length > 0) {
    for (const problem of problems) console.error(`check-bundle: ${problem}`);
    return 1;
  }
  console.log(`check-bundle: ${report}`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
