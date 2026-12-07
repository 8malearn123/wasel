import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { DemoPersona } from '../../src/backend/adapters/pglite/demo-db.generated';
import { actAs, OPENING, runDemoTool } from './support';

/**
 * Screenshots of the frame on the demo, for review (plan 2.5, M0.1): each
 * persona's start at the plan's widths, in light and dark; the boot screen
 * and why the demo could not open; search on the demo's records, the branch
 * menu and read-only mode; the account's menu, the demo toolbar's menus and
 * starting over's confirmation; «المزيد» and «مسح» where the tab bar has them; the sidebar
 * scrolled where it has the room. Off unless PIXA_SHOTS_DIR says where to
 * write them:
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
type Size = (typeof sizes)[number];
/** The four widths the plan draws the frame at. */
const planWidths = sizes.filter(({ width }) => [390, 834, 1180, 1440].includes(width));
const phones = sizes.filter(({ width }) => width < 1024);
const sidebars = sizes.filter(({ width }) => width >= 1024);
const themes = ['light', 'dark'] as const;
const personas: readonly DemoPersona[] = ['owner', 'manager', 'cashier', 'technician', 'accountant'];

const out = (name: string) => path.join(shotsDir ?? '.', `${name}.png`);

// Chromium's stand-in camera, a moving test card, for «مسح» (a browser option: for the whole file).
test.use({ launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] } });

