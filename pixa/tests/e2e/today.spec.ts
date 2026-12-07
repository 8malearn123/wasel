import { expect, test, type Locator, type Page } from '@playwright/test';
import { OPENING, queryDemo, said, watchForErrors } from './support';

/*
 * «اليوم» (M0.2, src/features/today/today-screen.tsx) on the demo: the plan's
 * limit (under 1.5 s once the database is ready), and its counts, the
 * database's. Its trial is in demo-toolbar.spec.ts (the clock), and a shop
 * from scratch with its checklist in entry.spec.ts.
 */

test.use({ viewport: { width: 1440, height: 900 } });

function title(page: Page, name: string): Locator {
  return page.getByRole('heading', { level: 1, name, exact: true });
}

/** «N أصناف» as the catalog counts in Arabic (today.lowStock.count). */
function lowStockText(count: number): RegExp {
  if (count === 0) return said('لا أصناف');
  if (count === 1) return said('صنف واحد');
  if (count === 2) return said('صنفان');
  const mod = count % 100;
  if (mod >= 3 && mod <= 10) return said(`${count} أصناف`);
  if (mod >= 11) return said(`${count} صنفًا`);
  return said(`${count} صنف`);
}

/** The low-stock lines `get_stock_levels` has for a branch, asked of the database directly. */
async function lowStockIn(page: Page, branchName: string): Promise<number> {
  const session = (await queryDemo(page, 'get_session', {})).data as {
    active: { shop_id: string; branches: { id: string; name: string }[] };
  };
  const branch = session.active.branches.find((one) => one.name === branchName);
  if (branch === undefined) throw new Error(`no branch ${branchName}`);
  const levels = await queryDemo(page, 'get_stock_levels', {
    shop_id: session.active.shop_id,
    branch_id: branch.id,
    low_stock_only: true,
    page: { limit: 200 },
  });
  return (levels.data as { items: unknown[] }).items.length;
}

test('opens in under 1.5 s once the database is ready', async ({ page, browserName }) => {
  const errors = watchForErrors(page);
  // The database open and the frame up, on another screen.
  await page.goto('/v2/settings/shop');
  await expect(title(page, 'المحل')).toBeVisible(OPENING);

  const started = Date.now();
  await page.getByRole('navigation', { name: 'الأقسام' }).getByRole('link', { name: 'اليوم' }).click();
  await expect(page.getByRole('region', { name: 'تجربتك المجانية' })).toContainText(said('باقي 11 يومًا'));
  await expect(page.locator('[data-slot="low-stock-count"]')).toHaveText(/صنف|أصناف/);
  const took = Date.now() - started;
  const times = `${browserName}: «اليوم» in ${took} ms once the database is ready`;
  console.log(`[today] ${times}`);
  test.info().annotations.push({ type: 'today', description: times });
  expect(took).toBeLessThan(1500);
  expect(errors).toEqual([]);
});

test('counts low stock in the branch the member works in, as the database does, and keeps the sales’ places', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('/v2/');
  await expect(title(page, 'اليوم')).toBeVisible(OPENING);
  const count = page.locator('[data-slot="low-stock-count"]');
  const stock = page.getByRole('region', { name: 'المخزون المنخفض' });
  await expect(count).toHaveText(lowStockText(await lowStockIn(page, 'فرع العليا')));
  await expect(stock).toContainText(said('في فرع العليا'));

  await page.getByRole('button', { name: 'الفرع: فرع العليا' }).click();
  await page.getByRole('menu').getByRole('menuitemradio', { name: 'فرع الملز' }).click();
  await expect(stock).toContainText(said('في فرع الملز'));
  // The seed leaves some low there (db/pglite/demo.sql), so the count is the branch's, not a zero anywhere.
  const inMalaz = await lowStockIn(page, 'فرع الملز');
  expect(inMalaz).toBeGreaterThan(0);
  await expect(count).toHaveText(lowStockText(inMalaz));
  await stock.getByRole('link', { name: 'افتح الأصناف' }).click();
  await expect(title(page, 'الأصناف')).toBeVisible();

  await page.goBack();
  // The day's sales: their places, said to be empty, until get_today (M2) fills them.
  const sales = page.getByRole('region', { name: 'مبيعات اليوم' });
  await expect(sales.getByText('لم تصل بعد')).toHaveCount(4);
  await expect(sales).toContainText('تظهر أرقامها هنا في تحديث قادم، مع شاشة البيع.');
  // The ready shop is set up: no checklist.
  await expect(page.getByRole('region', { name: 'جهّز محلك' })).toHaveCount(0);
  expect(errors).toEqual([]);
});
