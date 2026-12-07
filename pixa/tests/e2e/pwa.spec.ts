import { expect, test } from '@playwright/test';
import { OPENING } from './support';

/*
 * v2 as an installable app (scripts/pwa.ts): its manifest, and its service
 * worker, which the other tests block (playwright.config.ts).
 */
test.use({ serviceWorkers: 'allow' });

test('the manifest installs /v2/ under its own scope, named from the catalog', async ({ page, request }) => {
  await page.goto('/v2/');
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/v2/manifest.webmanifest');

  const response = await request.get('/v2/manifest.webmanifest');
  expect(response.status()).toBe(200);
  const manifest = (await response.json()) as Record<string, unknown>;
  expect(manifest).toMatchObject({
    id: '/v2/',
    start_url: '/v2/',
    scope: '/v2/',
    display: 'standalone',
    lang: 'ar',
    dir: 'rtl',
    name: 'PIXA',
  });

  // The home screen's icons: square, navy to the edges, for Android's mask and for iOS.
  expect(manifest.icons).toContainEqual({ src: '/v2/brand/app-icon-square-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' });
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', '/v2/brand/app-icon-square-180.png');
  for (const icon of ['/v2/brand/app-icon-square-512.png', '/v2/brand/app-icon-square-180.png']) {
    const file = await request.get(icon);
    expect([file.status(), file.headers()['content-type']], icon).toEqual([200, 'image/png']);
  }
});

test('the service worker keeps to /v2/, precaches the shell but not the demo, and opens /v2/ offline', async ({ page, context, baseURL }) => {
  test.setTimeout(180_000);
  await page.goto('/v2/');
  await expect(page.getByRole('heading', { level: 1, name: 'اليوم' })).toBeVisible(OPENING);

  // Registered after the page has loaded; ready once installed, the shell in its cache.
  const scopes = await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    return (await navigator.serviceWorker.getRegistrations()).map((registration) => registration.scope);
  });
  expect(scopes).toEqual([`${baseURL}/v2/`]);

  const cached = await page.evaluate(async () => {
    const names = await caches.keys();
    const precache = names.find((name) => name.includes('precache'));
    const entries = precache === undefined ? [] : await (await caches.open(precache)).keys();
    return { names, paths: entries.map((entry) => new URL(entry.url).pathname) };
  });
  expect(cached.names.every((name) => name.startsWith('pixa2-'))).toBe(true);
  expect(cached.paths).toContain('/v2/index.html');
  expect(cached.paths.some((path) => /^\/v2\/assets\/index-[\w-]+\.js$/.test(path))).toBe(true);
  // Nothing of the demo's: its files, WebAssembly, the database worker and PGlite's file systems.
  const demo = /^\/v2\/demo\/|\.(?:wasm|data)$|\/(?:leader\.worker|opfs-ahp|memfs2opfs|nodefs)-/;
  expect(cached.paths.filter((path) => demo.test(path))).toEqual([]);
  // Nor the dev pages' (/v2/dev/*): the gallery, its demos, the demo's page.
  const dev = /\/(?:gallery-page|foundations|lists-demo|surfaces-demo|demo-page)-/;
  expect(cached.paths.filter((path) => dev.test(path))).toEqual([]);

  // The next load is the worker's, and the demo it opens keeps its files there (the frame runs on the demo);
  // then, offline, any address under /v2/ still opens.
  await page.reload();
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  await expect(page.getByRole('heading', { level: 1, name: 'اليوم' })).toBeVisible(OPENING);
  await context.setOffline(true);
  await page.goto('/v2/inventory/products');
  await expect(page.getByRole('heading', { level: 1, name: 'الأصناف' })).toBeVisible(OPENING);
  await context.setOffline(false);
});

test('the demo opens under the service worker, which keeps its files once fetched, so it opens offline', async ({ page, context }) => {
  test.setTimeout(180_000);
  const ready = page.getByTestId('demo-ready');
  await page.goto('/v2/dev/demo');
  await expect(ready).toBeVisible({ timeout: 60_000 });
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });

  // Under the worker now: the demo's files go through it, into its runtime caches.
  await page.reload();
  await expect(ready).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  // PGlite's WebAssembly and data, from /v2/demo/. (The worker's own script
  // lands in pixa2-assets in Chromium; WebKit keeps it another way.)
  const kept = await page.evaluate(async () =>
    (await (await caches.open('pixa2-demo')).keys()).map((entry) => new URL(entry.url).pathname),
  );
  expect(kept.some((path) => path.endsWith('.wasm'))).toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(ready).toBeVisible({ timeout: 60_000 });
  await context.setOffline(false);
});
