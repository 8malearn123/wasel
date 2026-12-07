import { expect, test } from '@playwright/test';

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
});

test('the service worker keeps to /v2/, precaches the shell but not the demo, and opens /v2/ offline', async ({ page, context, baseURL }) => {
  await page.goto('/v2/');
  await expect(page.getByRole('heading', { level: 1, name: 'اليوم' })).toBeVisible();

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

  // The next load is the worker's; then, offline, any address under /v2/ still opens.
  await page.reload();
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  await context.setOffline(true);
  await page.goto('/v2/inventory/products');
  await expect(page.getByRole('heading', { level: 1, name: 'الأصناف' })).toBeVisible();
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
