import { expect, test, type Locator, type Page } from '@playwright/test';
import { OPENING, said, watchForErrors } from './support';

/*
 * The demo's entry (M0.2, src/app/demo/demo-start.tsx): the welcome a first
 * visit gets over the demo while its database opens, and its two ways in,
 * the ready shop or the visitor's own from scratch, on its 14-day trial in
 * «اليوم», set up from there in «الإعدادات ← المحل».
 */

// A first visit: nothing in this browser yet. Every other spec has answered the welcome (playwright.config.ts).
test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 1440, height: 900 } });

function welcome(page: Page): Locator {
  return page.getByRole('dialog', { name: 'أهلًا بك في PIXA' });
}

function title(page: Page, name: string): Locator {
  return page.getByRole('heading', { level: 1, name, exact: true });
}

async function expectPath(page: Page, path: string) {
  await expect.poll(() => new URL(page.url()).pathname).toBe(path);
}

test('a first visit gets the welcome while the database still opens, over the boot screen', async ({ page }) => {
  // The demo's files held back: its database never opens here.
  await page.context().route('**/v2/demo/**', () => new Promise<void>(() => {}));
  await page.goto('/v2/');
  await expect(welcome(page)).toBeVisible(OPENING);
  await expect(welcome(page)).toContainText('نظام البيع والمخزون والصيانة لمحلات الجوالات.');
  const ways = welcome(page).getByRole('button', { name: /^(جرّب محلًا جاهزًا|ابدأ محلك من الصفر)$/ });
  await expect(ways).toHaveText([/^جرّب محلًا جاهزًا/, /^ابدأ محلك من الصفر/]);
  await expect(page.getByText('نجهّز المحل التجريبي…')).toBeVisible();
  await expect(page.locator('main h1')).toHaveCount(0);
});

test('«جرّب محلًا جاهزًا» opens the ready shop, and the welcome shows once per browser', async ({ page, browserName }) => {
  const errors = watchForErrors(page);
  const started = Date.now();
  await page.goto('/v2/');
  await expect(welcome(page)).toBeVisible(OPENING);
  const welcomed = Date.now() - started;
  // Behind it, the demo opens: the frame's «اليوم» comes in under the welcome.
  await expect(page.locator('main h1')).toHaveText('اليوم', OPENING);
  const opened = Date.now() - started;
  // Measured, not held to: which comes first depends on the device and its connection.
  const times = `${browserName}: the welcome at ${welcomed} ms, the demo open behind it at ${opened} ms`;
  console.log(`[entry] ${times}`);
  test.info().annotations.push({ type: 'opening', description: times });

  await welcome(page).getByRole('button', { name: 'جرّب محلًا جاهزًا' }).click();
  await expect(welcome(page)).toBeHidden();
  await expect(title(page, 'اليوم')).toBeVisible();
  await expect(page.locator('[data-slot="sidebar-account"]')).toContainText('مالك · النخبة للجوالات');

  // Once per browser.
  await page.reload();
  await expect(title(page, 'اليوم')).toBeVisible(OPENING);
  await expect(welcome(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('«ابدأ محلك من الصفر»: the visitor’s shop by its name, on its 14-day trial in «اليوم», set up from there', async ({ page }) => {
  const errors = watchForErrors(page);
  // Wherever the first visit lands, the new shop opens in «اليوم».
  await page.goto('/v2/inventory/products');
  await welcome(page).getByRole('button', { name: 'ابدأ محلك من الصفر' }).click(OPENING);
  const named = page.getByRole('dialog', { name: 'ابدأ محلك من الصفر' });
  const name = named.getByRole('textbox', { name: 'اسم المحل' });
  await expect(name).toBeFocused();
  await named.getByRole('button', { name: 'افتح محلي' }).click();
  await expect(named.getByText('اكتب اسم المحل')).toBeVisible();
  await expect(name).toBeFocused();
  await name.fill('محل التجربة');
  await named.getByRole('button', { name: 'افتح محلي' }).click();

  await expect(page.getByText('محلك جاهز، وتجربته 14 يومًا')).toBeVisible(OPENING);
  await expect(named).toBeHidden();
  await expect(title(page, 'اليوم')).toBeVisible();
  await expectPath(page, '/v2/today');
  await expect(page.locator('[data-slot="sidebar-account"]')).toContainText('مالك · محل التجربة');

  const trial = page.getByRole('region', { name: 'تجربتك المجانية' });
  await expect(trial.getByText(said('باقي 14 يومًا'))).toBeVisible();
  await expect(trial.getByRole('link', { name: 'الإضافات وأسعارها' })).toHaveAttribute('href', '/v2/addons');
  // Not registered for VAT yet: the tax invoice still needs its legal name, CR and address.
  const setup = page.getByRole('region', { name: 'جهّز محلك' });
  const steps = setup.locator('[data-slot="setup-step"]');
  await expect(steps).toHaveCount(3);
  await expect(setup.locator('[data-slot="setup-step"][data-done]')).toHaveCount(0);
  await expect(steps.first()).toContainText(said('ينقص: الاسم النظامي والسجل التجاري والعنوان الوطني.'));
  await expect(page.locator('[data-slot="low-stock-count"]')).toHaveText('لا أصناف');

  // «أكملها»: the shop's profile, saved, and the step done.
  await setup.getByRole('link', { name: 'أكملها' }).click();
  await expect(title(page, 'المحل')).toBeVisible();
  await page.getByRole('textbox', { name: 'الاسم النظامي' }).fill('مؤسسة التجربة التجارية');
  await page.getByRole('textbox', { name: 'السجل التجاري' }).fill('1010654321');
  await page.getByRole('textbox', { name: 'رقم المبنى' }).fill('٢٢٢٢');
  await page.getByRole('textbox', { name: 'الشارع' }).fill('طريق الملك عبدالعزيز');
  await page.getByRole('textbox', { name: 'الحي' }).fill('الملز');
  await page.getByRole('textbox', { name: 'المدينة' }).fill('الرياض');
  await page.getByRole('textbox', { name: 'الرمز البريدي' }).fill('12629');
  await page.getByRole('button', { name: 'احفظ' }).click();
  await expect(page.getByText('حُفظ', { exact: true })).toBeVisible();
  // Kept as the database keeps it: ASCII digits.
  await expect(page.getByRole('textbox', { name: 'رقم المبنى' })).toHaveValue('2222');

  await page.getByRole('navigation', { name: 'الأقسام' }).getByRole('link', { name: 'اليوم' }).click();
  await expect(title(page, 'اليوم')).toBeVisible();
  await expect(setup.locator('[data-slot="setup-step"][data-done]')).toHaveCount(1);
  await expect(steps.first()).toHaveAttribute('data-done', 'true');
  expect(errors).toEqual([]);
});
