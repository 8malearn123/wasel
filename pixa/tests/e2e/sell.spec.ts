import { expect as expectNow, test, type Locator, type Page } from '@playwright/test';
import type { DemoPersona } from '../../src/backend/adapters/pglite/demo-db.generated';
import { actAs, blockingViolations, demoScope, OPENING, readDemo, runDemoTool, smallTargets, watchForErrors } from './support';

/*
 * The till (M2, PR «البيع») on the demo: a shift opened, things found by
 * scanning, the cart priced by the database, the payment split, one sale per
 * press, the receipt printed, a discount above the cashier's limit approved
 * with a manager's PIN, carts parked and resumed, read-only mode. Each test
 * opens a new browser, where the demo opens cold: so a test walks through
 * several things.
 */

/**
 * Most steps wait on the demo's database, in a worker of the page: pricing,
 * a sale, a shift. On a busy machine it answers in seconds, not in the
 * usual 5 a check waits.
 */
const expect = expectNow.configure({ timeout: 15_000 });

const IPAD = { width: 1180, height: 820 };
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

/** A sellable, as `api.list_sellables` lists it. */
interface Sellable {
  kind: 'variant' | 'unit';
  variant_id: string;
  unit_id: string | null;
  label: string;
  sku: string | null;
  barcode: string | null;
  price: number;
  available_here: number | null;
  imei1: string | null;
}

function title(page: Page, name: string): Locator {
  return page.getByRole('heading', { level: 1, name, exact: true });
}

/** An amount as <Money> writes it: «5,327», or «5,327.50» with halalas. */
function money(halalas: number): string {
  const whole = halalas % 100 === 0;
  return (halalas / 100).toLocaleString('en-US', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 });
}

/** An amount as the receipt writes it, always with its halalas: «5,327.00». */
function receiptMoney(halalas: number): string {
  return (halalas / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** A valid EAN-13 from its first twelve digits. */
function ean13(body: string): string {
  const sum = [...body].reduce((total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 1 : 3), 0);
  return `${body}${(10 - (sum % 10)) % 10}`;
}

/** Keys sent as a barcode scanner sends them: fast, then Enter, to whatever has focus. */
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

/** One choice of a <ChoiceChips>: the chip around its radio, which only screen readers see. */
function chip(scope: Locator | Page, name: string | RegExp): Locator {
  return scope.getByRole('radio', { name, exact: typeof name === 'string' }).locator('xpath=..');
}

/** What the branch sells, as the till loads it. */
async function sellables(page: Page, as: DemoPersona): Promise<Sellable[]> {
  const scope = await demoScope(page, as);
  return (await readDemo<{ items: Sellable[] }>(page, 'list_sellables', scope, as)).items;
}

function find(items: readonly Sellable[], test: (item: Sellable) => boolean, what: string): Sellable {
  const found = items.find(test);
  if (!found) throw new Error(`the demo has no ${what}`);
  return found;
}

/**
 * The sealed model's box barcode: the demo's phones have none, so the
 * manager gives IP15-128-BK one, as «المخزون» would.
 */
async function giveBarcode(page: Page, sku: string, barcode: string) {
  const scope = await demoScope(page, 'manager');
  const products = await readDemo<{ items: { id: string; variants: { id: string; sku: string | null }[] }[] }>(
    page,
    'list_products',
    { shop_id: scope.shop_id, q: sku },
    'manager',
  );
  const product = products.items.find((item) => item.variants.some((variant) => variant.sku === sku));
  if (!product) throw new Error(`no product with ${sku}`);
  const full = await readDemo<{ variants: { id: string; sku: string | null; version: number }[] }>(
    page,
    'get_product',
    { shop_id: scope.shop_id, product_id: product.id },
    'manager',
  );
  const variant = full.variants.find((item) => item.sku === sku);
  if (!variant) throw new Error(`no variant ${sku}`);
  await runDemoTool(
    page,
    'save_variant',
    { shop_id: scope.shop_id, product_id: product.id, variant_id: variant.id, version: variant.version, barcode },
    'manager',
  );
}

/** The documents of a drawer's open shift, as its cashier sees them. */
async function shiftDocuments(page: Page, registerName: string): Promise<number> {
  const scope = await demoScope(page, 'cashier');
  const context = await readDemo<{ registers: { id: string; name: string; open_shift_id: string | null }[] }>(
    page,
    'get_pos_context',
    scope,
    'cashier',
  );
  const register = context.registers.find((item) => item.name === registerName);
  if (!register?.open_shift_id) throw new Error(`no open shift on ${registerName}`);
  const documents = await readDemo<{ items: unknown[] }>(page, 'list_sales_documents', { ...scope, shift_id: register.open_shift_id }, 'cashier');
  return documents.items.length;
}

/** Stands in for the browser's print dialog: counts the calls, and keeps the page's state as it was. */
async function stubPrint(page: Page) {
  await page.evaluate(() => {
    const counted = window as unknown as { printed: number };
    counted.printed = 0;
    window.print = () => {
      counted.printed += 1;
    };
  });
}

const printed = (page: Page) => page.evaluate(() => (window as unknown as { printed: number }).printed);

/** What of the full-screen bar is cut short: its title, the branch's name. */
function cutInBar(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-slot="fullscreen-bar"] h1, [data-slot="branch-switcher"] .truncate')]
      .filter((element) => element.scrollWidth > element.clientWidth)
      .map((element) => element.textContent ?? ''),
  );
}

