import { expect, test } from '@playwright/test';
import { OPENING } from './support';

/** Where the owner, the demo's first persona, starts, in each language. */
const HOME_AR = 'اليوم';
const HOME_EN = 'Today';

/** The English catalog's own chunk (src/i18n/catalogs/en.ts). */
const ENGLISH_CHUNK = /\/v2\/assets\/en-[\w-]+\.js$/;

test('switching to English turns /v2 left to right, and the next visit stays English', async ({ page }) => {
  const englishRequests: string[] = [];
  page.on('request', (request) => {
    if (ENGLISH_CHUNK.test(request.url())) englishRequests.push(request.url());
  });
  const html = page.locator('html');

  await page.goto('/v2/');
  await expect(page.getByRole('heading', { level: 1, name: HOME_AR })).toBeVisible(OPENING);
  await expect(html).toHaveAttribute('dir', 'rtl');
  // Arabic never fetches English.
  expect(englishRequests).toEqual([]);

  // The language is in the account's menu, at the foot of the sidebar.
  await page.getByRole('button', { name: /عبدالله/ }).click();
  await page.getByRole('menuitem', { name: 'English' }).click();
  await expect(page.getByRole('heading', { level: 1, name: HOME_EN })).toBeVisible();
  await expect(html).toHaveAttribute('dir', 'ltr');
  await expect(html).toHaveAttribute('lang', 'en');
  expect(englishRequests).toHaveLength(1);

  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: HOME_EN })).toBeVisible(OPENING);
  await expect(html).toHaveAttribute('dir', 'ltr');

  await page.getByRole('button', { name: /عبدالله/ }).click();
  await page.getByRole('menuitem', { name: 'العربية' }).click();
  await expect(page.getByRole('heading', { level: 1, name: HOME_AR })).toBeVisible();
  await expect(html).toHaveAttribute('dir', 'rtl');
  await expect(html).toHaveAttribute('lang', 'ar');
});

test('a returning English visitor has lang and dir before any of the app’s code runs', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('pixa2:lang', 'en');
  });
  // No app code at all: only index.html's own script can set them.
  await page.route('**/v2/assets/*.js', (route) => route.abort());
  await page.goto('/v2/');

  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
});
