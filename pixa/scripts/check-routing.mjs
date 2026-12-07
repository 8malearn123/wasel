// @ts-check
/**
 * Pre-merge routing check for the shared Vercel deployment (v1 at /, v2 at /v2).
 *
 * Serves the repo's dist/ with ../vercel.json compiled by @vercel/routing-utils,
 * the package Vercel itself uses to compile vercel.json, in Vercel's order:
 * redirects, header rules, then the filesystem, then the rewrites in order,
 * then 404.
 * Then it requests the URLs both apps depend on.
 *
 *   node scripts/check-routing.mjs                      run the checks
 *   node scripts/check-routing.mjs --serve [--port N]   only serve (Playwright's webServer)
 *
 * Needs the build output: run `npm run build:all` at the repo root first.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { getTransformedRoutes } from '@vercel/routing-utils';

/** @typedef {import('@vercel/routing-utils').Route} Route */
/** @typedef {{ status: number, file: string | null, headers: Record<string, string> }} Resolution */

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const DIST_DIR = path.join(REPO_ROOT, 'dist');
export const VERCEL_JSON = path.join(REPO_ROOT, 'vercel.json');

const IMMUTABLE = 'public, max-age=31536000, immutable';

// Content types by extension, as Vercel sends them for static files. There is
// no `.wasm` entry on purpose: its Content-Type must come from vercel.json,
// which is what the wasm check proves.
/** @type {Record<string, string>} */
const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

// Route features this emulator does not model. A route using one fails loudly
// instead of being checked wrongly.
const UNMODELLED = /** @type {const} */ (['has', 'missing', 'methods', 'transforms', 'middlewarePath', 'locale']);

/**
 * vercel.json compiled to the route list Vercel runs.
 * @param {string} [configPath]
 * @returns {Route[]}
 */
export function compileRoutes(configPath = VERCEL_JSON) {
  const { routes, error } = getTransformedRoutes(JSON.parse(readFileSync(configPath, 'utf8')));
  if (error) throw new Error(`vercel.json does not compile: ${error.message}`);
  return routes ?? [];
}

/**
 * Vercel's static lookup: the file itself, else index.html in that directory.
 * @param {string} root
 * @param {string} urlPath
 * @returns {string | null}
 */
function findFile(root, urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  for (const candidate of [decoded, path.posix.join(decoded, 'index.html')]) {
    const file = path.join(root, candidate);
    if (!file.startsWith(root + path.sep)) return null;
    try {
      if (statSync(file).isFile()) return file;
    } catch {
      // Not there: try the next candidate.
    }
  }
  return null;
}

/**
 * Fills $1, $2, ... with the regex captures, as Vercel does in dest and header values.
 * @param {string} template
 * @param {RegExpExecArray} match
 */
function fill(template, match) {
  return template.replace(/\$(\d+)/g, (_, index) => match[Number(index)] ?? '');
}

/**
 * Routes one request path through the compiled routes, as Vercel does.
 * @param {Route[]} routes
 * @param {string} root  directory served as the deployment's static files
 * @param {string} pathname  request path, without the query string
 * @returns {Resolution}
 */
export function resolveRequest(routes, root, pathname) {
  /** @type {Record<string, string>} */
  const headers = {};
  let current = pathname;

  for (const route of routes) {
    if ('handle' in route) {
      if (route.handle !== 'filesystem') {
        throw new Error(`check-routing does not model { handle: "${route.handle}" }`);
      }
      const file = findFile(root, current);
      if (file) return { status: 200, file, headers };
      continue;
    }

    const unmodelled = UNMODELLED.filter((key) => route[key] !== undefined);
    if (unmodelled.length > 0) {
      throw new Error(`check-routing does not model ${unmodelled.join(', ')} (route ${route.src})`);
    }

    // Vercel matches case-insensitively unless the route says otherwise.
    const match = new RegExp(route.src, route.caseSensitive ? '' : 'i').exec(current);
    if (!match) continue;

    for (const [key, value] of Object.entries(route.headers ?? {})) {
      headers[key.toLowerCase()] = fill(value, match);
    }
    const dest = route.dest === undefined ? current : fill(route.dest, match);

    if (route.continue) {
      current = dest;
      continue;
    }
    if (route.status !== undefined) return { status: route.status, file: null, headers };

    const file = findFile(root, dest.split('?')[0] ?? dest);
    if (file) return { status: 200, file, headers };
    // A `check` rewrite whose destination is missing falls through to the next route.
    if (route.check) {
      current = dest;
      continue;
    }
    return { status: 404, file: null, headers };
  }

  return { status: 404, file: null, headers };
}

/**
 * An HTTP server that serves `root` with vercel.json's routing.
 * @param {{ root?: string, routes?: Route[] }} [options]
 */