const cartLines = (page: Page) => page.locator('[data-slot="cart-lines"] > li');
const payButton = (page: Page) => page.locator('[data-slot="pay"]');

test.describe('the cashier at the till, on an iPad in landscape', () => {
  test.use({ viewport: IPAD });

  test('opens a shift, sells three things by scanning, splits mada and cash, prints, and a double press is one sale', async ({ page, context }) => {
    test.setTimeout(300_000);
    const errors = watchForErrors(page);
    await actAs(context, 'cashier');
    await page.goto('/v2/');
    await expect(title(page, 'البيع')).toBeVisible(OPENING);

    const items = await sellables(page, 'cashier');
    const used = find(items, (item) => item.kind === 'unit' && item.imei1 !== null, 'used device in B01');
    const sealed = find(items, (item) => item.sku === 'IP15-128-BK', 'IP15-128-BK');
    const charger = find(items, (item) => item.sku === 'ACC-CHG20', 'charger');
    const box = ean13('628110100010');
    await giveBarcode(page, 'IP15-128-BK', box);

    await test.step('«الدرج 2» has no shift: the screen says so, and opens one with the cash counted', async () => {
      await chip(page, 'الدرج 2').click();
      await expect(page.getByRole('heading', { name: /لا وردية مفتوحة على/ })).toBeVisible();
      await expect(page.locator('[data-slot="shift-chip"]')).toHaveCount(0);
      await page.getByLabel('النقد في الدرج الآن').fill('500');
      await page.getByRole('button', { name: 'افتح الوردية' }).click();
      await expect(page.getByText(/فُتحت الوردية/)).toBeVisible();
      await expect(page.locator('[data-slot="shift-chip"]')).toContainText('فهد');
    });

    const search = page.getByRole('textbox', { name: 'امسح الباركود أو الـIMEI، أو اكتب اسم المنتج' });
    await test.step('a used device by its IMEI, in the search field', async () => {
      await search.focus();
      await scanWithReader(page, used.imei1 ?? '');
      await expect(cartLines(page)).toHaveCount(1);
      await expect(search).toHaveValue('');
    });

    await test.step('a sealed phone by its box’s barcode, and an accessory, with the focus anywhere', async () => {
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await scanWithReader(page, box);
      await expect(cartLines(page)).toHaveCount(2);
      await scanWithReader(page, charger.barcode ?? '');
      await expect(cartLines(page)).toHaveCount(3);
      // Each line priced by the database, and the total its sum.
      await expect(page.locator('[data-slot="line-pricing"]')).toHaveCount(0);
      await expect(page.locator('[data-slot="cart-total"]')).toContainText(money(used.price + sealed.price + charger.price));
      expect(await smallTargets(page), 'the till with a cart').toEqual([]);
    });

    const total = used.price + sealed.price + charger.price;
    const card = 300_000;
    const rest = total - card;
    // What the customer hands over: the next hundred riyals up, so there is change.
    const handed = (Math.floor(rest / 10_000) + 1) * 10_000;
    const sheet = page.getByRole('dialog', { name: 'الدفع' });

    await test.step('split: 3,000 by mada, the rest in cash, with the change', async () => {
      await chip(page, 'قسّم الدفع').click();
      await payButton(page).click();
      await expect(sheet).toBeVisible();
      await expect(sheet.locator('[data-slot="pay-due"]')).toContainText(money(total));

      await sheet.getByRole('button', { name: 'بطاقة', exact: true }).click();
      await sheet.getByLabel('مبلغ بطاقة').fill(String(card / 100));
      await sheet.getByRole('button', { name: /عدّل دفعة نقد/ }).click();
      await sheet.getByLabel('المستلم من الزبون').fill(String(handed / 100));
      await expect(sheet.locator('[data-slot="pay-change"]')).toContainText(money(handed - rest));
      expect(await blockingViolations(page), 'the payment').toEqual([]);
    });

    await test.step('a double press of «أكمل البيع» is one sale', async () => {
      const complete = sheet.getByRole('button', { name: 'أكمل البيع' });
      await expect(complete).not.toHaveAttribute('aria-disabled', 'true');
      await complete.dblclick();
      await expect(page.getByRole('heading', { name: 'تم البيع' })).toBeVisible();
      await expect(sheet).toBeHidden();
      await expect(page.locator('[data-slot="done-change"]')).toContainText(money(handed - rest));
      expect(await shiftDocuments(page, 'الدرج 2')).toBe(1);
    });

    await test.step('the receipt: a simplified tax invoice on the 80 mm roll, with the VAT number and the QR code', async () => {
      await stubPrint(page);
      const print = page.getByRole('button', { name: 'اطبع الإيصال' });
      await expect(print).not.toHaveAttribute('aria-busy', 'true');
      const preview = page.getByRole('region', { name: 'الإيصال' });
      await expect(preview.getByRole('img', { name: 'رمز التحقق من الفاتورة' })).toBeVisible();
      await print.click();
      expect(await printed(page)).toBe(1);

      const receipt = page.locator('[data-print-root] article[data-receipt="roll"]');
      await expect(receipt.locator('[data-slot="receipt-title"]')).toHaveText('فاتورة ضريبية مبسطة');
      await expect(receipt.locator('[data-slot="vat-number"]')).toContainText('310123456700003');
      await expect(receipt.locator('[data-slot="receipt-line"]')).toHaveCount(3);
      await expect(receipt.locator('[data-slot="receipt-total"]')).toContainText(receiptMoney(total));
      await expect(receipt).toContainText('بطاقة · مدى');
      await expect(receipt).toContainText(receiptMoney(handed));
      expect(await page.locator('[data-print-root] style').textContent()).toMatch(/@page \{ size: 80mm \d+mm; margin: 0; \}/);

      // Printing shows the receipt alone.
      await page.emulateMedia({ media: 'print' });
      await expect(receipt).toBeVisible();
      await expect(page.locator('[data-slot="sale-done"]')).toBeHidden();
      await page.emulateMedia({ media: 'screen' });

      // On A4, with a margin.
      await chip(page, 'A4').click();
      await print.click();
      expect(await printed(page)).toBe(2);
      await expect(page.locator('[data-print-root] article[data-receipt="a4"]')).toHaveCount(1);
      expect(await page.locator('[data-print-root] style').textContent()).toContain('@page { size: A4; margin: 12mm; }');
      expect(await blockingViolations(page), 'the sale done').toEqual([]);
    });

    await test.step('«بيع جديد» starts the next sale', async () => {
      await page.getByRole('button', { name: 'بيع جديد' }).click();
      await expect(page.getByText('السلة فارغة')).toBeVisible();
    });

    await test.step('a discount above the cashier’s limit waits for a manager’s PIN: a wrong one is refused, hers approves', async () => {
      const caseItem = find(items, (item) => item.sku === 'ACC-CASE15', 'case');
      await search.focus();
      await scanWithReader(page, caseItem.barcode ?? '');
      await expect(cartLines(page)).toHaveCount(1);
      await page.getByRole('button', { name: /^عدّل .*كفر شفاف iPhone 15/ }).click();
      const line = page.getByRole('dialog', { name: /كفر شفاف iPhone 15/ });
      await chip(line, 'نسبة').click();
      await line.getByLabel('نسبة الخصم').fill('10');
      await line.getByRole('button', { name: 'طبّق' }).click();
      await expect(line).toBeHidden();
      await expect(page.locator('[data-slot="approvals-needed"]')).toContainText('فوق حدك');

      await chip(page, 'نقد').click();
      await payButton(page).click();
      await expect(sheet).toBeVisible();
      await sheet.getByRole('group', { name: 'مبالغ سريعة' }).getByRole('button').first().click();
      await sheet.getByRole('button', { name: 'أكمل البيع' }).click();

      const approval = page.getByRole('dialog', { name: 'موافقة مدير' });
      await expect(approval).toBeVisible();
      await chip(approval, /نورة/).click();
      await approval.getByLabel(/الرمز/).fill('1111');
      await approval.getByRole('button', { name: 'وافق وأكمل البيع' }).click();
      await expect(approval).toContainText('قبل قفل الرمز');
      await expect(approval.getByLabel(/الرمز/)).toHaveValue('');

      await approval.getByLabel(/الرمز/).fill('2580');
      await approval.getByRole('button', { name: 'وافق وأكمل البيع' }).click();
      await expect(page.getByRole('heading', { name: 'تم البيع' })).toBeVisible();
      await expect(page.getByRole('region', { name: 'الإيصال' })).toContainText('الخصم');
      expect(await shiftDocuments(page, 'الدرج 2')).toBe(2);
    });
    expect(errors).toEqual([]);
  });
});

