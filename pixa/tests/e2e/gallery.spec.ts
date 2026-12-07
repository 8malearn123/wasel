import { expect, test } from '@playwright/test';
import { blockingViolations, galleryPages, holdsFocus, openGallery, surfaceColor, watchForErrors } from './support';

for (const { path, name } of galleryPages) {
  for (const theme of ['light', 'dark'] as const) {
    test(`«${name}» has no serious or critical axe violations in ${theme}`, async ({ page }) => {
      const errors = watchForErrors(page);
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await openGallery(page, path);

      // The theme really is on screen: the page background is that theme's surface.
      await expect(page.locator('html')).toHaveCSS('background-color', surfaceColor[theme]);
      // Its link in the gallery's nav says it is the page shown.
      await expect(page.getByRole('navigation', { name: 'أقسام نظام التصميم' }).getByRole('link', { name, exact: true })).toHaveAttribute(
        'aria-current',
        'page',
      );

      const blocking = await blockingViolations(page);
      expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([]);
      expect(errors).toEqual([]);
    });
  }
}

test('the theme switch sets data-theme on <html> and remembers it', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await openGallery(page);
  const html = page.locator('html');
  await expect(html).not.toHaveAttribute('data-theme');

  await page.getByText('داكن', { exact: true }).click();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(html).toHaveCSS('background-color', surfaceColor.dark);
  // The browser's toolbar follows the choice, not the system.
  await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute('content', '#141319');

  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'نظام التصميم' })).toBeVisible();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('radio', { name: 'داكن' })).toBeChecked();

  await page.getByText('كالنظام', { exact: true }).click();
  await expect(html).not.toHaveAttribute('data-theme');
  await expect(html).toHaveCSS('background-color', surfaceColor.light);
});

test('a dark theme chosen on a light system is on screen before any of the app’s code runs', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(() => {
    localStorage.setItem('pixa2:theme', 'dark');
  });
  // No app code at all: only index.html's own script can set it.
  await page.route('**/v2/assets/*.js', (route) => route.abort());
  await page.goto('/v2/');

  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(html).toHaveCSS('background-color', surfaceColor.dark);
  await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute('content', 'dark');
  await expect(page.locator('meta[name="theme-color"]').last()).toHaveAttribute('content', '#141319');
});

test('the dialog takes focus, closes on Escape and gives focus back', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openGallery(page, '/surfaces');
  const trigger = page.getByRole('button', { name: 'أقفل الوردية' });
  await trigger.click();

  const dialog = page.getByRole('dialog', { name: 'أقفل وردية فهد؟' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'أغلق' })).toBeVisible();
  // Base UI moves focus into the dialog on the next frame, so wait for it.
  await expect.poll(() => holdsFocus(dialog)).toBe(true);

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('the menu opens from its button and moves with the arrow keys', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openGallery(page, '/surfaces');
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

for (const { path, name } of galleryPages) {
  test(`every control on «${name}» is a 44px touch target on a phone`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openGallery(page, path);
    const small = await page.evaluate(() => {
      // Base UI's own hidden inputs (aria-hidden) and visually hidden chip inputs are not targets.
      const controls = document.querySelectorAll<HTMLElement>(
        [
          'main button',
          'main a[href]',
          'main [role="checkbox"]',
          'main [role="tab"]',
          'main input:not(.sr-only):not([aria-hidden="true"])',
          'main label:has(> input.sr-only) > span',
        ].join(', '),
      );
      return [...controls]
        .filter((control) => control.getClientRects().length > 0)
        .map((control) => ({ control, box: control.getBoundingClientRect() }))
        .filter(({ box }) => box.height < 44 || box.width < 44)
        .map(
          ({ control, box }) =>
            `${control.tagName.toLowerCase()} «${control.textContent?.trim() || control.getAttribute('aria-label') || ''}» ${Math.round(box.width)}×${Math.round(box.height)}`,
        );
    });
    expect(small).toEqual([]);
  });
}
