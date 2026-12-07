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
  expect(cached.paths.filter((path) => path.startsWith('/v2/demo/') || /\.(?:wasm|data)$/.test(path))).toEqual([]);

  // The next load is the worker's; then, offline, any address under /v2/ still opens.
  await page.reload();
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  await context.setOffline(true);
  await page.goto('/v2/inventory/products');
  await expect(page.getByRole('heading', { level: 1, name: 'الأصناف' })).toBeVisible();
  await context.setOffline(false);
});
