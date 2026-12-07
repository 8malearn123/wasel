import { expect, test, type Locator, type Page } from '@playwright/test';
import { OPENING, said, watchForErrors } from './support';

/*
 * «الإعدادات ← المحل» (M0.2, src/features/settings/shop-settings-screen.tsx)
 * on the demo: the profile as get_shop has it, what is wrong under its field,
 * update_shop_profile's «حُفظ», and the logo, kept in this browser.
 */

test.use({ viewport: { width: 1440, height: 900 } });

/** A 1×1 PNG. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

function title(page: Page, name: string): Locator {
  return page.getByRole('heading', { level: 1, name, exact: true });
}

function field(page: Page, name: string): Locator {
  return page.getByRole('textbox', { name, exact: true });
}

async function save(page: Page) {
  await page.getByRole('button', { name: 'احفظ', exact: true }).click();
}

test('saves the profile: what is wrong under its field first, then «حُفظ», kept after a reload', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('/v2/settings/shop');
  await expect(title(page, 'المحل')).toBeVisible(OPENING);
  const vat = field(page, 'الرقم الضريبي');
  await expect(field(page, 'اسم المحل')).toHaveValue('النخبة للجوالات');
  await expect(vat).toHaveValue('310123456700003');

  await vat.fill('31012345670000');
  await field(page, 'الرمز البريدي').fill('');
  await save(page);
  await expect(page.getByText('الرقم الضريبي 15 رقمًا، يبدأ بـ3 وينتهي بـ3.')).toBeVisible();
  await expect(page.getByText(said('اكتب الرمز البريدي.'))).toBeVisible();
  await expect(vat).toHaveAttribute('aria-invalid', 'true');
  await expect(vat).toBeFocused();

  // Arabic-Indic digits, as an Arabic keyboard types them.
  await vat.fill('٣١٠١٢٣٤٥٦٧٠٠٠٠٣');
  await field(page, 'الرمز البريدي').fill('12211');
  await field(page, 'اسم المحل').fill('النخبة للجوالات والإكسسوارات');
  await save(page);
  await expect(page.getByText('حُفظ', { exact: true })).toBeVisible();
  await expect(vat).toHaveValue('310123456700003');
  await expect(vat).not.toHaveAttribute('aria-invalid');
  // The frame's session follows: the account line names the shop by its new name.
  await expect(page.locator('[data-slot="sidebar-account"]')).toContainText('مالك · النخبة للجوالات والإكسسوارات');

  await page.reload();
  await expect(field(page, 'اسم المحل')).toHaveValue('النخبة للجوالات والإكسسوارات', OPENING);
  expect(errors).toEqual([]);
});

test('the logo: checked, kept in this browser, shown after a reload, and removed', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('/v2/settings/shop');
  await expect(title(page, 'المحل')).toBeVisible(OPENING);
  const logo = page.locator('[data-slot="logo-field"]');
  const input = page.locator('[data-slot="logo-input"]');
  await expect(logo).toContainText('لا شعار بعد');
  await expect(logo).toContainText('في الديمو تبقى الصورة في هذا المتصفح.');

  await input.setInputFiles({ name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg/>') });
  await expect(logo.getByRole('alert')).toHaveText('اختر صورة PNG أو JPG أو WebP.');
  await input.setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: PNG });
  const image = logo.getByRole('img', { name: said('شعار النخبة للجوالات') });
  await expect(image).toBeVisible();
  await save(page);
  await expect(page.getByText('حُفظ', { exact: true })).toBeVisible();

  await page.reload();
  await expect(image).toBeVisible(OPENING);
  expect(await image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);

  await logo.getByRole('button', { name: 'أزل الشعار' }).click();
  await expect(logo).toContainText('لا شعار بعد');
  await save(page);
  await expect(page.getByText('حُفظ', { exact: true })).toBeVisible();
  await page.reload();
  await expect(field(page, 'اسم المحل')).toBeVisible(OPENING);
  await expect(logo).toContainText('لا شعار بعد');
  expect(errors).toEqual([]);
});
