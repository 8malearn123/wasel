import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page } from '@playwright/test';

export const GALLERY = '/v2/dev/ui';

/** The gallery's pages: the path under /v2/dev/ui, and the name of its link. */
export const galleryPages = [
  { path: '', name: 'الأساس' },
  { path: '/components', name: 'المكوّنات' },
  { path: '/surfaces', name: 'الأسطح والطبقات' },
  { path: '/lists', name: 'القوائم' },
  { path: '/server-lists', name: 'القوائم من الخادم' },
  { path: '/overlays', name: 'الأوراق والتنبيهات' },
  { path: '/input', name: 'الإدخال والمسح' },
  { path: '/access', name: 'الوصول والإضافات' },
] as const;

/** The page background of each theme (the surface token). */
export const surfaceColor = { light: 'rgb(241, 241, 245)', dark: 'rgb(20, 19, 25)' } as const;

/** Console errors and uncaught exceptions. */
export function watchForErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console error: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`uncaught: ${error.message}`));
  return errors;
}

/** Opens a gallery page and waits for its own sections (they load lazily) and the font. */
export async function openGallery(page: Page, path = '') {
  await page.goto(`${GALLERY}${path}`);
  await expect(page.getByRole('heading', { level: 1, name: 'نظام التصميم' })).toBeVisible();
  await expect(page.locator('main h2').first()).toBeVisible();
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

/**
 * axe's serious and critical violations, WCAG 2.2 AA and best practice.
 * Base UI's focus guards around an open popup are left out: in WebKit they
 * are unnamed `role="button"` spans on purpose, so VoiceOver's cursor
 * triggers the focus trap (@base-ui/react utils/FocusGuard).
 */
export async function blockingViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .exclude('[data-base-ui-focus-guard]')
    .analyze();
  return results.violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map((violation) => ({
      rule: violation.id,
      impact: violation.impact,
      help: violation.help,
      targets: violation.nodes.map((node) => node.target.join(' ')).slice(0, 5),
    }));
}

/** Whether focus is inside an element. */
export function holdsFocus(locator: Locator): Promise<boolean> {
  return locator.evaluate((element) => element.contains(document.activeElement));
}

/**
 * Presses each key in turn and checks that focus stays inside a modal. Tab
 * past either end lands on Base UI's focus guard, just outside the popup,
 * which hands focus back on the next animation frame: so wait for it, rather
 * than read the very moment after the key.
 */
export async function keysKeepFocusIn(page: Page, modal: Locator, keys: readonly string[]) {
  for (const key of keys) {
    await page.keyboard.press(key);
    await expect.poll(() => holdsFocus(modal), { message: `focus left after ${key}` }).toBe(true);
  }
}