test.describe('the owner on a phone', () => {
  test.use({ viewport: PHONE, hasTouch: true });

  test('sells from the list, pays in cash with change, and prints the receipt; read-only mode holds the sale', async ({ page }) => {
    test.setTimeout(180_000);
    const errors = watchForErrors(page);
    await page.goto('/v2/sell');
    await expect(title(page, 'البيع')).toBeVisible(OPENING);
    const items = await sellables(page, 'owner');
    const charger = find(items, (item) => item.sku === 'ACC-CHG20', 'charger');

    const bar = page.locator('[data-slot="phone-bar"]');
    await test.step('a tap on a tile puts it in the cart; the bar keeps the total in sight', async () => {
      await page.getByRole('textbox', { name: 'امسح الباركود أو الـIMEI، أو اكتب اسم المنتج' }).fill('شاحن');
      await page.locator('button[data-sellable]').filter({ hasText: charger.label }).click();
      await expect(bar).toContainText(money(charger.price));
      await bar.locator('[data-slot="open-cart"]').click();
      const cart = page.getByRole('dialog', { name: /السلة/ });
      await expect(cart).toBeVisible();
      await expect(cart.locator('[data-slot="cart-lines"] > li')).toHaveCount(1);
      expect(await smallTargets(page), 'the cart sheet').toEqual([]);
      await page.keyboard.press('Escape');
      await expect(cart).toBeHidden();
    });

    await test.step('pays in cash, with change, and the receipt shows', async () => {
      await bar.getByRole('button', { name: 'ادفع' }).click();
      const sheet = page.getByRole('dialog', { name: 'الدفع' });
      await expect(sheet).toBeVisible();
      await sheet.getByLabel('المستلم من الزبون').fill('100');
      await expect(sheet.locator('[data-slot="pay-change"]')).toContainText(money(10_000 - charger.price));
      await sheet.getByRole('button', { name: 'أكمل البيع' }).click();
      await expect(page.getByRole('heading', { name: 'تم البيع' })).toBeVisible();
      await expect(page.locator('[data-slot="done-change"]')).toContainText(money(10_000 - charger.price));

      await stubPrint(page);
      const preview = page.getByRole('region', { name: 'الإيصال' });
      await expect(preview.getByRole('img', { name: 'رمز التحقق من الفاتورة' })).toBeVisible();
      await page.getByRole('button', { name: 'اطبع الإيصال' }).click();
      expect(await printed(page)).toBe(1);
      await expect(page.locator('[data-print-root] [data-slot="receipt-line"]')).toHaveCount(1);
      expect(await smallTargets(page), 'the sale done').toEqual([]);
      expect(await blockingViolations(page), 'the sale done').toEqual([]);
    });

    await test.step('in read-only mode the cart still fills, and «ادفع» says why it waits', async () => {
      await page.getByRole('button', { name: 'بيع جديد' }).click();
      await page.getByRole('textbox', { name: 'امسح الباركود أو الـIMEI، أو اكتب اسم المنتج' }).fill('شاحن');
      await page.locator('button[data-sellable]').filter({ hasText: charger.label }).click();
      await runDemoTool(page, 'demo_toggle_addon', { addon_key: 'base', state: 'lapsed' });
      await expect(page.getByText('المحل في وضع القراءة لأن الاشتراك متوقف')).toBeVisible();
      const pay = bar.getByRole('button', { name: 'ادفع' });
      await expect(pay).toHaveAttribute('aria-disabled', 'true');
      await expect(pay).toHaveAccessibleDescription('متوقف في وضع القراءة');
      // A tap on it anyway: Playwright waits for an aria-disabled button to be enabled, a finger does not.
      await pay.click({ force: true });
      await expect(page.getByRole('dialog', { name: 'الدفع' })).toHaveCount(0);
    });
    expect(errors).toEqual([]);
  });
});