/** Opens the demo as a persona, and waits for its screen and the font. */
async function open(page: Page, persona: DemoPersona = 'owner') {
  await actAs(page.context(), persona);
  await page.goto('/v2/');
  await expect(page.locator('main h1').first()).toBeVisible(OPENING);
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

async function settle(page: Page) {
  // Past the 250ms enter and exit motion, and the frame after.
  await page.waitForTimeout(400);
}

/** The states that show after a tap, by name: how to reach each, at which widths. */
const states: { slug: string; widths: readonly Size[]; open: (page: Page) => Promise<void> }[] = [
  {
    slug: 'search-screens',
    widths: planWidths,
    open: async (page) => {
      await page.keyboard.press('ControlOrMeta+KeyK');
      const search = page.getByRole('dialog', { name: 'ابحث في PIXA' });
      await search.getByRole('combobox').fill('مخزون');
      await expect(search.getByRole('option').first()).toBeVisible();
    },
  },
  {
    // The demo's catalog: products by name.
    slug: 'search-products',
    widths: planWidths,
    open: async (page) => {
      await page.keyboard.press('ControlOrMeta+KeyK');
      const search = page.getByRole('dialog', { name: 'ابحث في PIXA' });
      await search.getByRole('combobox').fill('iPhone 15');
      await expect(search.getByRole('option', { name: /iPhone 15 Pro Max/ })).toBeVisible();
    },
  },
  {
    // A device by its IMEI, as a scanner reads it.
    slug: 'search-imei',
    widths: planWidths,
    open: async (page) => {
      await page.keyboard.press('ControlOrMeta+KeyK');
      const search = page.getByRole('dialog', { name: 'ابحث في PIXA' });
      await search.getByRole('combobox').fill('354911243010006');
      await expect(search.getByRole('option', { name: /iPhone 15 Pro Max/ })).toBeVisible();
    },
  },
  {
    slug: 'branch',
    widths: planWidths,
    open: async (page) => {
      await page.getByRole('button', { name: /^الفرع: / }).click();
      await expect(page.getByRole('menu')).toBeVisible();
    },
  },
  {
    // «فرع الملز» over the shop's branches once the extra branch ends: shown, not to be chosen.
    slug: 'branch-paused',
    widths: [sizes[5]],
    open: async (page) => {
      await runDemoTool(page, 'demo_toggle_addon', { addon_key: 'extra_branch', state: 'canceled' });
      await page.getByRole('button', { name: 'الفرع: فرع العليا' }).click();
      await expect(page.getByRole('menu')).toBeVisible();
    },
  },
  {
    slug: 'read-only',
    widths: planWidths,
    open: async (page) => {
      await runDemoTool(page, 'demo_toggle_addon', { addon_key: 'base', state: 'lapsed' });
      await expect(page.getByText('المحل في وضع القراءة لأن الاشتراك متوقف')).toBeVisible();
    },
  },
  {
    // The account's menu: who, and the language.
    slug: 'account-menu',
    widths: sidebars.filter(({ width }) => width !== 1024),
    open: async (page) => {
      await page.locator('[data-slot="sidebar-account"]').getByRole('button').click();
      await expect(page.getByRole('menu')).toBeVisible();
    },
  },
  {
    // «المزيد»: the rest of the sections, then the account.
    slug: 'more',
    widths: phones,
    open: async (page) => {
      await page.getByRole('navigation', { name: 'الأقسام' }).getByRole('button', { name: 'المزيد' }).click();
      await expect(page.getByRole('dialog', { name: 'المزيد' })).toBeVisible();
    },
  },
  {
    // The demo's toolbar: the personas.
    slug: 'demo-personas',
    widths: planWidths,
    open: async (page) => {
      await page.getByRole('region', { name: 'أدوات الديمو' }).getByRole('button', { name: 'مالك، بدّل الدور' }).click();
      await expect(page.getByRole('menu')).toBeVisible();
    },
  },
  {
    // The demo's toolbar: the clock's moves.
    slug: 'demo-clock',
    widths: planWidths,
    open: async (page) => {
      await page.getByRole('region', { name: 'أدوات الديمو' }).getByRole('button', { name: /ساعة الديمو$/ }).click();
      await expect(page.getByRole('menu')).toBeVisible();
    },
  },
  {
    slug: 'start-over-confirm',
    widths: planWidths,
    open: async (page) => {
      await page.getByRole('region', { name: 'أدوات الديمو' }).getByRole('button', { name: 'ابدأ الديمو من جديد' }).click();
      await expect(page.getByRole('alertdialog', { name: 'ابدأ الديمو من جديد؟' })).toBeVisible();
    },
  },
  {
    // The list at its end: the line under the head, none over the account.
    slug: 'sidebar-scrolled',
    widths: sidebars,
    open: async (page) => {
      await page.getByRole('navigation', { name: 'الأقسام' }).evaluate((nav) => nav.scrollTo({ top: nav.scrollHeight }));
    },
  },
  {
    slug: 'scan-no-camera',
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
      for (const persona of personas) {
        test(`${persona}'s start, ${theme}, ${size.width}px`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
          await page.setViewportSize(size);
          await open(page, persona);
          await settle(page);
          await page.screenshot({ path: out(`start-${persona}-${size.width}-${theme}`) });
        });
      }
    }

    for (const state of states) {
      for (const size of state.widths) {
        test(`${state.slug}, ${theme}, ${size.width}px`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
          await page.setViewportSize(size);
          await open(page);
          await state.open(page);
          await settle(page);
          await page.screenshot({ path: out(`${state.slug}-${size.width}-${theme}`) });
        });
      }
    }

    for (const size of planWidths) {
      test(`the boot screen, ${theme}, ${size.width}px`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
        await page.setViewportSize(size);
        // The demo's files held back: the screen past its first half second, with its line.
        await page.context().route('**/v2/demo/**', () => new Promise<void>(() => {}));
        await page.goto('/v2/');
        await expect(page.getByRole('status')).toHaveText('نجهّز المحل التجريبي…');
        await page.evaluate(async () => {
          await document.fonts.ready;
        });
        await settle(page);
        await page.screenshot({ path: out(`boot-${size.width}-${theme}`) });
      });

      test(`the demo that could not open, ${theme}, ${size.width}px`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
        await page.setViewportSize(size);
        await page.context().route('**/v2/demo/**', (route) => route.abort());
        await page.goto('/v2/');
        await expect(page.getByRole('button', { name: 'أعد التحميل' })).toBeVisible(OPENING);
        await page.evaluate(async () => {
          await document.fonts.ready;
        });
        await settle(page);
        await page.screenshot({ path: out(`boot-failed-${size.width}-${theme}`) });
      });
    }
  }

  test.describe('with a camera', () => {
    test.use({ permissions: ['camera'] });

    for (const theme of themes) {
      for (const size of phones) {
        test(`scan, ${theme}, ${size.width}px`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
          await page.setViewportSize(size);
          await open(page);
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
