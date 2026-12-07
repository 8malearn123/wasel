import { expect, test, type Locator, type Page } from '@playwright/test';
import { actAs, demoOpening, demoToolbar, OPENING, runDemoTool, watchForErrors } from './support';

/*
 * The frame's session (M0.1, src/app/session-root.tsx): /v2/ opens the demo
 * and works in its shop as one of its five personas, the one this browser
 * keeps. The boot screen while its database opens, and why when it cannot;
 * the personas and starting over, from the demo's toolbar. frame.spec.ts has
 * what each persona sees; demo-toolbar.spec.ts the rest of the toolbar.
 */

const SHOP = 'النخبة للجوالات';
const BOOT_LINE = 'نجهّز المحل التجريبي…';
const READ_ONLY = 'المحل في وضع القراءة لأن الاشتراك متوقف';

const OWNER_SECTIONS = ['اليوم', 'البيع', 'المبيعات', 'الصيانة', 'المخزون', 'العملاء', 'التقارير', 'المتجر الإلكتروني', 'الإضافات', 'الإعدادات'];
const CASHIER_SECTIONS = ['اليوم', 'البيع', 'المبيعات', 'الصيانة', 'المخزون', 'العملاء', 'المتجر الإلكتروني', 'الإعدادات'];

// The sidebar, and the account at its foot.
test.use({ viewport: { width: 1440, height: 900 } });

function title(page: Page, name: string): Locator {
  return page.getByRole('heading', { level: 1, name, exact: true });
}

function sections(page: Page): Locator {
  return page.getByRole('navigation', { name: 'الأقسام' });
}

function account(page: Page): Locator {
  return page.locator('[data-slot="sidebar-account"]');
}

async function expectPath(page: Page, path: string) {
  await expect.poll(() => new URL(page.url()).pathname).toBe(path);
}

/** The links and buttons inside, in this order, by the names they are read by. */
async function expectControls(scope: Locator, names: readonly string[]) {
  const controls = scope.locator('a[href], button');
  await expect(controls).toHaveCount(names.length);
  for (const [index, name] of names.entries()) await expect(controls.nth(index)).toHaveAccessibleName(name);
}

/** Holds back the demo's files (its engine and snapshot) until released. */
async function holdDemoFiles(page: Page): Promise<() => void> {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.context().route('**/v2/demo/**', async (route) => {
    await held;
    await route.continue();
  });
  return release;
}