test.describe('the till on a keyboard', () => {
  test.use({ viewport: DESKTOP });

  test('scan, Enter to pay, Escape to close; a cart parked, resumed from «المعلّقة», and another discarded', async ({ page, context }) => {
    test.setTimeout(180_000);
    const errors = watchForErrors(page);
    await actAs(context, 'cashier');
    await page.goto('/v2/sell');
    await expect(title(page, 'البيع')).toBeVisible(OPENING);
    const items = await sellables(page, 'cashier');
    const charger = find(items, (item) => item.sku === 'ACC-CHG20', 'charger');
    const glass = find(items, (item) => item.sku === 'ACC-GLASS', 'screen protector');

    const search = page.getByRole('textbox', { name: 'امسح الباركود أو الـIMEI، أو اكتب اسم المنتج' });
    const sheet = page.getByRole('dialog', { name: 'الدفع' });
    await test.step('the search field has the focus; a scan, then Enter pays, and Escape closes', async () => {
      await expect(search).toBeFocused();
      await scanWithReader(page, charger.barcode ?? '');
      await expect(cartLines(page)).toHaveCount(1);
      await expect(page.locator('[data-slot="line-pricing"]')).toHaveCount(0);
      await page.keyboard.press('Enter');
      await expect(sheet).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(sheet).toBeHidden();
    });

    await test.step('the cash typed on the keys, and Enter completes the sale; Enter again starts the next', async () => {
      await search.focus();
      await page.keyboard.press('Enter');
      await expect(sheet).toBeVisible();
      await expect(sheet.getByLabel('المستلم من الزبون')).toBeFocused();
      // The NumPad takes halalas from the right: 1 0 0 0 0 is 100.00.
      for (const key of ['1', '0', '0', '0', '0']) await page.keyboard.press(key);
      await expect(sheet.locator('[data-slot="pay-change"]')).toContainText(money(10_000 - charger.price));
      await page.keyboard.press('Enter');
      await expect(page.getByRole('heading', { name: 'تم البيع' })).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.getByText('السلة فارغة')).toBeVisible();
    });

    await test.step('a cart parked with a name goes to «المعلّقة», and comes back to the till', async () => {
      await search.focus();
      await scanWithReader(page, glass.barcode ?? '');
      await expect(cartLines(page)).toHaveCount(1);
      await page.getByRole('button', { name: 'علّق', exact: true }).click();
      const park = page.getByRole('dialog', { name: 'علّق السلة' });
      await park.getByLabel('اسم للسلة').fill('زبون اللاصقة');
      await park.getByRole('button', { name: 'علّق', exact: true }).click();
      await expect(park).toBeHidden();
      await expect(page.getByText('السلة فارغة')).toBeVisible();

      await page.getByRole('link', { name: 'المعلّقة' }).click();
      await expect(title(page, 'المعلّقة')).toBeVisible();
      const ours = page.locator('[data-parked]').filter({ hasText: 'زبون اللاصقة' });
      await expect(ours).toBeVisible();
      // The demo's own, parked earlier today, is there too.
      await expect(page.locator('[data-parked]')).toHaveCount(2);
      expect(await smallTargets(page), 'parked').toEqual([]);
      expect(await blockingViolations(page), 'parked').toEqual([]);

      await ours.getByRole('button', { name: 'أعدها إلى البيع' }).click();
      await expect(title(page, 'البيع')).toBeVisible();
      await expect(cartLines(page)).toHaveCount(1);
      await expect(page.locator('[data-slot="cart"]')).toContainText('زبون اللاصقة');
    });

    await test.step('the other one is discarded, after a confirmation', async () => {
      await page.getByRole('link', { name: 'المعلّقة' }).click();
      const other = page.locator('[data-parked]').filter({ hasNotText: 'زبون اللاصقة' });
      await other.getByRole('button', { name: 'احذفها' }).click();
      const confirm = page.getByRole('alertdialog');
      await confirm.getByRole('button', { name: 'احذفها' }).click();
      await expect(confirm).toBeHidden();
      await expect(other).toHaveCount(0);
    });
    expect(errors).toEqual([]);
  });
});

