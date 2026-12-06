import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const GALLERY = '/v2/dev/ui';
const TITLE = 'نظام التصميم';

/** Console errors and uncaught exceptions. */
function watchForErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console error: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`uncaught: ${error.message}`));
  return errors;
}

async function openGallery(page: Page) {
  await page.goto(GALLERY);
  await expect(page.getByRole('heading', { level: 1, name: TITLE })).toBeVisible();
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

for (const theme of ['light', 'dark'] as const) {
  test(`the gallery has no serious or critical axe violations in ${theme}`, async ({ page }) => {
    const errors = watchForErrors(page);
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await openGallery(page);

    // The theme really is on screen: the page background is that theme's surface.
    const surface = theme === 'light' ? 'rgb(241, 241, 245)' : 'rgb(20, 19, 25)';
    await expect(page.locator('html')).toHaveCSS('background-color', surface);

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
      .analyze();
    const blocking = results.violations
      .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
      .map((violation) => ({
        rule: violation.id,
        impact: violation.impact,
        help: violation.help,
        targets: violation.nodes.map((node) => node.target.join(' ')).slice(0, 5),
      }));
    expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test('the theme switch sets data-theme on <html> and remembers it', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await openGallery(page);
  const html = page.locator('html');
  await expect(html).not.toHaveAttribute('data-theme');

  await page.getByText('داكن', { exact: true }).click();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(20, 19, 25)');

  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: TITLE })).toBeVisible();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('radio', { name: 'داكن' })).toBeChecked();

  await page.getByText('كالنظام', { exact: true }).click();
  await expect(html).not.toHaveAttribute('data-theme');
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(241, 241, 245)');
});

test('the dialog takes focus, closes on Escape and gives focus back', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openGallery(page);
  const trigger = page.getByRole('button', { name: 'أقفل الوردية' });
  await trigger.click();

  const dialog = page.getByRole('dialog', { name: 'أقفل وردية فهد؟' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'أغلق' })).toBeVisible();
  expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('the menu opens from its button and moves with the arrow keys', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openGallery(page);
  const section = page.locator('section', { has: page.getByRole('heading', { level: 2, name: 'الطبقات العائمة' }) });
  await section.getByRole('button', { name: 'المزيد' }).click();

  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'عدّل سعر التكلفة' })).toBeDisabled();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitem', { name: 'اطبع الملصق' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
});

test('every control on a phone is a 44px touch target', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openGallery(page);
  const small = await page.evaluate(() => {
    const controls = document.querySelectorAll<HTMLElement>(
      'main button, main a[href], main input:not(.sr-only), main [role="tab"], main label:has(> input.sr-only) > span',
    );
    return [...controls]
      .filter((control) => control.getClientRects().length > 0)
      .map((control) => ({ control, box: control.getBoundingClientRect() }))
      .filter(({ box }) => box.height < 44 || box.width < 44)
      .map(({ control, box }) => `${control.tagName.toLowerCase()} «${control.textContent?.trim() || control.getAttribute('aria-label') || ''}» ${Math.round(box.width)}×${Math.round(box.height)}`);
  });
  expect(small).toEqual([]);
});