test('/v2/ opens the demo: the boot screen while its database opens, then «النخبة للجوالات» with the owner’s sections', async ({ page }) => {
  const errors = watchForErrors(page);
  const release = await holdDemoFiles(page);
  await page.goto('/v2/');

  // Quiet: the brand, then, past half a second, the one line of what it waits for. Nothing else.
  await expect(page.getByRole('img', { name: 'PIXA' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText(BOOT_LINE);
  await expect(page.getByRole('heading')).toHaveCount(0);
  await expect(page.getByRole('button')).toHaveCount(0);
  release();

  await expect(title(page, 'اليوم')).toBeVisible(OPENING);
  await expectPath(page, '/v2/today');
  await expect(account(page)).toContainText('عبدالله');
  await expect(account(page)).toContainText(`مالك · ${SHOP}`);
  await expectControls(sections(page), OWNER_SECTIONS);
  expect(errors).toEqual([]);
});

test('/v2?as=… changes nothing: the demo acts as the persona this browser keeps', async ({ page }) => {
  await page.goto('/v2?as=cashier');
  await expect(title(page, 'اليوم')).toBeVisible(OPENING);
  await expectPath(page, '/v2/today');
  await expect(account(page)).toContainText(`مالك · ${SHOP}`);
  await expectControls(sections(page), OWNER_SECTIONS);
});

test('acting as the cashier changes the sections and where the frame starts, in every tab, and back as the owner', async ({ context }) => {
  const first = await context.newPage();
  const errors = watchForErrors(first);
  await first.goto('/v2/');
  await expect(title(first, 'اليوم')).toBeVisible(OPENING);
  const second = await context.newPage();
  await second.goto('/v2/reports/vat');
  await expect(title(second, 'الضريبة')).toBeVisible(OPENING);

  // The demo has no sign-in, so the account menu has no way out of one.
  await account(first).getByRole('button').click();
  await expect(first.getByRole('menuitem', { name: 'سجّل الخروج' })).toHaveCount(0);
  await first.keyboard.press('Escape');

  // The demo's toolbar: the five personas, the one acting now checked.
  await demoToolbar(first).getByRole('button', { name: 'مالك، بدّل الدور' }).click();
  const menu = first.getByRole('menu');
  await expect(menu.getByRole('menuitemradio')).toHaveText(['جرّب كمالك', 'جرّب كمدير', 'جرّب ككاشير', 'جرّب كفني', 'جرّب كمحاسب']);
  await expect(menu.getByRole('menuitemradio', { name: 'جرّب كمالك' })).toBeChecked();
  await menu.getByRole('menuitemradio', { name: 'جرّب ككاشير' }).click();

  await expect(title(first, 'البيع')).toBeVisible();
  await expectPath(first, '/v2/sell');
  await expect(first.getByText('تجرّب الآن ككاشير')).toBeVisible();
  // Full-screen selling keeps the toolbar, so the cashier can switch without leaving the sale.
  await expect(demoToolbar(first).getByRole('button', { name: 'كاشير، بدّل الدور' })).toBeVisible();
  // The persona is the browser's (D31): the other tab acts as the cashier too, from where the cashier starts.
  await expect(title(second, 'البيع')).toBeVisible();
  await expectPath(second, '/v2/sell');

  // Out of selling, the cashier's sections: their own way out, not the owner's last screen.
  await first.getByRole('link', { name: 'اخرج من البيع' }).click();
  await expect(title(first, 'الفواتير')).toBeVisible();
  await expectControls(sections(first), CASHIER_SECTIONS);
  await expect(account(first)).toContainText(`كاشير · ${SHOP}`);

  // And it stays the cashier's after a reload.
  await first.reload();
  await expect(title(first, 'الفواتير')).toBeVisible(OPENING);
  await expect(account(first)).toContainText(`كاشير · ${SHOP}`);

  // Back as the owner: where the owner starts, in every tab, the one that opened as the owner too (its first
  // session is the owner's again, never the cashier's, who starts in selling).
  await demoToolbar(first).getByRole('button', { name: 'كاشير، بدّل الدور' }).click();
  await first.getByRole('menuitemradio', { name: 'جرّب كمالك' }).click();
  await expect(title(first, 'اليوم')).toBeVisible();
  await expectPath(first, '/v2/today');
  await expectControls(sections(first), OWNER_SECTIONS);
  await expect(title(second, 'اليوم')).toBeVisible();
  await expectPath(second, '/v2/today');
  expect(errors).toEqual([]);
});

test('a reload opens this browser’s copy of the demo, fast', async ({ page, browserName }) => {
  const errors = watchForErrors(page);
  let started = Date.now();
  await page.goto('/v2/');
  await expect(title(page, 'اليوم')).toBeVisible(OPENING);
  const cold = Date.now() - started;
  expect((await demoOpening(page)).from).toBe('snapshot');

  started = Date.now();
  await page.reload();
  // The engine from the HTTP cache, the database from IndexedDB: no snapshot, and the start screen in seconds
  // (under one on a quiet machine; the margin is for a busy one, WebKit's warm reload took 5 s at a load of 30).
  await expect(title(page, 'اليوم')).toBeVisible({ timeout: 10_000 });
  const warm = Date.now() - started;
  expect((await demoOpening(page)).from).toBe('browser');
  const times = `${browserName}: cold ${cold} ms, reload ${warm} ms to «اليوم»`;
  console.log(`[frame] ${times}`);
  test.info().annotations.push({ type: 'opening', description: times });
  expect(errors).toEqual([]);
});

test('starting over asks first, the way back focused, then brings back the demo as it was, as the owner', async ({ page, context }) => {
  const errors = watchForErrors(page);
  await actAs(context, 'manager');
  await page.goto('/v2/');
  await expect(title(page, 'اليوم')).toBeVisible(OPENING);
  await expect(account(page)).toContainText(`مدير · ${SHOP}`);
  // Something to undo: the plan lapses.
  await runDemoTool(page, 'demo_toggle_addon', { addon_key: 'base', state: 'lapsed' });
  await expect(page.getByText(READ_ONLY)).toBeVisible();

  await demoToolbar(page).getByRole('button', { name: 'ابدأ الديمو من جديد' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'ابدأ الديمو من جديد؟' });
  await expect(confirm).toBeVisible();
  // It cannot be undone: the way back has the focus, and keeps everything as it is.
  await expect(confirm.getByRole('button', { name: 'تراجع' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(confirm).toBeHidden();
  await expect(page.getByText(READ_ONLY)).toBeVisible();

  await demoToolbar(page).getByRole('button', { name: 'ابدأ الديمو من جديد' }).click();
  // The ready shop, unless another is chosen.
  await expect(confirm.getByRole('radio', { name: /المحل الجاهز/ })).toBeChecked();
  await confirm.getByRole('button', { name: 'ابدأ الديمو من جديد' }).click();
  await expect(page.getByText('بدأ الديمو من جديد بالمحل الجاهز', { exact: true })).toBeVisible(OPENING);
  await expect(confirm).toBeHidden();
  await expect(account(page)).toContainText(`مالك · ${SHOP}`);
  await expect(title(page, 'اليوم')).toBeVisible();
  await expect(page.getByText(READ_ONLY)).toHaveCount(0);
  expect((await demoOpening(page)).from).toBe('snapshot');
  expect(errors).toEqual([]);
});

test('a demo that cannot open here says why, and «أعد التحميل» tries again', async ({ page }) => {
  await page.context().route('**/v2/demo/**', (route) => route.abort());
  await page.goto('/v2/');
  await expect(page.getByRole('heading', { level: 1, name: 'تعذّر تشغيل الديمو في هذا المتصفح.' })).toBeVisible(OPENING);
  await expect(page.getByText('أعد تحميل الصفحة. وإن تكرر، فافتحه في نافذة غير خاصة أو في متصفح آخر.')).toBeVisible();

  await page.context().unroute('**/v2/demo/**');
  await page.getByRole('button', { name: 'أعد التحميل' }).click();
  await expect(title(page, 'اليوم')).toBeVisible(OPENING);
});
