import path from 'node:path';
import { expect as expectNow, test, type Locator, type Page } from '@playwright/test';
import { actAs, demoScope, OPENING, readDemo, runDemoTool, said } from './support';

/**
 * Screenshots of the till (M2) on the demo, for review: the cashier's till
 * empty and with a cart, a line's sheet, the payment split, the manager's
 * PIN, the sale done with its receipt on the roll and on A4 (and as each
 * prints), a cart parked and «المعلّقة», the shift to open, read-only mode;
 * the manager's bar, in two branches. At the widths the plan draws, with
 * 1024, in light and dark. Off unless PIXA_SHOTS_DIR says where to write
 * them:
 *
 *   PIXA_SHOTS_DIR=/tmp/shots npx playwright test tests/e2e/sell-shots.spec.ts --project=chromium
 */
const shotsDir = process.env.PIXA_SHOTS_DIR;
/** The demo's database answers in seconds on a busy machine. */
const expect = expectNow.configure({ timeout: 15_000 });
const sizes = [
  { width: 390, height: 844 },
  { width: 834, height: 1112 },
  { width: 1024, height: 768 },
  { width: 1180, height: 820 },
  { width: 1440, height: 900 },
] as const;
const themes = ['light', 'dark'] as const;

const out = (name: string) => path.join(shotsDir ?? '.', `${name}.png`);

interface Sellable {
  kind: 'variant' | 'unit';
  sku: string | null;
  barcode: string | null;
  label: string;
  imei1: string | null;
}

async function settle(page: Page) {
  // Past the 250ms enter and exit motion, and the frame after.
  await page.waitForTimeout(400);
}

