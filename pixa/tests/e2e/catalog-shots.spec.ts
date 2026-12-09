import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { DemoPersona } from '../../src/backend/adapters/pglite/demo-db.generated';
import { MALAZ_GALAXY, openDevice, openProduct, openProducts, rowsOf, SOLD_IPHONE, TAKEN, USED_IPHONE } from './catalog-support';
import { actAs, OPENING } from './support';

/**
 * Screenshots of M1's catalog and devices on the demo, for review: the
 * lists, a product and a device (in stock, sold, in another branch), and
 * every sheet, at the plan's widths and 1024px, light and dark. Each state
 * opens the demo once and narrows from the widest. Off unless
 * PIXA_SHOTS_DIR says where to write them:
 *
 *   PIXA_SHOTS_DIR=/tmp/shots npx playwright test tests/e2e/catalog-shots.spec.ts --project=chromium
 */
const shotsDir = process.env.PIXA_SHOTS_DIR;
const sizes = [
  { width: 1440, height: 900 },
  { width: 1180, height: 820 },
  { width: 1024, height: 768 },
  { width: 834, height: 1112 },
  { width: 390, height: 844 },
] as const;
const themes = ['light', 'dark'] as const;

const out = (name: string) => path.join(shotsDir ?? '.', `${name}.png`);

async function settle(page: Page) {
  // Past the 250ms enter and exit motion, a new width's layout, and the frame after.
  await page.waitForTimeout(400);
}

interface State {
  slug: string;
  persona: DemoPersona;
  /** The whole page, not the window: a record's page, not a virtual list's. */
  full?: boolean;
  open: (page: Page) => Promise<void>;
}

const sheet = (page: Page, name: string) => page.getByRole('dialog', { name });

const states: readonly State[] = [
  { slug: 'products', persona: 'owner', open: openProducts },
  {
    // From 50rem the set filters are ink buttons; narrower, «الفلاتر» counts them.
    slug: 'products-filtered',
    persona: 'owner',
    open: async (page) => {
      await page.goto('/v2/inventory/products?kind=accessory&kind=part&show=archived');
      await expect(page.locator('[data-slot="data-table-count"]')).toBeVisible(OPENING);
    },
  },
  {
    // Open at the widest; the menus give way to «الفلاتر» below 50rem.
    slug: 'products-filter-menu',
    persona: 'owner',
    open: async (page) => {
      await openProducts(page);
      await page.getByRole('button', { name: 'النوع: الكل' }).click();
      await page.getByRole('menuitemcheckbox', { name: 'إكسسوارات' }).click();
    },
  },
  { slug: 'products-cashier', persona: 'cashier', open: openProducts },
  {
    slug: 'product',
    persona: 'owner',
    full: true,
    open: async (page) => {
      await openProducts(page);
      await openProduct(page, 'iPhone 15');
    },
  },
  {
    slug: 'product-cashier',
    persona: 'cashier',
    full: true,
    open: async (page) => {
      await openProducts(page);
      await openProduct(page, 'iPhone 15 Pro Max');
    },
  },
  {
    slug: 'new-product',
    persona: 'owner',
    open: async (page) => {
      await openProducts(page);
      await page.getByRole('button', { name: 'أضف صنفًا' }).click();
      const form = sheet(page, 'صنف جديد');
      await form.getByRole('textbox', { name: 'الاسم' }).fill('iPhone 16');
      await form.getByRole('combobox', { name: 'التصنيف' }).selectOption({ label: 'جوالات › آيفون' });
      const colors = form.getByRole('textbox', { name: 'الألوان' });
      await colors.fill('أسود، أبيض، أزرق، وردي، أخضر، ذهبي');
      await colors.press('Enter');
      for (const storage of ['128GB', '256GB', '512GB']) {
        await form.getByRole('group', { name: 'اقتراحات السعات' }).getByRole('button', { name: storage }).click();
      }
      await form.getByRole('textbox', { name: /128GB/ }).fill('3999');
      await form.getByRole('textbox', { name: /256GB/ }).fill('4499');
    },
  },
  {
    slug: 'categories',
    persona: 'owner',
    open: async (page) => {
      await openProducts(page);
      await page.getByRole('button', { name: 'التصنيفات' }).click();
      await expect(sheet(page, 'التصنيفات')).toBeVisible();
    },
  },
  {
    slug: 'option',
    persona: 'owner',
    open: async (page) => {
      await openProducts(page);
      await openProduct(page, 'iPhone 15');
      await page.getByRole('grid', { name: 'الخيارات' }).getByRole('gridcell', { name: /128GB.*أسود/ }).click();
      await expect(page.getByRole('dialog', { name: /128GB.*أسود/ })).toBeVisible();
    },
  },
  {
    slug: 'add-options',
    persona: 'owner',
    open: async (page) => {
      await openProducts(page);
      await openProduct(page, 'iPhone 15');
      await page.getByRole('button', { name: 'أضف خيارات' }).click();
      const form = sheet(page, 'أضف خيارات');
      const colors = form.getByRole('textbox', { name: 'الألوان' });
      await colors.fill('أسود، أخضر');
      await colors.press('Enter');
      await form.getByRole('group', { name: 'اقتراحات السعات' }).getByRole('button', { name: '128GB' }).click();
    },
  },
  {
    slug: 'devices',
    persona: 'owner',
    open: async (page) => {
      await page.goto('/v2/inventory/devices');
      await expect(rowsOf(page, 'الأجهزة').first()).toBeVisible(OPENING);
    },
  },
  { slug: 'device', persona: 'owner', full: true, open: (page) => openDevice(page, USED_IPHONE) },
  { slug: 'device-sold', persona: 'owner', full: true, open: (page) => openDevice(page, SOLD_IPHONE) },
  { slug: 'device-other-branch-cashier', persona: 'cashier', full: true, open: (page) => openDevice(page, MALAZ_GALAXY) },
  { slug: 'device-other-branch-manager', persona: 'manager', full: true, open: (page) => openDevice(page, MALAZ_GALAXY) },
  {
    slug: 'device-edit',
    persona: 'owner',
    open: async (page) => {
      await openDevice(page, USED_IPHONE);
      await page.getByRole('button', { name: 'عدّل الجهاز' }).click();
      await expect(sheet(page, 'عدّل الجهاز')).toBeVisible();
    },
  },
  {
    slug: 'imei-fix',
    persona: 'owner',
    open: async (page) => {
      await openDevice(page, USED_IPHONE);
      await page.getByRole('button', { name: 'صحّح الـIMEI' }).click();
      await sheet(page, 'صحّح الـIMEI').getByRole('textbox', { name: 'IMEI' }).fill(TAKEN);
      await expect(page.getByText('هذا الرقم مسجل لجهاز آخر في محلك.')).toBeVisible();
    },
  },
];

test.describe('catalog screenshots', () => {
  test.skip(!shotsDir, 'Set PIXA_SHOTS_DIR to write the catalog screenshots.');

  for (const theme of themes) {
    for (const state of states) {
      test(`${state.slug}, ${theme}`, async ({ page }) => {
        test.setTimeout(120_000);
        await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
        await page.setViewportSize(sizes[0]);
        await actAs(page.context(), state.persona);
        await state.open(page);
        await page.evaluate(async () => {
          await document.fonts.ready;
        });
        for (const size of sizes) {
          await page.setViewportSize(size);
          await settle(page);
          await page.screenshot({ path: out(`${state.slug}-${size.width}-${theme}`), fullPage: state.full === true });
        }
      });
    }
  }
});
