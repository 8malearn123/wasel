import { expect, test, type Page } from '@playwright/test';
import { ar } from '../../src/i18n/catalogs/ar';

/*
 * The demo's database in the browser (plan 3.4, docs/spikes/pglite.md): the
 * snapshot boots, a command commits and survives a reload, and two tabs share
 * one leader that hands over when its tab closes. Every test gets a fresh
 * browser context, so IndexedDB starts empty: the first opening is cold.
 */

const DEMO = '/v2/dev/demo';
/** The seed's shop (db/pglite/demo.sql). */
const SEED_SHOP = 'النخبة للجوالات';
/** A cold opening fetches ~30 MB from the local server and loads the snapshot. */
const OPENING = { timeout: 60_000 };

test.describe.configure({ timeout: 120_000 });

async function openDemo(page: Page): Promise<void> {
  await page.goto(DEMO);
  await expect(page.getByTestId('demo-ready')).toBeVisible(OPENING);
}

async function openMs(page: Page): Promise<number> {
  const text = (await page.getByTestId('demo-open-ms').textContent()) ?? '';
  return Number(text.replace(/[^\d]/g, ''));
}

async function rename(page: Page, name: string): Promise<void> {
  const field = page.getByLabel(ar.demo.shopName);
  await field.fill(name);
  await page.getByRole('button', { name: ar.actions.save.label }).click();
  await expect(page.getByTestId('demo-shop-name')).toHaveText(name);
}

test('opens the snapshot, then this browser’s copy', async ({ page, browserName }) => {
  await openDemo(page);
  await expect(page.getByTestId('demo-ready')).toHaveText(ar.demo.fromSnapshot);
  await expect(page.getByTestId('demo-shop-name')).toHaveText(SEED_SHOP);
  await expect(page.getByTestId('demo-persona')).toHaveText(ar.roles.owner);
  await expect(page.getByTestId('demo-leader')).toHaveAttribute('data-leader', 'true');
  const cold = await openMs(page);

  await page.reload();
  await expect(page.getByTestId('demo-ready')).toHaveText(ar.demo.fromBrowser, OPENING);
  const warm = await openMs(page);
  console.log(`[demo] ${browserName}: cold opening ${cold} ms, warm ${warm} ms`);
  test.info().annotations.push({ type: 'opening', description: `${browserName}: cold ${cold} ms, warm ${warm} ms` });
});

test('a command commits, and the reload keeps it', async ({ page }) => {
  await openDemo(page);
  const name = `محل التجربة ${Date.now() % 10_000}`;
  await rename(page, name);
  await expect(page.getByTestId('demo-done')).toHaveText(ar.actions.save.done);

  await page.reload();
  await expect(page.getByTestId('demo-ready')).toHaveText(ar.demo.fromBrowser, OPENING);
  await expect(page.getByTestId('demo-shop-name')).toHaveText(name);
});

/** The database's now on the page (useNow), in epoch milliseconds. */
async function clockNow(page: Page): Promise<number> {
  return Number(await page.getByTestId('demo-clock').getAttribute('data-now'));
}

test('the clock moves a day, and starting over brings back the snapshot', async ({ page }) => {
  await openDemo(page);
  await rename(page, 'اسم مؤقت');
  await page.getByRole('button', { name: ar.roles.cashier, exact: true }).click();
  await expect(page.getByTestId('demo-persona')).toHaveText(ar.roles.cashier);

  const before = await clockNow(page);
  await page.getByRole('button', { name: ar.demo.advanceDay.label }).click();
  await expect(page.getByTestId('demo-done')).toHaveText(ar.demo.advanceDay.done);
  await expect.poll(async () => (await clockNow(page)) - before).toBeGreaterThanOrEqual(86_400_000);
  expect((await clockNow(page)) - before).toBeLessThan(86_400_000 + 60_000);

  await page.getByRole('button', { name: ar.demo.reset.label }).click();
  await expect(page.getByTestId('demo-done')).toHaveText(ar.demo.reset.done, OPENING);
  await expect(page.getByTestId('demo-ready')).toHaveText(ar.demo.fromSnapshot);
  await expect(page.getByTestId('demo-shop-name')).toHaveText(SEED_SHOP);
  await expect(page.getByTestId('demo-persona')).toHaveText(ar.roles.owner);
  // Back to the moment the snapshot was seeded (D25), give or take the test's own time.
  await expect.poll(async () => Math.abs((await clockNow(page)) - before)).toBeLessThan(60_000);
});

test('an error reads in the app’s language, and follows a switch', async ({ page }) => {
  await openDemo(page);
  await page.getByRole('button', { name: ar.roles.cashier, exact: true }).click();
  await expect(page.getByTestId('demo-persona')).toHaveText(ar.roles.cashier);

  // A cashier may not change the shop: the database says permission_denied.
  await page.getByLabel(ar.demo.shopName).fill('ممنوع');
  await page.getByRole('button', { name: ar.actions.save.label }).click();
  const heading = page.getByRole('heading', { level: 3 });
  await expect(heading).toContainText('لا تملك صلاحية');
  await expect(heading).toContainText('shop.settings');
  await expect(page.getByText(ar.errors.permission_denied.hint)).toBeVisible();

  await page.getByRole('button', { name: 'English' }).click();
  await expect(heading).toHaveText('You do not have the "shop.settings" permission.');
  await expect(page.getByTestId('demo-shop-name')).toHaveText(SEED_SHOP);
});

test('two tabs share one leader, see each other’s commands, and hand over', async ({ context }) => {
  const first = await context.newPage();
  await openDemo(first);
  await expect(first.getByTestId('demo-leader')).toHaveAttribute('data-leader', 'true');

  const second = await context.newPage();
  await openDemo(second);
  await expect(second.getByTestId('demo-leader')).toHaveAttribute('data-leader', 'false');

  // A command in the follower runs in the leader, and the leader's tab refetches.
  await rename(second, 'من التبويب الثاني');
  await expect(first.getByTestId('demo-shop-name')).toHaveText('من التبويب الثاني');

  // The persona is the browser's: a switch in one tab reaches the other.
  await second.getByRole('button', { name: ar.roles.manager, exact: true }).click();
  await expect(first.getByTestId('demo-persona')).toHaveText(ar.roles.manager);
  await second.getByRole('button', { name: ar.roles.owner, exact: true }).click();
  await expect(first.getByTestId('demo-persona')).toHaveText(ar.roles.owner);

  // The leader's tab goes away: the other takes the lock and opens IndexedDB.
  await first.close();
  await expect(second.getByTestId('demo-leader')).toHaveAttribute('data-leader', 'true', OPENING);
  await rename(second, 'بعد التسليم');
  await second.reload();
  await expect(second.getByTestId('demo-shop-name')).toHaveText('بعد التسليم', OPENING);
});