async function scanWithReader(page: Page, value: string) {
  await page.evaluate(async (digits) => {
    const target = document.activeElement ?? document.body;
    const press = (key: string, code: string) =>
      target.dispatchEvent(new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true, composed: true }));
    for (const digit of digits) {
      press(digit, /\d/.test(digit) ? `Digit${digit}` : `Key${digit.toUpperCase()}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    press('Enter', 'Enter');
  }, value);
}

function chip(scope: Locator | Page, name: string | RegExp): Locator {
  return scope.getByRole('radio', { name, exact: typeof name === 'string' }).locator('xpath=..');
}

const cartLines = (page: Page) => page.locator('[data-slot="cart-lines"] > li');

/**
 * The cart holds this many pieces. Beside the search its lines are on the
 * page; on a phone they wait in the cart's sheet, and the bar says how many.
 */
async function expectPieces(page: Page, phone: boolean, lines: number, pieces: string) {
  if (phone) await expect(page.locator('[data-slot="open-cart"]')).toContainText(said(pieces));
  else await expect(cartLines(page)).toHaveCount(lines);
}

test.describe('till screenshots', () => {
  test.skip(!shotsDir, 'Set PIXA_SHOTS_DIR to write the till screenshots.');

  for (const theme of themes) {
    for (const size of sizes) {
      const at = `${size.width}-${theme}`;
      const phone = size.width < 768;

      test(`the cashier's till, ${theme}, ${size.width}px`, async ({ page, context }) => {
        test.setTimeout(180_000);
        await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
        await page.setViewportSize(size);
        await actAs(context, 'cashier');
        await page.goto('/v2/sell');
        await expect(page.getByRole('heading', { level: 1, name: 'البيع', exact: true })).toBeVisible(OPENING);
        await page.evaluate(async () => {
          await document.fonts.ready;
        });
        const scope = await demoScope(page, 'cashier');
        const { items } = await readDemo<{ items: Sellable[] }>(page, 'list_sellables', scope, 'cashier');
        const used = items.find((item) => item.kind === 'unit' && item.imei1 !== null);
        const charger = items.find((item) => item.sku === 'ACC-CHG20');
        const glass = items.find((item) => item.sku === 'ACC-GLASS');
        if (!used?.imei1 || !charger?.barcode || !glass?.barcode) throw new Error('the demo has changed');

        await expect(page.locator('button[data-sellable]').first()).toBeVisible();
        await settle(page);
        await page.screenshot({ path: out(`till-empty-${at}`) });

        // A cart: a used device, a sealed phone from the list, two chargers.
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        await scanWithReader(page, used.imei1);
        await expectPieces(page, phone, 1, 'قطعة واحدة');
        const search = page.getByRole('textbox', { name: 'امسح الباركود أو الـIMEI، أو اكتب اسم المنتج' });
        await search.fill('iPhone 15');
        await page.locator('button[data-sellable]').filter({ hasText: 'iPhone 15 · 128GB' }).first().click();
        await search.fill('');
        await scanWithReader(page, charger.barcode);
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        await scanWithReader(page, charger.barcode);
        await expectPieces(page, phone, 3, '4 قطع');
        await expect(page.locator('[data-slot="line-pricing"]')).toHaveCount(0);
        await settle(page);
        await page.screenshot({ path: out(`till-cart-${at}`) });

        if (phone) {
          await page.locator('[data-slot="open-cart"]').click();
          await expect(page.getByRole('dialog', { name: /السلة/ })).toBeVisible();
          await settle(page);
          await page.screenshot({ path: out(`cart-sheet-${at}`) });
        }

        // A line's sheet: 10% off the charger, above the cashier's 5%.
        await page.getByRole('button', { name: /^عدّل .*شاحن أبل 20 واط/ }).click();
        const line = page.getByRole('dialog', { name: /شاحن أبل 20 واط/ });
        await chip(line, 'نسبة').click();
        await line.getByLabel('نسبة الخصم').fill('10');
        await settle(page);
        await page.screenshot({ path: out(`line-sheet-${at}`) });
        await line.getByRole('button', { name: 'طبّق' }).click();
        await expect(line).toBeHidden();
        await expect(page.locator('[data-slot="approvals-needed"]')).toBeVisible();
        await settle(page);
        await page.screenshot({ path: out(`till-approval-note-${at}`) });

        // Split: 3,000 by mada, the rest in cash. On a phone, from the cart's sheet.
        const cartScope = phone ? page.getByRole('dialog', { name: /السلة/ }) : page;
        await chip(cartScope, 'قسّم الدفع').click();
        await cartScope.locator('[data-slot="pay"]').click();
        const sheet = page.getByRole('dialog', { name: 'الدفع' });
        await expect(sheet).toBeVisible();
        await sheet.getByRole('button', { name: 'بطاقة', exact: true }).click();
        await sheet.getByLabel('مبلغ بطاقة').fill('3000');
        // The cash's quick amounts follow the plan the database sends back, a moment after typing stops.
        await expect(sheet.getByRole('button', { name: /عدّل دفعة نقد/ })).not.toContainText(said('5,'));
        await sheet.getByRole('button', { name: /عدّل دفعة نقد/ }).click();
        await expect(sheet.getByRole('group', { name: 'مبالغ سريعة' })).toBeVisible();
        await sheet.getByRole('group', { name: 'مبالغ سريعة' }).getByRole('button').nth(1).click();
        await expect(sheet.locator('[data-slot="pay-change"]')).toBeVisible();
        await settle(page);
        await page.screenshot({ path: out(`pay-split-${at}`) });

        await sheet.getByRole('button', { name: 'أكمل البيع' }).click();
        const approval = page.getByRole('dialog', { name: 'موافقة مدير' });
        await expect(approval).toBeVisible();
        await chip(approval, /نورة/).click();
        await approval.getByLabel(/الرمز/).fill('1111');
        await approval.getByRole('button', { name: 'وافق وأكمل البيع' }).click();
        await expect(approval).toContainText('قبل قفل الرمز');
        await settle(page);
        await page.screenshot({ path: out(`approval-${at}`) });
        await approval.getByLabel(/الرمز/).fill('2580');
        await approval.getByRole('button', { name: 'وافق وأكمل البيع' }).click();

        // Done: the receipt on the roll, and on A4; each as it prints.
        await expect(page.getByRole('heading', { name: 'تم البيع' })).toBeVisible();
        await expect(page.getByRole('region', { name: 'الإيصال' }).getByRole('img', { name: 'رمز التحقق من الفاتورة' })).toBeVisible();
        await settle(page);
        await page.screenshot({ path: out(`done-roll-${at}`), fullPage: true });
        await page.emulateMedia({ media: 'print' });
        await page.screenshot({ path: out(`print-roll-${at}`), fullPage: true });
        await page.emulateMedia({ media: 'screen' });
        await chip(page, 'A4').click();
        await settle(page);
        await page.screenshot({ path: out(`done-a4-${at}`), fullPage: true });
        await page.emulateMedia({ media: 'print' });
        await page.screenshot({ path: out(`print-a4-${at}`), fullPage: true });
        await page.emulateMedia({ media: 'screen' });

        // A cart parked, and «المعلّقة».
        await page.getByRole('button', { name: 'بيع جديد' }).click();
        await expect(page.getByRole('heading', { name: 'تم البيع' })).toBeHidden();
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        await scanWithReader(page, glass.barcode);
        await expectPieces(page, phone, 1, 'قطعة واحدة');
        if (phone) {
          await page.locator('[data-slot="open-cart"]').click();
          await expect(page.getByRole('dialog', { name: /السلة/ })).toBeVisible();
        }
        await page.getByRole('button', { name: 'علّق', exact: true }).click();
        const park = page.getByRole('dialog', { name: 'علّق السلة' });
        await park.getByLabel('اسم للسلة').fill('زبون اللاصقة');
        await settle(page);
        await page.screenshot({ path: out(`park-${at}`) });
        await park.getByRole('button', { name: 'علّق', exact: true }).click();
        await expect(park).toBeHidden();
        // Its note gone, so the next pages are seen whole.
        await expect(page.getByText('عُلّقت السلة')).toBeHidden({ timeout: 10_000 });
        await page.getByRole('link', { name: 'المعلّقة' }).click();
        await expect(page.locator('[data-parked]').first()).toBeVisible();
        await settle(page);
        await page.screenshot({ path: out(`parked-${at}`) });

        // «الدرج 2»: no shift yet.
        await page.getByRole('link', { name: 'البيع', exact: true }).click();
        await chip(page, 'الدرج 2').click();
        await expect(page.getByRole('heading', { name: /لا وردية مفتوحة على/ })).toBeVisible();
        await settle(page);
        await page.screenshot({ path: out(`shift-gate-${at}`) });
        await chip(page, 'الدرج 1').click();

        // Read-only: the cart fills, the sale waits.
        await runDemoTool(page, 'demo_toggle_addon', { addon_key: 'base', state: 'lapsed' });
        await expect(page.getByText('المحل في وضع القراءة لأن الاشتراك متوقف')).toBeVisible();
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        await scanWithReader(page, glass.barcode);
        await expectPieces(page, phone, 1, 'قطعة واحدة');
        await settle(page);
        await page.screenshot({ path: out(`read-only-${at}`) });
      });

      if (size.width === 390 || size.width === 834) {
        test(`the manager's bar, in two branches, ${theme}, ${size.width}px`, async ({ page, context }) => {
          await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
          await page.setViewportSize(size);
          await actAs(context, 'manager');
          await page.goto('/v2/sell');
          await expect(page.getByRole('heading', { level: 1, name: 'البيع', exact: true })).toBeVisible(OPENING);
          await expect(page.locator('button[data-sellable]').first()).toBeVisible();
          await settle(page);
          await page.screenshot({ path: out(`manager-bar-${at}`) });
        });
      }
    }
  }
});
