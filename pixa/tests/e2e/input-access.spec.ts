import { expect, test, type Locator, type Page } from '@playwright/test';
import { blockingViolations, openGallery, watchForErrors } from './support';

const INPUT = '/input';
const ACCESS = '/access';

/** A gallery panel, by its title. */
function panel(page: Page, title: string): Locator {
  return page.getByRole('heading', { level: 3, name: title }).locator('..');
}

interface Stroke {
  key: string;
  code: string;
}

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';

/** Digits as an Arabic layout types them: Arabic-Indic keys, on the digit row's codes. */
function onArabicLayout(digits: string): Stroke[] {
  return [...digits].map((digit) => ({ key: ARABIC_INDIC[Number(digit)] ?? digit, code: `Digit${digit}` }));
}

/** Digits as a US layout types them. */
function onUsLayout(digits: string): Stroke[] {
  return [...digits].map((digit) => ({ key: digit, code: `Digit${digit}` }));
}

/**
 * Key presses, `gapMs` apart, then Enter, sent to an element as a scanner
 * sends them. Dispatched in the page, so the pace is the test's, not that of
 * the protocol between Playwright and a busy CI machine.
 */
async function sendKeys(target: Locator, strokes: readonly Stroke[], gapMs: number) {
  await target.evaluate(
    async (element, { strokes, gapMs }) => {
      const press = (key: string, code: string) =>
        element.dispatchEvent(new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true, composed: true }));
      for (const { key, code } of strokes) {
        press(key, code);
        await new Promise((resolve) => setTimeout(resolve, gapMs));
      }
      press('Enter', 'Enter');
    },
    { strokes, gapMs },
  );
}

test.describe('NumPad', () => {
  test('its keys enter halalas from the right, as on a till', async ({ page }) => {
    const errors = watchForErrors(page);
    await openGallery(page, INPUT);
    const cash = panel(page, 'النقد عند الدفع');
    const amount = cash.getByRole('textbox', { name: 'المبلغ المستلم' });
    const keys = cash.getByRole('group', { name: 'لوحة الأرقام' });
    await expect(amount).toHaveValue('0.00');

    for (const key of ['1', '2', '5', '0']) await keys.getByRole('button', { name: key, exact: true }).click();
    await expect(amount).toHaveValue('12.50');
    // A tapped key leaves focus where it was: no keyboard opens on a phone.
    await expect(keys.getByRole('button', { name: '0', exact: true })).not.toBeFocused();

    await keys.getByRole('button', { name: 'امسح آخر رقم' }).click();
    await expect(amount).toHaveValue('1.25');
    await keys.getByRole('button', { name: '00', exact: true }).click();
    await expect(amount).toHaveValue('125.00');
    await cash.getByRole('button', { name: 'صفّر' }).click();
    await expect(amount).toHaveValue('0.00');
    expect(errors).toEqual([]);
  });

  test('its keys stay in a phone’s order in Arabic: 1 on the left, never mirrored', async ({ page }) => {
    await openGallery(page, INPUT);
    const keys = panel(page, 'النقد عند الدفع').getByRole('group', { name: 'لوحة الأرقام' });
    const one = await keys.getByRole('button', { name: '1', exact: true }).boundingBox();
    const three = await keys.getByRole('button', { name: '3', exact: true }).boundingBox();
    if (!one || !three) throw new Error('the keys have no box');
    expect(one.x).toBeLessThan(three.x);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  });

  test('a quick amount picks the amount, and the next digit starts a new one', async ({ page }) => {
    await openGallery(page, INPUT);
    const cash = panel(page, 'النقد عند الدفع');
    const amount = cash.getByRole('textbox', { name: 'المبلغ المستلم' });
    const quick = cash.getByRole('group', { name: 'مبالغ سريعة' }).getByRole('button');
    await expect(quick).toHaveCount(4);
    await expect(quick.first()).toContainText('بالضبط');

    await quick.first().click();
    await expect(amount).toHaveValue('87.25');
    await expect(quick.first()).toHaveAttribute('aria-pressed', 'true');
    await quick.nth(3).click();
    await expect(amount).toHaveValue('100.00');
    await expect(quick.first()).toHaveAttribute('aria-pressed', 'false');

    await cash.getByRole('group', { name: 'لوحة الأرقام' }).getByRole('button', { name: '5', exact: true }).click();
    await expect(amount).toHaveValue('0.05');
  });

  test('the keyboard types into it: digits, Arabic-Indic too, Backspace, and Delete to clear', async ({ page }) => {
    await openGallery(page, INPUT);
    const amount = panel(page, 'النقد عند الدفع').getByRole('textbox', { name: 'المبلغ المستلم' });
    await amount.focus();
    await page.keyboard.type('4200');
    await expect(amount).toHaveValue('42.00');
    await page.keyboard.press('Backspace');
    await expect(amount).toHaveValue('4.20');

    // An Arabic layout's digit row types Arabic-Indic digits.
    await sendKeys(amount, onArabicLayout('5'), 0);
    await expect(amount).toHaveValue('42.05');

    await page.keyboard.press('Delete');
    await expect(amount).toHaveValue('0.00');
  });

  test('in riyals, digits are whole riyals', async ({ page }) => {
    await openGallery(page, INPUT);
    const drawer = panel(page, 'عدّ الدرج');
    const keys = drawer.getByRole('group', { name: 'لوحة الأرقام' });
    for (const key of ['1', '2', '5']) await keys.getByRole('button', { name: key, exact: true }).click();
    await expect(drawer.getByRole('textbox', { name: 'النقد في الدرج' })).toHaveValue('125');
  });
});

