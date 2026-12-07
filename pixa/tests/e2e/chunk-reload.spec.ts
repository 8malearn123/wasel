import { expect, test, type Page } from '@playwright/test';
import { ar } from '../../src/i18n/catalogs/ar';
import { OPENING } from './support';

/*
 * A page that outlives its build (src/app/chunk-reload.ts): after a deploy, a
 * page loaded from the build before asks for lazy chunks the host no longer
 * serves. The frame's session (session-root-<hash>.js) is the first lazy
 * chunk every visit asks for. The service worker is blocked here
 * (playwright.config.ts), as on a first visit before it has installed.
 */

const SESSION_CHUNK = '**/v2/assets/session-root-*.js';

/** How many times the page's document was loaded: the first visit, then each reload. */
function countDocuments(page: Page): () => number {
  let documents = 0;
  page.on('request', (request) => {
    if (request.resourceType() === 'document' && request.frame() === page.mainFrame()) documents += 1;
  });
  return () => documents;
}

test('a chunk gone after a deploy: the page loads again once, and opens', async ({ page }) => {
  let missing = 0;
  await page.route(SESSION_CHUNK, async (route) => {
    if (missing > 0) return route.continue();
    missing += 1;
    await route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not found' });
  });
  const documents = countDocuments(page);

  await page.goto('/v2/');
  await expect(page.getByRole('heading', { level: 1, name: 'اليوم' })).toBeVisible(OPENING);
  expect(missing).toBe(1);
  expect(documents()).toBe(2);
  await expect(page.getByRole('heading', { name: ar.shell.routeError.title })).toHaveCount(0);
});

test('a chunk that never loads: one reload, then the error page, never a loop', async ({ page }) => {
  let asked = 0;
  await page.route(SESSION_CHUNK, async (route) => {
    asked += 1;
    await route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not found' });
  });
  const documents = countDocuments(page);

  await page.goto('/v2/');
  await expect(page.getByRole('heading', { level: 1, name: ar.shell.routeError.title })).toBeVisible(OPENING);
  await expect(page.getByRole('link', { name: ar.shell.routeError.action })).toHaveAttribute('href', '/v2/');
  // Time for another reload, if there were one coming.
  await page.waitForTimeout(3_000);
  expect(documents()).toBe(2);
  expect(asked).toBe(2);
  await expect(page.getByRole('heading', { level: 1, name: ar.shell.routeError.title })).toBeVisible();
});
