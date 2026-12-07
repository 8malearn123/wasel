import { expect, test } from '@playwright/test';
import { blockingViolations, holdsFocus, keysKeepFocusIn, openGallery, watchForErrors } from './support';

const OVERLAYS = '/overlays';

for (const { width, height, side } of [
  { width: 390, height: 844, side: 'bottom' },
  { width: 1440, height: 900, side: 'end' },
] as const) {
  test(`at ${width}px the sheet comes from the ${side}, holds focus, closes on Escape and gives focus back`, async ({ page }) => {
    const errors = watchForErrors(page);
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openGallery(page, OVERLAYS);
    const trigger = page.getByRole('button', { name: 'عدّل السعر' });
    await trigger.click();

    const sheet = page.getByRole('dialog', { name: 'عدّل سعر البيع' });
    await expect(sheet).toBeVisible();
    await expect.poll(() => holdsFocus(sheet)).toBe(true);
    // Focus lands on the first frame, while Base UI still holds the sheet at its starting style
    // (off its edge): measure once it has arrived.
    await expect(sheet).not.toHaveAttribute('data-starting-style');
    await expect
      .poll(async () => {
        const settled = await sheet.boundingBox();
        return settled && (side === 'bottom' ? Math.round(settled.y + settled.height) : Math.round(settled.x));
      })
      .toBe(side === 'bottom' ? height : 0);
    const box = await sheet.boundingBox();
    if (!box) throw new Error('the sheet has no box');
    if (side === 'bottom') {
      // Full width, on the bottom edge, its top corners round (22).
      expect(Math.round(box.width)).toBe(width);
      expect(Math.round(box.y + box.height)).toBe(height);
      await expect(sheet).toHaveCSS('border-top-left-radius', '22px');
      await expect(sheet).toHaveCSS('border-bottom-left-radius', '0px');
    } else {
      // Full height, on the left edge (the end, in Arabic), rounded on the side facing the page.
      expect(Math.round(box.x)).toBe(0);
      expect(Math.round(box.height)).toBe(height);
      expect(box.width).toBeLessThanOrEqual(448);
      await expect(sheet).toHaveCSS('border-top-right-radius', '22px');
      await expect(sheet).toHaveCSS('border-top-left-radius', '0px');
    }

    await keysKeepFocusIn(page, sheet, ['Tab', 'Tab', 'Tab', 'Tab', 'Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']);
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(trigger).toBeFocused();
    expect(errors).toEqual([]);
  });
}

test('a sheet’s primary action closes it and says it is done', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openGallery(page, OVERLAYS);
  await page.getByRole('button', { name: 'عدّل السعر' }).click();
  const sheet = page.getByRole('dialog', { name: 'عدّل سعر البيع' });
  await sheet.getByRole('button', { name: 'احفظ السعر' }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('region', { name: 'الإشعارات' })).toContainText('حُفظ السعر');
});

test('a destructive confirm names its action, starts on «تراجع», and is not orange', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openGallery(page, OVERLAYS);
  // The orange of the next action, from the stepper's «التالي» (the page is inert once the dialog opens).
  const orange = await page.getByRole('button', { name: 'التالي' }).evaluate((button) => getComputedStyle(button).backgroundColor);
  const trigger = page.getByRole('button', { name: 'احذف المنتج' });
  await trigger.click();

  const dialog = page.getByRole('alertdialog', { name: 'احذف «كفر MagSafe»؟' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('ولا يمكن استرجاعه');
  await expect(dialog.getByRole('button', { name: 'تراجع' })).toBeFocused();
  const confirm = dialog.getByRole('button', { name: 'احذف المنتج' });
  expect(await confirm.evaluate((button) => getComputedStyle(button).backgroundColor)).not.toBe(orange);

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('a confirm starts on its action; Enter does it, and the toast says it is done', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openGallery(page, OVERLAYS);
  const trigger = page.getByRole('button', { name: 'أقفل الوردية' });
  await trigger.click();
  const dialog = page.getByRole('alertdialog', { name: 'أقفل وردية فهد؟' });
  await expect(dialog.getByRole('button', { name: 'أقفل الوردية' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('region', { name: 'الإشعارات' })).toContainText('أُقفلت الوردية');
  await expect(trigger).toBeFocused();
});

test('a confirm whose action fails stays open, says how to fix it, and closes when it works', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openGallery(page, OVERLAYS);
  await page.getByRole('button', { name: 'أرجع الفاتورة 1284' }).click();
  const dialog = page.getByRole('alertdialog', { name: 'أرجع الفاتورة 1284؟' });
  const confirm = dialog.getByRole('button', { name: 'أرجع الفاتورة' });

  await confirm.click();
  await expect(confirm).toHaveAttribute('aria-busy', 'true');
  const notices = page.getByRole('region', { name: 'الإشعارات' });
  await expect(notices).toContainText('تعذّر إرجاع الفاتورة');
  await expect(notices).toContainText('تأكد منه');
  await expect(dialog).toBeVisible();

  await confirm.click();
  await expect(dialog).toBeHidden();
  await expect(notices).toContainText('أُرجعت الفاتورة');
});

test.describe('toasts', () => {
  test('one at a time: the error replaces the success, and keeps its close button', async ({ page }) => {
    await openGallery(page, OVERLAYS);
    const section = page.locator('section', { has: page.getByRole('heading', { level: 2, name: 'Toast' }) });
    const toasts = page.locator('[data-slot="toast"]:visible');
    await section.getByRole('button', { name: 'احفظ' }).click();
    await expect(toasts).toHaveCount(1);
    await expect(toasts).toContainText('حُفظ');

    await section.getByRole('button', { name: 'خطأ' }).click();
    await expect(toasts).toHaveCount(1);
    await expect(toasts).toContainText('تعذّر حفظ المنتج');
    const blocking = await blockingViolations(page);
    expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([]);

    // Its close button is a real control, for screen readers too.
    await toasts.getByRole('button', { name: 'أغلق' }).click();
    await expect(toasts).toHaveCount(0);
  });

  test('on a phone it sits above the tab bar', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openGallery(page, OVERLAYS);
    await page.getByRole('button', { name: 'احفظ', exact: true }).click();
    const box = await page.locator('[data-slot="toast"]:visible').boundingBox();
    if (!box) throw new Error('no toast');
    // The tab bar is 64px tall; the toast clears it.
    expect(844 - (box.y + box.height)).toBeGreaterThanOrEqual(64);
  });

  test('on a desktop it sits at the bottom of the end side (the left, in Arabic)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openGallery(page, OVERLAYS);
    await page.getByRole('button', { name: 'احفظ', exact: true }).click();
    const box = await page.locator('[data-slot="toast"]:visible').boundingBox();
    if (!box) throw new Error('no toast');
    expect(box.x).toBeLessThan(48);
    expect(900 - (box.y + box.height)).toBeLessThan(48);
  });
});

test('the stepper moves its current step, and on a phone says «الخطوة 2 من 4»', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openGallery(page, OVERLAYS);
  const stepper = page.getByRole('navigation', { name: 'خطوات شراء جهاز من عميل' });
  await expect(stepper).toContainText('الخطوة 2 من 4');
  await expect(stepper.locator('[aria-current="step"]:visible')).toContainText('الجهاز');
  await page.getByRole('button', { name: 'التالي' }).click();
  await expect(stepper).toContainText('الخطوة 3 من 4');
  await expect(stepper.locator('[aria-current="step"]:visible')).toContainText('الفحص');
});