export function createRoutingServer({ root = DIST_DIR, routes = compileRoutes() } = {}) {
  return http.createServer((request, response) => {
    /** @param {Resolution} result */
    const send = async (result) => {
      if (result.file === null) {
        response.writeHead(result.status, { 'content-type': 'text/plain; charset=utf-8', ...result.headers });
        response.end(`${result.status}\n`);
        return;
      }
      const body = await readFile(result.file);
      const type = CONTENT_TYPES[path.extname(result.file)] ?? 'application/octet-stream';
      response.writeHead(result.status, { 'content-type': type, ...result.headers });
      response.end(request.method === 'HEAD' ? undefined : body);
    };

    const { pathname } = new URL(request.url ?? '/', 'http://localhost');
    Promise.resolve()
      .then(() => send(resolveRequest(routes, root, pathname)))
      .catch((/** @type {unknown} */ error) => {
        response.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
        response.end(`check-routing: ${String(error)}\n`);
      });
  });
}

/**
 * Starts a routing server and resolves once it is listening.
 * @param {{ root?: string, routes?: Route[], port?: number, host?: string }} [options]
 * @returns {Promise<{ origin: string, close: () => Promise<void> }>}
 */
export async function startRoutingServer({ port = 0, host = '127.0.0.1', ...options } = {}) {
  const server = createRoutingServer(options);
  /** @type {Promise<void>} */
  const listening = new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve());
  });
  await listening;
  const address = server.address();
  const actualPort = typeof address === 'object' && address !== null ? address.port : port;
  return {
    origin: `http://${host}:${actualPort}`,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

function assertBuilt() {
  const missing = ['index.html', 'v2/index.html'].filter((file) => !existsSync(path.join(DIST_DIR, file)));
  if (missing.length > 0) {
    throw new Error(`Missing dist/${missing.join(', dist/')}. Run \`npm run build:all\` at the repo root first.`);
  }
}

/**
 * One request, its redirect not followed: a URL that should be served must not move.
 * @param {string} origin @param {string} urlPath @param {'GET' | 'HEAD'} [method] HEAD for large files
 */
async function get(origin, urlPath, method = 'GET') {
  const response = await fetch(origin + urlPath, { method, redirect: 'manual' });
  return {
    status: response.status,
    type: response.headers.get('content-type') ?? '',
    cache: response.headers.get('cache-control') ?? '',
    location: response.headers.get('location') ?? '',
    body: await response.text(),
  };
}

/**
 * The first URL in `html` that matches `pattern`'s capture group.
 * @param {string} html @param {RegExp} pattern
 */
function firstAsset(html, pattern) {
  const url = pattern.exec(html)?.[1];
  if (url === undefined) throw new Error(`No asset matching ${pattern} in index.html`);
  return url;
}

/** @returns {Promise<number>} the process exit code */
async function runChecks() {
  assertBuilt();
  const routes = compileRoutes();
  const v1Html = readFileSync(path.join(DIST_DIR, 'index.html'), 'utf8');
  const v2Html = readFileSync(path.join(DIST_DIR, 'v2/index.html'), 'utf8');

  let failed = 0;
  let total = 0;
  /** @param {string} name @param {boolean} ok @param {string} detail */
  const check = (name, ok, detail) => {
    total += 1;
    if (!ok) failed += 1;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  [${detail}]`}`);
  };

  const server = await startRoutingServer({ routes });
  try {
    for (const url of ['/', '/pos', '/v2foo']) {
      const r = await get(server.origin, url);
      check(`${url} serves v1's index.html`, r.status === 200 && r.body === v1Html, `status ${r.status}`);
    }
    for (const url of ['/v2/', '/v2/pos/a/b']) {
      const r = await get(server.origin, url);
      check(`${url} serves v2's index.html`, r.status === 200 && r.body === v2Html, `status ${r.status}`);
    }
    // The bare address is outside the service worker's scope (/v2/), so it moves there for good.
    const bare = await get(server.origin, '/v2');
    check('/v2 redirects for good (308) to /v2/', bare.status === 308 && bare.location === '/v2/', `status ${bare.status}, location "${bare.location}"`);

    const assets = [
      { app: 'v1', url: firstAsset(v1Html, /src="(\/assets\/[^"]+\.js)"/), type: /^application\/javascript/ },
      { app: 'v1', url: firstAsset(v1Html, /href="(\/assets\/[^"]+\.css)"/), type: /^text\/css/ },
      { app: 'v2', url: firstAsset(v2Html, /src="(\/v2\/assets\/[^"]+\.js)"/), type: /^application\/javascript/ },
      { app: 'v2', url: firstAsset(v2Html, /href="(\/v2\/assets\/[^"]+\.css)"/), type: /^text\/css/ },
    ];
    for (const { app, url, type } of assets) {
      const r = await get(server.origin, url);
      check(`${app} asset ${url} is served`, r.status === 200 && type.test(r.type), `status ${r.status}, ${r.type}`);
      const cached = r.cache === IMMUTABLE;
      check(
        app === 'v2' ? `${url} is cached for a year` : `${url} keeps Vercel's default caching`,
        app === 'v2' ? cached : !cached,
        `cache-control "${r.cache}"`,
      );
    }

    const favicon = await get(server.origin, '/v2/brand/favicon-64.png');
    check('/v2/brand/favicon-64.png is served', favicon.status === 200 && favicon.type === 'image/png', `status ${favicon.status}`);

    // The installable app (scripts/pwa.ts): its service worker and manifest are files, not
    // the app's HTML, and the worker is never cached for a year, or updates would not reach it.
    const sw = await get(server.origin, '/v2/sw.js');
    check('/v2/sw.js is the service worker', sw.status === 200 && /^application\/javascript/.test(sw.type) && sw.body !== v2Html, `status ${sw.status}, ${sw.type}`);
    check('/v2/sw.js is not cached for a year', sw.cache !== IMMUTABLE, `cache-control "${sw.cache}"`);
    const manifest = await get(server.origin, '/v2/manifest.webmanifest');
    /** @type {{ scope?: unknown, start_url?: unknown }} */
    let parsed = {};
    try {
      parsed = JSON.parse(manifest.body);
    } catch {
      // Not JSON: the check below fails with what was served.
    }
    check(
      '/v2/manifest.webmanifest is the manifest, scoped to /v2/',
      manifest.status === 200 && manifest.type.startsWith('application/manifest+json') && parsed.scope === '/v2/' && parsed.start_url === '/v2/',
      `status ${manifest.status}, ${manifest.type}, scope ${String(parsed.scope)}`,
    );

    for (const url of ['/v2/assets/does-not-exist.js', '/v2/demo/missing.bin']) {
      const r = await get(server.origin, url);
      check(`${url} is a 404, not HTML`, r.status === 404 && !r.type.startsWith('text/html'), `status ${r.status}, ${r.type}`);
    }

    // The demo's engine and snapshot: hashed names, so cached for good, like assets/.
    const demoDir = path.join(DIST_DIR, 'v2/demo');
    const demoFiles = existsSync(demoDir) ? readdirSync(demoDir) : [];
    check('dist/v2/demo/ holds the demo files', demoFiles.length > 0, 'empty or missing: did the build run?');
    for (const file of demoFiles) {
      const r = await get(server.origin, `/v2/demo/${file}`, 'HEAD');
      check(`/v2/demo/${file} is served and cached for a year`, r.status === 200 && r.cache === IMMUTABLE, `status ${r.status}, "${r.cache}"`);
    }

    // .wasm: the compiled header rule runs before the filesystem, so it applies to files served from it...
    const filesystemAt = routes.findIndex((route) => 'handle' in route && route.handle === 'filesystem');
    const wasmRuleAt = routes.findIndex(
      (route) =>
        !('handle' in route) &&
        route.continue === true &&
        new RegExp(route.src, 'i').test('/v2/assets/pglite-abc123.wasm') &&
        route.headers?.['Content-Type'] === 'application/wasm',
    );
    check('vercel.json compiles a .wasm Content-Type rule ahead of the filesystem', wasmRuleAt !== -1 && wasmRuleAt < filesystemAt, `rule at ${wasmRuleAt}, filesystem at ${filesystemAt}`);

    // ...and a fixture proves it end to end. dist/ has no .wasm until PGlite lands.
    const fixtureRoot = mkdtempSync(path.join(os.tmpdir(), 'pixa-routing-'));
    try {
      const wasm = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
      for (const dir of ['v2/assets', 'v2/demo']) {
        mkdirSync(path.join(fixtureRoot, dir), { recursive: true });
        writeFileSync(path.join(fixtureRoot, dir, 'fixture.wasm'), wasm);
      }
      const fixture = await startRoutingServer({ root: fixtureRoot, routes });
      try {
        const asset = await get(fixture.origin, '/v2/assets/fixture.wasm');
        check(
          '/v2/assets/*.wasm is application/wasm and cached for a year',
          asset.status === 200 && asset.type === 'application/wasm' && asset.cache === IMMUTABLE,
          `status ${asset.status}, ${asset.type}, "${asset.cache}"`,
        );
        const demo = await get(fixture.origin, '/v2/demo/fixture.wasm');
        check(
          '/v2/demo/*.wasm is application/wasm and cached for a year',
          demo.status === 200 && demo.type === 'application/wasm' && demo.cache === IMMUTABLE,
          `status ${demo.status}, ${demo.type}, "${demo.cache}"`,
        );
      } finally {
        await fixture.close();
      }
    } finally {
      rmSync(fixtureRoot, { recursive: true, force: true });
    }
  } finally {
    await server.close();
  }

  console.log(failed === 0 ? `\nAll ${total} routing checks passed.` : `\n${failed} of ${total} routing checks failed.`);
  return failed === 0 ? 0 : 1;
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
if (isMain) {
  const { values } = parseArgs({
    options: {
      serve: { type: 'boolean', default: false },
      port: { type: 'string', default: '4173' },
    },
  });
  try {
    if (values.serve) {
      assertBuilt();
      const { origin } = await startRoutingServer({ port: Number(values.port) });
      console.log(`Serving dist/ with vercel.json routing at ${origin}`);
    } else {
      process.exitCode = await runChecks();
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
