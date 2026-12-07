import { expect, test, type Page } from '@playwright/test';
import { OPENING } from './support';

/** Where the owner, the demo's first persona, starts (src/app/session-root.tsx). */
const START = 'اليوم';
const NOT_FOUND = 'الصفحة غير موجودة';

/** Collects console errors, uncaught exceptions, failed requests and HTTP errors. */
function watchForProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console error: ${message.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`uncaught: ${error.message}`));
  page.on('requestfailed', (request) => {
    problems.push(`request failed: ${request.url()} (${request.failure()?.errorText ?? 'unknown'})`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) problems.push(`HTTP ${response.status()}: ${response.url()}`);
  });
  return problems;
}

test('/v2/ opens where the owner starts, with no console errors and no failed requests', async ({ page }) => {
  const problems = watchForProblems(page);
  await page.goto('/v2/');

  await expect(page).toHaveURL(/\/v2\/today$/, OPENING);
  await expect(page.getByRole('heading', { level: 1, name: START })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  const logo = page.locator('img[src$="/brand/lockup-horizontal.svg"]');
  await expect(logo).toBeVisible();
  expect(await logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

  await page.waitForLoadState('networkidle');
  expect(problems).toEqual([]);
});

test('/v2 without its slash moves to /v2/, inside the service worker’s scope', async ({ page }) => {
  const response = await page.goto('/v2');

  expect(response?.request().redirectedFrom()?.url()).toMatch(/\/v2$/);
  await expect(page).toHaveURL(/\/v2\/today$/, OPENING);
  await expect(page.getByRole('heading', { level: 1, name: START })).toBeVisible();
});

test('a deep link renders the in-app 404 page, inside the frame', async ({ page }) => {
  const problems = watchForProblems(page);
  const response = await page.goto('/v2/x/y');

  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1, name: NOT_FOUND })).toBeVisible(OPENING);
  // The menu stays, to go elsewhere.
  await expect(page.getByRole('navigation', { name: 'الأقسام' })).toBeVisible();

  await page.getByRole('link', { name: 'ارجع إلى الرئيسية' }).click();
  await expect(page).toHaveURL(/\/v2\/today$/);
  await expect(page.getByRole('heading', { level: 1, name: START })).toBeVisible();
  expect(problems).toEqual([]);
});

test('the design gallery stands outside the frame', async ({ page }) => {
  await page.goto('/v2/dev/ui');

  await expect(page.getByRole('heading', { level: 1, name: 'نظام التصميم' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'الأقسام' })).toHaveCount(0);
});

test('/ still returns v1', async ({ request }) => {
  // Status and HTML only. v1's JavaScript is not run here: it would talk to
  // v1's live Supabase project.
  const response = await request.get('/');

  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toContain('text/html');
  const html = await response.text();
  expect(html).toMatch(/src="\/assets\/index-[^"]+\.js"/);
  expect(html).not.toContain('/v2/assets/');
});
