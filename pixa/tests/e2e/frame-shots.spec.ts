import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

/**
 * Screenshots of the frame for review (plan 2.5): each role's start, search,
 * the branch switcher and read-only mode at the plan's widths, in light and
 * dark; «المزيد» and «مسح» where the tab bar has them; the sidebar with two
 * branches, and scrolled, where it has the room. Off unless PIXA_SHOTS_DIR
 * says where to write them:
 *
 *   PIXA_SHOTS_DIR=/tmp/shots npx playwright test tests/e2e/frame-shots.spec.ts --project=chromium
 */
const shotsDir = process.env.PIXA_SHOTS_DIR;
const sizes = [
  { width: 390, height: 844 },
  { width: 834, height: 1112 },
  { width: 1024, height: 768 },
  { width: 1180, height: 820 },
  // A shop's laptop, once the browser's bars are counted.
  { width: 1366, height: 657 },
  { width: 1440, height: 900 },
] as const;
const phones = sizes.filter(({ width }) => width < 1024);
const sidebars = sizes.filter(({ width }) => width >= 1024);
const themes = ['light', 'dark'] as const;
const roles = ['owner', 'manager', 'cashier', 'technician', 'accountant', 'custom'] as const;

const out = (name: string) => path.join(shotsDir ?? '.', `${name}.png`);

// Chromium's stand-in camera, a moving test card, for «مسح» (a browser option: for the whole file).
test.use({ launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] } });

/** Opens a fixture session, and waits for its screen and the font. */
async function open(page: Page, query: string) {
  await page.goto(`/v2/?${query}`);
  await expect(page.locator('main h1').first()).toBeVisible();
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

async function settle(page: Page) {
  // Past the 250ms enter and exit motion, and the frame after.
  await page.waitForTimeout(400);
}

/** The states that show after a tap, by name: how to reach each, at which widths. */
const states: { slug: string; query: string; widths: readonly (typeof sizes)[number][]; open: (page: Page) => Promise<void> }[] = [
  {
    slug: 'search',
    query: 'as=owner',
    widths: sizes,
    open: async (page) => {
      await page.keyboard.press('ControlOrMeta+KeyK');
      const search = page.getByRole('dialog', { name: 'ابحث في PIXA' });
      await search.getByRole('combobox').fill('مخزون');
      await expect(search.getByRole('option').first()).toBeVisible();
    },
  },
  {
    slug: 'branch',
    query: 'as=owner&branches=3',
    widths: sizes,
    open: async (page) => {
      await page.getByRole('button', { name: /^الفرع: / }).click();
      await expect(page.getByRole('menu')).toBeVisible();
    },
  },
  {
    slug: 'read-only',
    query: 'as=owner&shop=read_only',
    widths: sizes,
    open: async () => {},
  },
  {
    slug: 'more',
    query: 'as=owner',
    widths: phones,
    open: async (page) => {
      await page.getByRole('navigation', { name: 'الأقسام' }).getByRole('button', { name: 'المزيد' }).click();
      await expect(page.getByRole('dialog', { name: 'المزيد' })).toBeVisible();
    },
  },
  {
    slug: 'sidebar-owner-two-branches',
    query: 'as=owner&branches=2',
    widths: sidebars,
    open: async () => {},
  },
  {
    slug: 'sidebar-manager-two-branches',
    query: 'as=manager&branches=2',
    widths: sidebars,
    open: async () => {},
  },
  {
    // The list at its end: the line under the head, none over the account.
    slug: 'sidebar-scrolled',
    query: 'as=owner&branches=2',
    widths: sidebars,
    open: async (page) => {
      await page.getByRole('navigation', { name: 'الأقسام' }).evaluate((nav) => nav.scrollTo({ top: nav.scrollHeight }));
    },
  },
  {
    slug: 'scan-no-camera',
    query: 'as=owner',
    widths: phones,
    open: async (page) => {
      // A device without one: the reader says so, and the field stays.
      await page.evaluate(() => {
        navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('No camera', 'NotFoundError'));
      });
      await page.getByRole('navigation', { name: 'الأقسام' }).getByRole('button', { name: 'مسح' }).click();
      await expect(page.getByRole('dialog', { name: 'مسح' }).getByRole('alert')).toBeVisible();
    },
  },
];

test.describe('frame screenshots', () => {
  test.skip(!shotsDir, 'Set PIXA_SHOTS_DIR to write the frame screenshots.');

  for (const theme of themes) {
    for (const size of sizes) {
      for (const role of roles) {
        test(`${role}'s start, ${theme}, ${size.width}px`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
          await page.setViewportSize(size);
          await open(page, `as=${role}`);
          await settle(page);
          await page.screenshot({ path: out(`start-${role}-${size.width}-${theme}`) });
        });
      }
    }

    for (const state of states) {
      for (const size of state.widths) {
        test(`${state.slug}, ${theme}, ${size.width}px`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
          await page.setViewportSize(size);
          await open(page, state.query);
          await state.open(page);
          await settle(page);
          await page.screenshot({ path: out(`${state.slug}-${size.width}-${theme}`) });
        });
      }
    }
  }

  test.describe('with a camera', () => {
    test.use({ permissions: ['camera'] });

    for (const theme of themes) {
      for (const size of phones) {
        test(`scan, ${theme}, ${size.width}px`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
          await page.setViewportSize(size);
          await open(page, 'as=owner');
          await page.getByRole('navigation', { name: 'الأقسام' }).getByRole('button', { name: 'مسح' }).click();
          await expect(page.getByRole('dialog', { name: 'مسح' }).locator('video')).toBeVisible();
          // The first frames, and the reader started on them.
          await page.waitForTimeout(1200);
          await page.screenshot({ path: out(`scan-${size.width}-${theme}`) });
        });
      }
    }
  });
});
