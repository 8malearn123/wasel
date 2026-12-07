import path from 'node:path';
import { test, type Page } from '@playwright/test';
import { openGallery } from './support';

/**
 * Screenshots of the gallery for review: every page at the plan's widths
 * (390, 834, 1180, 1440) in light and dark, then the states that only show
 * after a tap (an open sheet, a confirm, a toast, the filters on a phone, a
 * selection). Off unless PIXA_SHOTS_DIR says where to write them:
 *
 *   PIXA_SHOTS_DIR=/tmp/shots npm run shots
 */
const shotsDir = process.env.PIXA_SHOTS_DIR;
const widths = [390, 834, 1180, 1440] as const;
const themes = ['light', 'dark'] as const;

const pages = [
  { slug: 'foundations', path: '' },
  { slug: 'components', path: '/components' },
  { slug: 'surfaces', path: '/surfaces' },
  // The lists scroll with the page and draw only the rows on screen: shot as a tall screen, not a full page.
  { slug: 'lists', path: '/lists', screen: 2000 },
  { slug: 'server-lists', path: '/server-lists', screen: 2400 },
  { slug: 'overlays', path: '/overlays' },
  { slug: 'input', path: '/input' },
  { slug: 'access', path: '/access' },
] as const;

/** Scrolls a gallery section to the top of the screen, for a shot of it alone. */
async function showSection(page: Page, id: string) {
  await page.locator(`#${id}`).evaluate((section) => section.scrollIntoView({ block: 'start' }));
}

/**
 * A state that shows after some taps, or from the URL, at a phone and a
 * desktop width. `fullPage`: the whole page, not the screen.
 */
const states: {
  slug: string;
  path: string;
  widths: readonly number[];
  fullPage?: boolean;
  open: (page: Page) => Promise<void>;
}[] = [
  {
    slug: 'sheet',
    path: '/overlays',
    widths: [390, 1440],
    open: async (page) => {
      await page.getByRole('button', { name: 'عدّل السعر' }).click();
      await page.getByRole('dialog', { name: 'عدّل سعر البيع' }).waitFor();
    },
  },
  {
    slug: 'confirm-destructive',
    path: '/overlays',
    widths: [390, 1440],
    open: async (page) => {
      await page.getByRole('button', { name: 'احذف المنتج' }).click();
      await page.getByRole('alertdialog').waitFor();
    },
  },
  {
    slug: 'confirm',
    path: '/overlays',
    widths: [390, 1440],
    open: async (page) => {
      await page.getByRole('button', { name: 'أقفل الوردية' }).click();
      await page.getByRole('alertdialog').waitFor();
    },
  },
  {
    slug: 'toast-error',
    path: '/overlays',
    widths: [390, 1440],
    open: async (page) => {
      await page.getByRole('button', { name: 'خطأ', exact: true }).click();
      await page.locator('[data-slot="toast"]').waitFor();
    },
  },
  {
    slug: 'toast-undo',
    path: '/overlays',
    widths: [390, 1440],
    open: async (page) => {
      await page.getByRole('button', { name: 'انقل الجهاز' }).click();
      await page.locator('[data-slot="toast"]').waitFor();
    },
  },
  {
    slug: 'filters-sheet',
    path: '/lists?status=partially_returned&day=this_week',
    widths: [390],
    open: async (page) => {
      await page.getByRole('button', { name: 'الفلاتر' }).click();
      await page.getByRole('dialog', { name: 'الفلاتر' }).waitFor();
    },
  },
  {
    slug: 'filtered-selection',
    path: '/lists?q=عبدالله&status=paid&sort=-total',
    widths: [390, 1440],
    open: async (page) => {
      await page.getByRole('checkbox', { name: /الفاتورة/ }).nth(0).click();
      await page.getByRole('checkbox', { name: /الفاتورة/ }).nth(1).click();
      await page.locator('[data-slot="data-table-bulk-bar"]').waitFor();
    },
  },
  {
    slug: 'sale-sheet',
    path: '/lists',
    widths: [390, 1440],
    open: async (page) => {
      const grid = page.getByRole('grid', { name: 'فواتير المبيعات' });
      if ((await grid.count()) > 0) {
        await grid.locator('[role="row"][aria-rowindex="2"] [role="gridcell"][aria-colindex="3"]').click();
      } else {
        await page.getByRole('list', { name: 'فواتير المبيعات' }).getByRole('listitem').first().getByRole('button').click();
      }
      await page.getByRole('dialog').waitFor();
    },
  },
  {
    slug: 'no-results',
    path: '/lists?q=لا يوجد',
    widths: [390, 1440],
    open: async (page) => {
      await page.getByRole('heading', { name: 'لا توجد نتائج' }).waitFor();
    },
  },
  {
    slug: 'numpad',
    path: '/input',
    widths: [390, 1440],
    open: async (page) => {
      const pad = page.getByRole('group', { name: 'لوحة الأرقام' }).first();
      for (const key of ['1', '0', '0', '0', '0']) await pad.getByRole('button', { name: key, exact: true }).click();
      await showSection(page, 'num-pad');
      // The page moved under the pointer: no key should look hovered.
      await page.mouse.move(0, 0);
    },
  },
  {
    slug: 'scan-error',
    path: '/input',
    widths: [390, 1440],
    open: async (page) => {
      const field = page.getByRole('textbox', { name: 'امسح أو ابحث' });
      await field.fill('352093124182254');
      await field.press('Enter');
      await page.getByRole('alert').filter({ hasText: 'IMEI' }).waitFor();
      await showSection(page, 'scan-input');
    },
  },
  {
    slug: 'addon-gate-owner',
    path: '/access',
    widths: [390, 1440],
    open: (page) => showSection(page, 'addon-gate'),
  },
  {
    slug: 'addon-gate-cashier',
    path: '/access?as=cashier',
    widths: [390, 1440],
    open: (page) => showSection(page, 'addon-gate'),
  },
  {
    slug: 'repairs-ended',
    path: '/access?shop=repairs_ended',
    widths: [390, 1440],
    open: (page) => showSection(page, 'addon-gate'),
  },
  {
    slug: 'read-only-owner',
    path: '/access?shop=read_only',
    widths: [390, 1440],
    fullPage: true,
    open: async () => {},
  },
  {
    slug: 'read-only-cashier',
    path: '/access?as=cashier&shop=read_only',
    widths: [390, 1440],
    fullPage: true,
    open: async () => {},
  },
];

async function settle(page: Page) {
  // Past the 250ms enter and exit motion, and the frame after.
  await page.waitForTimeout(400);
}

test.describe('gallery screenshots', () => {
  test.skip(!shotsDir, 'Set PIXA_SHOTS_DIR to write the gallery screenshots (npm run shots).');
  const out = (name: string) => path.join(shotsDir ?? '.', `${name}.png`);

  for (const theme of themes) {
    for (const width of widths) {
      for (const shot of pages) {
        test(`${shot.slug}, ${theme}, ${width}px`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
          const tall = 'screen' in shot;
          await page.setViewportSize({ width, height: tall ? shot.screen : 900 });
          await openGallery(page, shot.path);
          await settle(page);
          await page.screenshot({ path: out(`${shot.slug}-${width}-${theme}`), fullPage: !tall });
        });
      }
    }

    for (const state of states) {
      for (const width of state.widths) {
        test(`${state.slug}, ${theme}, ${width}px`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: theme });
          await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
          await openGallery(page, state.path);
          await state.open(page);
          await settle(page);
          await page.screenshot({ path: out(`state-${state.slug}-${width}-${theme}`), fullPage: state.fullPage ?? false });
        });
      }
    }
  }
});