test('the full-screen bar keeps the title and the branch whole, for a manager in two branches, on a phone and a tablet', async ({ page, context }) => {
  const errors = watchForErrors(page);
  await actAs(context, 'manager');
  await page.setViewportSize(PHONE);
  await page.goto('/v2/sell');
  await expect(title(page, 'البيع')).toBeVisible(OPENING);
  for (const size of [PHONE, { width: 834, height: 1112 }]) {
    await page.setViewportSize(size);
    await expect(page.getByRole('button', { name: /^الفرع: / })).toBeVisible();
    // The way out keeps its name, its arrow alone on a phone.
    await expect(page.getByRole('link', { name: 'اخرج من البيع' })).toBeVisible();
    expect(await cutInBar(page), `${size.width}px: «البيع»`).toEqual([]);
    await page.getByRole('link', { name: 'المعلّقة' }).click();
    await expect(title(page, 'المعلّقة')).toBeVisible();
    expect(await cutInBar(page), `${size.width}px: «المعلّقة»`).toEqual([]);
    expect(await smallTargets(page), `${size.width}px`).toEqual([]);
    await page.getByRole('link', { name: 'البيع', exact: true }).click();
    await expect(title(page, 'البيع')).toBeVisible();
  }
  expect(errors).toEqual([]);
});