test.describe('ScanInput and useWedgeScanner', () => {
  test('a scanner’s burst in the field, on an Arabic layout, comes out as the IMEI it scanned', async ({ page }) => {
    const errors = watchForErrors(page);
    await openGallery(page, INPUT);
    const sale = panel(page, 'في البيع');
    const field = sale.getByRole('textbox', { name: 'امسح أو ابحث' });
    await sendKeys(field, onArabicLayout('352093124182253'), 4);

    const row = sale.getByRole('list', { name: 'آخر ما مُسح' }).getByRole('listitem').first();
    await expect(row).toContainText('IMEI');
    await expect(row).toContainText('من القارئ');
    // Shown in the groups printed on the box: 35 209312 418225 3.
    await expect(row).toContainText('418225');
    await expect(field).toHaveValue('');
    expect(errors).toEqual([]);
  });

  test('a code typed by hand and ended with Enter is read too, from the keyboard', async ({ page }) => {
    await openGallery(page, INPUT);
    const sale = panel(page, 'في البيع');
    const field = sale.getByRole('textbox', { name: 'امسح أو ابحث' });
    await field.fill('4006381333931');
    await field.press('Enter');
    const row = sale.getByRole('list', { name: 'آخر ما مُسح' }).getByRole('listitem').first();
    await expect(row).toContainText('باركود');
    await expect(row).toContainText('4006381333931');
    await expect(row).toContainText('من لوحة المفاتيح');
  });

  test('fifteen digits that fail the check digit stay in the field, with what to check', async ({ page }) => {
    await openGallery(page, INPUT);
    const sale = panel(page, 'في البيع');
    const field = sale.getByRole('textbox', { name: 'امسح أو ابحث' });
    await field.fill('352093124182254');
    await field.press('Enter');

    const alert = sale.getByRole('alert');
    await expect(alert).toContainText('رقم IMEI غير صحيح.');
    await expect(alert).toContainText('*#06#');
    await expect(field).toHaveValue('352093124182254');
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await expect(sale.getByRole('list', { name: 'آخر ما مُسح' })).toHaveCount(0);

    // Corrected, it goes through.
    await field.fill('352093124182253');
    await expect(field).not.toHaveAttribute('aria-invalid', 'true');
    await field.press('Enter');
    await expect(sale.getByRole('list', { name: 'آخر ما مُسح' }).getByRole('listitem')).toHaveCount(1);
  });

  test('the field keeps the code after a scan when asked to', async ({ page }) => {
    await openGallery(page, INPUT);
    const receiving = panel(page, 'في الاستلام');
    const field = receiving.getByRole('textbox', { name: 'IMEI الجهاز' });
    await sendKeys(field, onUsLayout('352093124182253'), 4);
    await expect(receiving.getByRole('list', { name: 'آخر ما مُسح' }).getByRole('listitem')).toHaveCount(1);
    await expect(field).toHaveValue('352093124182253');
  });

  test('a scan anywhere on the page, outside the fields, is caught; typing slowly is not a scan', async ({ page }) => {
    await openGallery(page, INPUT);
    const log = page.getByRole('heading', { level: 2, name: 'useWedgeScanner' }).locator('..').locator('..');
    const body = page.locator('body');

    await sendKeys(body, onUsLayout('4006381333931'), 150);
    await expect(log).toContainText('امسح شيئًا والتركيز خارج الحقول');

    await sendKeys(body, onArabicLayout('4006381333931'), 4);
    const row = log.getByRole('list', { name: 'آخر ما مُسح' }).getByRole('listitem').first();
    await expect(row).toContainText('4006381333931');
    await expect(row).toContainText('EAN-13');
    await expect(row).toContainText('من القارئ');
  });

  test('a real keyboard’s burst on the page is a scan, and its Enter follows no link', async ({ page }) => {
    await openGallery(page, INPUT);
    // Focus on a link: a scanner's Enter would follow it, unless the scanner catches it.
    const link = page.getByRole('navigation', { name: 'أقسام نظام التصميم' }).getByRole('link', { name: 'الأساس' });
    await link.focus();
    await page.keyboard.type('4006381333931');
    await page.keyboard.press('Enter');
    const log = page.getByRole('heading', { level: 2, name: 'useWedgeScanner' }).locator('..').locator('..');
    await expect(log.getByRole('list', { name: 'آخر ما مُسح' }).getByRole('listitem').first()).toContainText('4006381333931');
    await expect(page).toHaveURL(/\/dev\/ui\/input$/);
    await expect(link).toBeFocused();
  });

  test('digits typed on a NumPad are the amount’s, not a scan', async ({ page }) => {
    await openGallery(page, INPUT);
    const cash = panel(page, 'النقد عند الدفع');
    await cash.getByRole('group', { name: 'لوحة الأرقام' }).getByRole('button', { name: '9', exact: true }).focus();
    await sendKeys(page.locator(':focus'), onUsLayout('1250005'), 4);
    await expect(cash.getByRole('textbox', { name: 'المبلغ المستلم' })).toHaveValue('12,500.05');
    const log = page.getByRole('heading', { level: 2, name: 'useWedgeScanner' }).locator('..').locator('..');
    await expect(log.getByRole('list', { name: 'آخر ما مُسح' })).toHaveCount(0);
  });
});

