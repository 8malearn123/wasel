import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { DemoPersona } from '../../src/backend/adapters/pglite/demo-db.generated';
import { actAs, OPENING, runDemoTool } from './support';

/**
 * Screenshots of «الإضافات» and «الفريق والأدوار» on the demo (M0.3), for
 * review: each screen at the plan's four widths, in light and dark, with its
 * sheets and questions open. Off unless PIXA_SHOTS_DIR says where to write:
 *
 *   PIXA_SHOTS_DIR=/tmp/shots npx playwright test tests/e2e/addons-roles-shots.spec.ts --project=chromium
 */
const shotsDir = process.env.PIXA_SHOTS_DIR;
const sizes = [
  { width: 390, height: 844 },
  { width: 834, height: 1112 },
  { width: 1180, height: 820 },
  { width: 1440, height: 900 },
] as const;
const themes = ['light', 'dark'] as const;

const out = (name: string) => path.join(shotsDir ?? '.', `${name}.png`);

async function settle(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  // Past the 250ms enter and exit motion, and the frame after.
  await page.waitForTimeout(400);
}

/** Opens a screen of the demo as a persona, and waits for its title and what it loads. */
async function visit(page: Page, url: string, title: string, ready: (page: Page) => Promise<void>, persona: DemoPersona = 'owner') {
  await actAs(page.context(), persona);
  await page.goto(url);
  await expect(page.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible(OPENING);
  await ready(page);
  await settle(page);
}

const billReady = async (page: Page) => {
  await expect(page.locator('[data-slot="bill-total"]').first()).toBeVisible();
};

test.describe('add-ons and roles screenshots', () => {
  test.skip(!shotsDir, 'Set PIXA_SHOTS_DIR to write the screenshots.');

  for (const theme of themes) {
    for (const size of sizes) {
      const at = `${size.width}-${theme}`;

      test(`the add-ons, ${theme}, ${size.width}px`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
        await page.setViewportSize(size);
        await visit(page, '/v2/addons', 'الإضافات', async (p) => {
          await expect(p.locator('li[data-addon]')).toHaveCount(6);
          await billReady(p);
        });
        await page.screenshot({ path: out(`addons-${at}`), fullPage: true });

        for (const [key, name] of [
          ['repairs', 'الصيانة'],
          ['extra_branch', 'فرع إضافي'],
          ['message_credits', 'رصيد الرسائل'],
          ['accounting', 'المحاسبة'],
        ] as const) {
          await visit(page, `/v2/addons/${key}`, name, billReady);
          await page.screenshot({ path: out(`addon-${key}-${at}`), fullPage: true });
        }

        await page.getByRole('button', { name: 'أزل المحاسبة' }).click();
        await expect(page.getByRole('alertdialog')).toBeVisible();
        await settle(page);
        await page.screenshot({ path: out(`addon-remove-confirm-${at}`) });

        await visit(page, '/v2/addons/bill', 'فاتورتك الشهرية', billReady);
        await page.screenshot({ path: out(`bill-${at}`), fullPage: true });
      });

      test(`an add-on removed, and read-only mode, ${theme}, ${size.width}px`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
        await page.setViewportSize(size);
        await visit(page, '/v2/addons', 'الإضافات', billReady);
        await runDemoTool(page, 'demo_toggle_addon', { addon_key: 'online_store', state: 'canceled' });
        await visit(page, '/v2/addons/online_store', 'المتجر الإلكتروني', billReady);
        await expect(page.getByRole('button', { name: 'أضف المتجر الإلكتروني' })).toBeVisible();
        await page.screenshot({ path: out(`addon-removed-${at}`), fullPage: true });
        await page.getByRole('button', { name: 'أضف المتجر الإلكتروني' }).click();
        await expect(page.getByRole('alertdialog')).toBeVisible();
        await settle(page);
        await page.screenshot({ path: out(`addon-add-confirm-${at}`) });
        await page.keyboard.press('Escape');

        await runDemoTool(page, 'demo_toggle_addon', { addon_key: 'base', state: 'lapsed' });
        await visit(page, '/v2/addons/online_store', 'المتجر الإلكتروني', billReady);
        await page.screenshot({ path: out(`addon-read-only-${at}`), fullPage: true });
      });

      test(`the team and roles, ${theme}, ${size.width}px`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
        await page.setViewportSize(size);
        const ready = async (p: Page) => {
          await expect(p.locator('li[data-role="manager"]')).toBeVisible();
        };
        await visit(page, '/v2/settings/team', 'الفريق والأدوار', ready);
        await page.screenshot({ path: out(`team-${at}`), fullPage: true });

        await page.getByRole('button', { name: 'اعرض صلاحيات «كاشير»' }).click();
        await expect(page.getByRole('dialog', { name: 'صلاحيات «كاشير»' })).toBeVisible();
        await settle(page);
        await page.screenshot({ path: out(`team-role-sheet-${at}`) });

        await page.getByRole('dialog').getByRole('button', { name: 'انسخ إلى دور جديد' }).click();
        const editor = page.getByRole('dialog', { name: 'دور جديد من «كاشير»' });
        await expect(editor).toBeVisible();
        await settle(page);
        await page.screenshot({ path: out(`team-editor-copy-${at}`) });
        await editor.getByRole('button', { name: 'أنشئ دورًا' }).click();
        await expect(editor.getByText('اكتب اسم الدور.')).toBeVisible();
        await settle(page);
        await page.screenshot({ path: out(`team-editor-problems-${at}`) });
        // Beside the demo's own «مشرف مبيعات».
        await editor.getByRole('textbox', { name: 'اسم الدور' }).fill('أمين المخزن');
        await editor.getByRole('button', { name: 'أنشئ دورًا' }).click();
        await expect(editor).toBeHidden();
        await expect(page.locator('li[data-role="custom"]')).toHaveCount(2);
        await settle(page);
        await page.screenshot({ path: out(`team-custom-${at}`), fullPage: true });
      });

      test(`the cashier, without prices, ${theme}, ${size.width}px`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
        await page.setViewportSize(size);
        await visit(page, '/v2/sales/invoices', 'الفواتير', async () => {}, 'cashier');
        // An add-on that ended: its data, under a notice without a price.
        await runDemoTool(page, 'demo_toggle_addon', { addon_key: 'online_store', state: 'canceled' });
        await visit(page, '/v2/sales/store-orders', 'طلبات المتجر', async (p) => {
          await expect(p.locator('[data-slot="addon-ended"]')).toBeVisible();
        }, 'cashier');
        await page.screenshot({ path: out(`cashier-ended-${at}`), fullPage: true });
        // A feature the shop never had: a new shop, from the demo's empty start, has no «فرع إضافي».
        await runDemoTool(page, 'demo_reset', { scenario: 'empty' });
        await runDemoTool(page, 'create_shop', { trade_name: 'محل التجربة', vat_registered: false, branch: { name: 'الفرع الأول' } });
        await visit(page, '/v2/inventory/transfers', 'التحويلات', async (p) => {
          await expect(p.getByText('هذه الميزة غير مفعّلة في محلك')).toBeVisible();
        }, 'cashier');
        await page.screenshot({ path: out(`cashier-not-in-shop-${at}`), fullPage: true });
      });
    }
  }
});