test.describe('access gates', () => {
  test('the owner is offered an add-on the shop lacks: its name, its price and «أضف»', async ({ page }) => {
    const errors = watchForErrors(page);
    await openGallery(page, ACCESS);
    const gate = page.locator('#addon-gate').locator('..').locator('..');
    await expect(gate.getByRole('heading', { level: 3, name: 'المحاسبة' })).toBeVisible();
    await expect(gate.getByText('شهريًا، قبل الضريبة')).toContainText('49');
    await expect(gate.getByRole('link', { name: 'أضف المحاسبة' })).toHaveAttribute('href', '/v2/addons/accounting');
    // The repairs the shop has are open.
    await expect(gate.getByRole('button', { name: 'استلم جهازًا للصيانة' })).not.toHaveAttribute('aria-disabled');
    expect(errors).toEqual([]);
  });

  test('the cashier is told the feature is not on, with no prices, and sees only what they may do', async ({ page }) => {
    await openGallery(page, `${ACCESS}?as=cashier`);
    await expect(page.getByRole('heading', { name: 'هذه الميزة غير مفعّلة في محلك' })).toBeVisible();
    await expect(page.getByText(/شهريًا/)).toHaveCount(0);
    await expect(page.getByRole('link', { name: /أضف/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'سوِّ المخزون' })).toHaveCount(0);
    // The cost (4,630) is hidden; the sale price is not.
    await expect(page.getByText('5,399')).toBeVisible();
    await expect(page.getByText('4,630')).toHaveCount(0);
    await expect(page.getByText('بموافقة مدير', { exact: true })).toBeVisible();
  });

  test('an ended add-on keeps its data, holds new work and lets its wind-down run', async ({ page }) => {
    await openGallery(page, `${ACCESS}?shop=repairs_ended`);
    await expect(page.getByText('انتهت إضافة «الصيانة»، وبياناتها باقية للقراءة.')).toBeVisible();
    const intake = page.getByRole('button', { name: 'استلم جهازًا للصيانة' });
    await expect(intake).toHaveAttribute('aria-disabled', 'true');
    await expect(intake).toHaveAccessibleDescription('يحتاج إضافة «الصيانة»');
    await expect(page.getByRole('button', { name: 'سلّم الجهاز' })).not.toHaveAttribute('aria-disabled');
    // One way back, in the notice, not one under each button.
    await expect(page.getByRole('link', { name: 'أضف الصيانة' })).toHaveCount(1);
  });

  test('read-only mode holds what may not run, says why once, and gives the owner the way to pay', async ({ page }) => {
    await openGallery(page, `${ACCESS}?shop=read_only`);
    const notice = page.locator('[data-slot="read-only-notice"]');
    await expect(notice).toContainText('المحل في وضع القراءة لأن الاشتراك متوقف');
    await expect(page.getByRole('link', { name: 'ادفع الاشتراك' }).first()).toHaveAttribute('href', '/v2/settings/subscription');

    const sell = page.getByRole('button', { name: 'ابدأ البيع' });
    await expect(sell).toHaveAttribute('aria-disabled', 'true');
    await expect(sell).toHaveAccessibleDescription('متوقف في وضع القراءة');
    // Held, not gone: it still takes focus, so a keyboard or a screen reader finds it and its reason.
    await sell.focus();
    await expect(sell).toBeFocused();

    // What the shop owes its customers still runs (D17).
    await expect(page.getByRole('button', { name: 'أرجع الفاتورة 1284' })).not.toHaveAttribute('aria-disabled');
    await expect(page.getByRole('button', { name: 'سلّم الجهاز' })).not.toHaveAttribute('aria-disabled');
  });

  test('in read-only mode the team is told who can pay, with no link', async ({ page }) => {
    await openGallery(page, `${ACCESS}?as=cashier&shop=read_only`);
    await expect(page.locator('[data-slot="read-only-notice"]')).toContainText('يستطيع المالك الدفع');
    await expect(page.getByRole('link', { name: 'ادفع الاشتراك' })).toHaveCount(0);
  });

  test('who looks and how the shop stands are chosen on the page and kept in the URL', async ({ page }) => {
    await openGallery(page, ACCESS);
    await page.getByText('الكاشير', { exact: true }).click();
    await expect(page).toHaveURL(/as=cashier/);
    await page.getByText('وضع القراءة', { exact: true }).click();
    await expect(page).toHaveURL(/shop=read_only/);
    await expect(page.locator('[data-slot="read-only-notice"]')).toContainText('يستطيع المالك الدفع');
  });
});

const states = [
  { name: 'the cashier', path: `${ACCESS}?as=cashier` },
  { name: 'an ended add-on', path: `${ACCESS}?shop=repairs_ended` },
  { name: 'read-only, owner', path: `${ACCESS}?shop=read_only` },
  { name: 'read-only, cashier', path: `${ACCESS}?as=cashier&shop=read_only` },
] as const;

for (const theme of ['light', 'dark'] as const) {
  for (const { name, path } of states) {
    test(`the access page for ${name} has no serious or critical axe violations in ${theme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await openGallery(page, path);
      const blocking = await blockingViolations(page);
      expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([]);
    });
  }

  test(`a picked quick amount and a scan error have no serious or critical axe violations in ${theme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await openGallery(page, INPUT);
    const cash = panel(page, 'النقد عند الدفع');
    await cash.getByRole('group', { name: 'مبالغ سريعة' }).getByRole('button').first().click();
    const field = page.getByRole('textbox', { name: 'امسح أو ابحث' });
    await field.fill('352093124182254');
    await field.press('Enter');
    await expect(page.getByRole('alert')).toBeVisible();
    const blocking = await blockingViolations(page);
    expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([]);
  });
}
