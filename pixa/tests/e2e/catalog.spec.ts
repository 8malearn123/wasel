import { expect, test, type Page } from '@playwright/test';
import type { DemoPersona } from '../../src/backend/adapters/pglite/demo-db.generated';
import {
  FREE,
  MALAZ_GALAXY,
  openDevice,
  openProduct,
  openProducts,
  rowsOf,
  SOLD_IPHONE,
  TAKEN,
  title,
  USED_IPHONE,
  WRONG_CHECK,
} from './catalog-support';
import { actAs, blockingViolations, OPENING, queryDemo, runDemoTool, smallTargets, watchForErrors } from './support';

/*
 * M1's catalog and devices on the demo (docs/design/ia.md, «المخزون»): one
 * journey per role. The owner files a phone of six colors and three
 * storages, prices an option, archives the product and brings it back, then
 * corrects a device's IMEI and its price in its branch, and finds a device
 * with ⌘K. The manager adds a category and an option, and is told where an
 * IMEI is corrected. The cashier sees stock and prices but no cost and no
 * edits, opens another branch's device without its receipt (D32), and the
 * database refuses what the screens hide. The accountant sees cost, edits
 * nothing, and is refused too.
 */

/** The persona's shop and first branch, for calling the database as the screens would. */
async function scopeOf(page: Page, persona: DemoPersona) {
  const { data } = await queryDemo(page, 'get_session', {}, persona);
  const session = data as { memberships: { shop_id: string }[]; active?: { shop_id: string; branches: { id: string }[] } | null };
  const shopId = session.active?.shop_id ?? session.memberships[0]?.shop_id ?? '';
  return { shop_id: shopId, branch_id: session.active?.branches[0]?.id ?? null };
}

/** A test that opens the demo twice: on a busy machine the openings take most of the usual 30 s (D35). */
const TWO_OPENINGS = 60_000;

/** A product the database would take from a member who may manage the catalog. */
const NEW_CASE = { kind: 'accessory', name: 'كفر تجربة', tracking: 'quantity', variants: [{ price: 4900 }] };

test.describe('the catalog and the devices', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('the owner files a phone in 18 options, prices one, archives it and brings it back', async ({ page, context }) => {
    test.setTimeout(90_000);
    const errors = watchForErrors(page);
    await actAs(context, 'owner');
    await openProducts(page);

    await test.step('the search and the kind narrow the list', async () => {
      await page.getByRole('searchbox', { name: 'ابحث في الأصناف' }).fill('iphone 15');
      await expect(page.getByRole('row', { name: /Galaxy/ })).toHaveCount(0);
      await expect(page.getByRole('row', { name: /iPhone 15 Pro Max/ })).toBeVisible();
      await page.getByRole('searchbox', { name: 'ابحث في الأصناف' }).fill('');
    });

    await test.step('six colors and three storages make 18 options, each storage at its price', async () => {
      await page.getByRole('button', { name: 'أضف صنفًا' }).click();
      const sheet = page.getByRole('dialog', { name: 'صنف جديد' });
      await expect(sheet).toBeVisible();
      await sheet.getByRole('textbox', { name: 'الاسم' }).fill('iPhone 16');
      await sheet.getByRole('combobox', { name: 'التصنيف' }).selectOption({ label: 'جوالات › آيفون' });
      const colors = sheet.getByRole('textbox', { name: 'الألوان' });
      await colors.fill('أسود، أبيض، أزرق، وردي، أخضر، ذهبي');
      await colors.press('Enter');
      const offered = sheet.getByRole('group', { name: 'اقتراحات السعات' });
      for (const storage of ['128GB', '256GB', '512GB']) await offered.getByRole('button', { name: storage }).click();
      await expect(sheet.getByRole('list', { name: 'ستُضاف هذه الخيارات' }).getByRole('listitem')).toHaveCount(18);

      // Sent without the prices, it says which are missing, and sends nothing.
      await sheet.getByRole('button', { name: 'أضف الصنف' }).click();
      await expect(sheet.getByRole('textbox', { name: /128GB/ })).toHaveAttribute('aria-invalid', 'true');
      await sheet.getByRole('textbox', { name: /128GB/ }).fill('3999');
      await sheet.getByRole('textbox', { name: /256GB/ }).fill('4499');
      await sheet.getByRole('textbox', { name: /512GB/ }).fill('5,299.50');
      await sheet.getByRole('button', { name: 'أضف الصنف' }).click();

      await expect(sheet).toBeHidden();
      await expect(title(page, 'iPhone 16')).toBeVisible();
      // A name not in plain Arabic comes isolated (FSI…PDI) in a sentence.
      await expect(page.getByText(/^أُضيف الصنف «\u2068?iPhone 16\u2069?»$/)).toBeVisible();
      const options = page.getByRole('grid', { name: 'الخيارات' });
      await expect(page.getByRole('status').filter({ hasText: '18 نتيجة' })).toBeVisible();
      await expect(options.getByRole('row', { name: /512GB.*ذهبي/ })).toContainText('5,299.50');
    });

    await test.step('an option’s price changes, and its history says who set it', async () => {
      await page.getByRole('grid', { name: 'الخيارات' }).getByRole('gridcell', { name: /128GB.*أسود/ }).click();
      const sheet = page.getByRole('dialog', { name: /128GB.*أسود/ });
      await sheet.getByRole('textbox', { name: 'السعر' }).fill('3899');
      await sheet.getByRole('button', { name: 'احفظ الخيار' }).click();
      await expect(sheet).toBeHidden();
      await expect(page.getByText('حُفظ الخيار')).toBeVisible();
      await page.getByRole('grid', { name: 'الخيارات' }).getByRole('gridcell', { name: /128GB.*أسود/ }).click();
      await expect(page.getByRole('dialog').getByRole('listitem')).toHaveCount(2);
      await page.keyboard.press('Escape');
    });

    await test.step('archived, it says so and leaves the list; brought back, it returns', async () => {
      await page.getByRole('button', { name: 'أرشف الصنف' }).click();
      const confirm = page.getByRole('alertdialog', { name: /^أرشف «\u2068?iPhone 16\u2069?»؟$/ });
      await confirm.getByRole('button', { name: 'أرشف الصنف' }).click();
      await expect(page.getByText('هذا الصنف مؤرشف: لا يُباع ولا يُستلم حتى تعيده إلى القائمة.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'أضف خيارات' })).toHaveCount(0);

      await page.getByRole('link', { name: 'الأصناف' }).first().click();
      await expect(page.getByRole('row', { name: /iPhone 15 Pro Max/ })).toBeVisible();
      await expect(page.getByRole('row', { name: /iPhone 16/ })).toHaveCount(0);
      await page.getByRole('button', { name: 'العرض: القائمة' }).click();
      await page.getByRole('menuitemradio', { name: 'المؤرشفة' }).click();
      await page.getByRole('gridcell', { name: /iPhone 16/ }).click();
      await page.getByRole('button', { name: 'أعد الصنف إلى القائمة' }).click();
      await expect(page.getByText('أُعيد الصنف إلى القائمة')).toBeVisible();
      await expect(page.getByRole('button', { name: 'أضف خيارات' })).toBeVisible();
    });
    expect(errors).toEqual([]);
  });

  test('the owner corrects an IMEI and a price in its branch, and ⌘K opens a device', async ({ page, context }) => {
    test.setTimeout(90_000);
    const errors = watchForErrors(page);
    await actAs(context, 'owner');
    await openDevice(page, SOLD_IPHONE);

    await test.step('a sold device: its sale ends its life, and its number is no longer corrected', async () => {
      const life = page.getByRole('region', { name: 'سيرة الجهاز' });
      await expect(life.getByText('بِيع في فرع العليا')).toBeVisible();
      await expect(life.getByText(/^الفاتورة /)).toBeVisible();
      await expect(life.getByText('لم يُبع بعد')).toHaveCount(0);
      // Sold, perhaps for less: its price is the one it was listed at, and the invoice has the rest.
      await expect(page.getByText('السعر المعروض', { exact: true })).toBeVisible();
      await expect(page.getByText('سعر بيعه في فاتورته')).toBeVisible();
      await expect(page.getByRole('button', { name: 'صحّح الـIMEI' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'عدّل الجهاز' })).toHaveCount(0);
    });

    await openDevice(page, USED_IPHONE);

    await test.step('its page: the price and its own cost, its numbers, its receipt in its life', async () => {
      await expect(title(page, /iPhone 13/)).toBeVisible();
      await expect(page.getByText(/^مستعمل، الدرجة \u2068?B\u2069?$/)).toBeVisible();
      await expect(page.getByText('سعر البيع', { exact: true })).toBeVisible();
      await expect(page.getByText('تكلفة هذا الجهاز بعينه')).toBeVisible();
      const life = page.getByRole('region', { name: 'سيرة الجهاز' });
      await expect(life.getByText('استُلم في فرع العليا')).toBeVisible();
      await expect(life.getByRole('link', { name: /^سند الاستلام \u2068?GR-000003\u2069?$/ })).toHaveAttribute(
        'href',
        /\/v2\/inventory\/receiving\//,
      );
      await expect(life.getByText('لم يُبع بعد')).toBeVisible();
    });

    await test.step('the IMEI is checked as it is typed, then corrected, and its life keeps the old one', async () => {
      await page.getByRole('button', { name: 'صحّح الـIMEI' }).click();
      const sheet = page.getByRole('dialog', { name: 'صحّح الـIMEI' });
      const imei = sheet.getByRole('textbox', { name: 'IMEI' });
      await expect(imei).toHaveValue(USED_IPHONE);
      await expect(sheet.getByText('هذا رقمه الآن.')).toBeVisible();
      await imei.fill(WRONG_CHECK);
      await expect(imei).toHaveAttribute('aria-invalid', 'true');
      await imei.fill(TAKEN);
      await expect(sheet.getByText('هذا الرقم مسجل لجهاز آخر في محلك.')).toBeVisible();
      await expect(sheet.getByRole('link', { name: 'افتح ذلك الجهاز' })).toBeVisible();
      await imei.fill(FREE);
      await expect(sheet.getByText('رقم صحيح، وغير مسجل لجهاز آخر.')).toBeVisible();
      // The reason is asked for.
      await sheet.getByRole('button', { name: 'صحّح الـIMEI' }).click();
      await expect(sheet.getByRole('textbox', { name: 'السبب' })).toHaveAttribute('aria-invalid', 'true');
      await sheet.getByRole('textbox', { name: 'السبب' }).fill('خطأ في المسح عند الاستلام');
      await sheet.getByRole('button', { name: 'صحّح الـIMEI' }).click();
      await expect(sheet).toBeHidden();
      await expect(page.getByText('صُحّح الـIMEI')).toBeVisible();
      await expect(page.getByRole('region', { name: 'أرقام الجهاز' })).toContainText('35 332811 731050 6');
      const life = page.getByRole('region', { name: 'سيرة الجهاز' });
      await expect(life.getByText('صُحّح رقمه')).toBeVisible();
      await expect(life.getByText(/كان .*35 332811 731002 7.*، وصار .*35 332811 731050 6/)).toBeVisible();
    });

    await test.step('its price changes, and its life says from what to what', async () => {
      await page.getByRole('button', { name: 'عدّل الجهاز' }).click();
      const sheet = page.getByRole('dialog', { name: 'عدّل الجهاز' });
      await expect(sheet.getByRole('textbox', { name: 'سعر البيع' })).toHaveValue('1749');
      await sheet.getByRole('textbox', { name: 'سعر البيع' }).fill('1699');
      await sheet.getByRole('button', { name: 'احفظ' }).click();
      await expect(sheet).toBeHidden();
      await expect(page.getByText('حُفظت صفات الجهاز')).toBeVisible();
      const life = page.getByRole('region', { name: 'سيرة الجهاز' });
      await expect(life.getByText('عُدّلت صفاته')).toBeVisible();
      await expect(life.getByText(/السعر من .*1,749.* إلى .*1,699/)).toBeVisible();
    });

    await test.step('⌘K finds the device by its new IMEI and opens its page; a product opens its own', async () => {
      const here = page.url();
      await page.goto('/v2/inventory/products');
      await expect(title(page, 'الأصناف')).toBeVisible(OPENING);
      await page.keyboard.press('ControlOrMeta+KeyK');
      const search = page.getByRole('dialog', { name: 'ابحث في PIXA' });
      await search.getByRole('combobox').fill(FREE);
      await search.getByRole('option', { name: /iPhone 13/ }).click();
      await expect(page).toHaveURL(here);
      await expect(title(page, /iPhone 13/)).toBeVisible();

      await page.keyboard.press('ControlOrMeta+KeyK');
      await search.getByRole('combobox').fill('Galaxy S24');
      await search.getByRole('option', { name: /Galaxy S24/ }).first().click();
      await expect(page).toHaveURL(/\/v2\/inventory\/products\/[0-9a-f-]{36}$/);
      await expect(title(page, 'Galaxy S24')).toBeVisible();
    });
    expect(errors).toEqual([]);
  });

  test('the manager adds a category and an option, and is told where an IMEI is corrected', async ({ page, context }) => {
    test.setTimeout(TWO_OPENINGS);
    const errors = watchForErrors(page);
    await actAs(context, 'manager');
    await openProducts(page);

    await test.step('a category under another', async () => {
      await page.getByRole('button', { name: 'التصنيفات' }).click();
      const sheet = page.getByRole('dialog', { name: 'التصنيفات' });
      await sheet.getByRole('textbox', { name: 'تصنيف جديد' }).fill('سماعات');
      await sheet.getByRole('combobox', { name: 'تحت' }).selectOption({ label: 'إكسسوارات' });
      await sheet.getByRole('button', { name: 'أضف التصنيف' }).click();
      await expect(page.getByText('أُضيف التصنيف «سماعات»')).toBeVisible();
      await expect(sheet.getByText('سماعات', { exact: true })).toBeVisible();
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'التصنيف: الكل' }).click();
      await expect(page.getByRole('menuitemcheckbox', { name: 'إكسسوارات › سماعات' })).toBeVisible();
      await page.keyboard.press('Escape');
    });

    await test.step('an option for a product that has some, the ones it has left out', async () => {
      await openProduct(page, 'iPhone 15');
      await page.getByRole('button', { name: 'أضف خيارات' }).click();
      const sheet = page.getByRole('dialog', { name: 'أضف خيارات' });
      const colors = sheet.getByRole('textbox', { name: 'الألوان' });
      await colors.fill('أسود، أخضر');
      await colors.press('Enter');
      await sheet.getByRole('group', { name: 'اقتراحات السعات' }).getByRole('button', { name: '128GB' }).click();
      // «128GB · أسود» is the product's already.
      await expect(sheet.getByRole('list', { name: 'ستُضاف هذه الخيارات' }).getByRole('listitem')).toHaveCount(2);
      await expect(sheet.getByText('موجود')).toBeVisible();
      await sheet.getByRole('textbox', { name: /128GB/ }).fill('3399');
      await sheet.getByRole('button', { name: 'أضف الخيارات' }).click();
      await expect(sheet).toBeHidden();
      await expect(page.getByText('أُضيف خيار واحد')).toBeVisible();
      await expect(page.getByRole('grid', { name: 'الخيارات' }).getByRole('row', { name: /128GB.*أخضر/ })).toBeVisible();
    });

    await test.step('another branch’s device: corrected in its branch, so no button here, and the reason why', async () => {
      await openDevice(page, MALAZ_GALAXY);
      await expect(page.getByText('يُصحَّح الرقم في فرع الجهاز: انتقل إلى فرع الملز لتصحيحه.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'صحّح الـIMEI' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'عدّل الجهاز' })).toBeVisible();
      await expect(page.getByText('متوسط تكلفة خياره')).toBeVisible();
    });
    expect(errors).toEqual([]);
  });

  test('the cashier sees stock and prices, no cost and no edits, and the database refuses them', async ({ page, context }) => {
    test.setTimeout(TWO_OPENINGS);
    const errors = watchForErrors(page);
    await actAs(context, 'cashier');
    await openProducts(page);

    await test.step('the list: no adding, stock in the cashier’s branch or all', async () => {
      await expect(page.getByRole('button', { name: 'أضف صنفًا' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'التصنيفات' })).toHaveCount(0);
      await page.getByRole('button', { name: 'المخزون في: كل الفروع' }).click();
      const stockIn = page.getByRole('menu');
      await expect(stockIn.getByRole('menuitemradio')).toHaveCount(2);
      await expect(stockIn.getByRole('menuitemradio', { name: 'فرع الملز' })).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(stockIn).toHaveCount(0);
    });

    await test.step('a product: its prices and stock, no cost, nothing to edit', async () => {
      await openProduct(page, 'iPhone 15 Pro Max');
      await expect(page.getByRole('columnheader', { name: /السعر/ })).toBeVisible();
      await expect(page.getByRole('columnheader', { name: /التكلفة/ })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'عدّل الصنف' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'أضف خيارات' })).toHaveCount(0);
      await page.getByRole('grid', { name: 'الخيارات' }).getByRole('gridcell', { name: /256GB/ }).click();
      const sheet = page.getByRole('dialog', { name: /256GB/ });
      await expect(sheet.getByText('5,299.00').first()).toBeVisible();
      await expect(sheet.getByRole('button', { name: 'احفظ الخيار' })).toHaveCount(0);
      await expect(sheet.getByText('متوسط التكلفة')).toHaveCount(0);
      await page.keyboard.press('Escape');
    });

    await test.step('another branch’s device: found, its receipt named without a link, and why (D32)', async () => {
      await openDevice(page, MALAZ_GALAXY);
      const life = page.getByRole('region', { name: 'سيرة الجهاز' });
      await expect(life.getByText(/^سند الاستلام \u2068?GR-000004\u2069?$/)).toBeVisible();
      await expect(life.getByRole('link', { name: /GR-000004/ })).toHaveCount(0);
      await expect(life.getByText('في فرع الملز، وليس من فروعك، فلا يُفتح من هنا.')).toBeVisible();
      await expect(page.getByText('التكلفة')).toHaveCount(0);
      await expect(life.getByText('تكلفة الشراء')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'عدّل الجهاز' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'صحّح الـIMEI' })).toHaveCount(0);
    });

    await test.step('what the screens hide, the database refuses', async () => {
      const unitId = page.url().split('/').at(-1) ?? '';
      const scope = await scopeOf(page, 'cashier');
      await expect(runDemoTool(page, 'create_product', { ...scope, ...NEW_CASE }, 'cashier')).rejects.toThrow(
        /permission_denied: {"perm":"catalog.manage"}/,
      );
      await expect(runDemoTool(page, 'update_unit', { ...scope, unit_id: unitId, version: 1, grade: 'B' }, 'cashier')).rejects.toThrow(
        /permission_denied: {"perm":"catalog.manage"}/,
      );
    });
    expect(errors).toEqual([]);
  });

  test('the accountant sees cost, edits nothing, and the database refuses the edits', async ({ page, context }) => {
    test.setTimeout(TWO_OPENINGS);
    const errors = watchForErrors(page);
    await actAs(context, 'accountant');
    await openProducts(page);
    await openProduct(page, 'iPhone 15 Pro Max');
    await expect(page.getByRole('columnheader', { name: /التكلفة/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'عدّل الصنف' })).toHaveCount(0);

    await openDevice(page, USED_IPHONE);
    await expect(page.getByText('تكلفة هذا الجهاز بعينه')).toBeVisible();
    await expect(page.getByRole('region', { name: 'سيرة الجهاز' }).getByText('تكلفة الشراء')).toBeVisible();
    await expect(page.getByRole('button', { name: 'عدّل الجهاز' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'صحّح الـIMEI' })).toHaveCount(0);

    const unitId = page.url().split('/').at(-1) ?? '';
    const scope = await scopeOf(page, 'accountant');
    await expect(runDemoTool(page, 'create_product', { ...scope, ...NEW_CASE }, 'accountant')).rejects.toThrow(
      /permission_denied: {"perm":"catalog.manage"}/,
    );
    await expect(
      runDemoTool(page, 'correct_unit_imei', { ...scope, unit_id: unitId, imei1: FREE, reason: 'تجربة' }, 'accountant'),
    ).rejects.toThrow(/permission_denied: {"perm":"inventory.adjust"}/);
    expect(errors).toEqual([]);
  });

  test('on a 1024px tablet the filters wait behind «الفلاتر», and the lists start on the first screen', async ({ page, context }) => {
    test.setTimeout(TWO_OPENINGS);
    await actAs(context, 'owner');
    await page.setViewportSize({ width: 1024, height: 768 });
    await openProducts(page);
    const bar = page.locator('[data-slot="filter-bar"]');
    await expect(bar.getByRole('button', { name: /^الفلاتر/ })).toBeVisible();
    await expect(bar.getByText('المؤرشفة', { exact: true })).toHaveCount(0);
    // A grid still, beside the sidebar: 45rem.
    await expect(page.getByRole('grid', { name: 'الأصناف' })).toBeVisible();
    await expect(rowsOf(page, 'الأصناف').nth(2)).toBeInViewport();

    await bar.getByRole('button', { name: /^الفلاتر/ }).click();
    const filters = page.getByRole('dialog', { name: 'الفلاتر' });
    await filters.getByText('المؤرشفة', { exact: true }).click();
    await filters.getByRole('button', { name: 'اعرض النتائج' }).click();
    await expect(page).toHaveURL(/show=archived/);
    await expect(bar.getByRole('button', { name: /^الفلاتر/ })).toHaveAccessibleName(/فلتر واحد مفعّل/);

    await page.goto('/v2/inventory/devices');
    await expect(title(page, 'الأجهزة')).toBeVisible(OPENING);
    await expect(rowsOf(page, 'الأجهزة').nth(2)).toBeInViewport();
  });

  test('on a landscape iPad the filters are one row of menus, and six rows show under the demo’s toolbar', async ({ page, context }) => {
    test.setTimeout(TWO_OPENINGS);
    await actAs(context, 'owner');
    await page.setViewportSize({ width: 1180, height: 820 });
    await openProducts(page);
    await expect(page.getByRole('region', { name: 'أدوات الديمو' })).toBeVisible();
    const bar = page.locator('[data-slot="filter-bar"]');
    const filters = bar.getByRole('group', { name: 'الفلاتر', exact: true });
    await expect(bar.getByRole('button', { name: /^الفلاتر/ })).toHaveCount(0);
    await expect(filters.getByRole('button')).toHaveCount(4);
    await expect(rowsOf(page, 'الأصناف').nth(5)).toBeInViewport({ ratio: 1 });

    // Two kinds from one menu: its button names them and looks set, and «امسح الفلاتر» takes them off.
    await filters.getByRole('button', { name: 'النوع: الكل' }).click();
    await page.getByRole('menuitemcheckbox', { name: 'إكسسوارات' }).click();
    await page.getByRole('menuitemcheckbox', { name: 'قطع غيار' }).click();
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/[?&]kind=accessory&kind=part/);
    const kinds = filters.getByRole('button', { name: 'النوع: إكسسوارات، قطع غيار' });
    await expect(kinds).toBeFocused();
    await expect(kinds).toHaveAttribute('data-set', '');
    await filters.getByRole('button', { name: 'امسح الفلاتر' }).click();
    await expect(page).not.toHaveURL(/kind=/);
    // It goes with the filters, and leaves focus on the row's first button.
    await expect(filters.getByRole('button', { name: 'النوع: الكل' })).toBeFocused();
    await expect(filters.getByRole('button', { name: 'النوع: الكل' })).not.toHaveAttribute('data-set');

    await page.goto('/v2/inventory/devices');
    await expect(title(page, 'الأجهزة')).toBeVisible(OPENING);
    await expect(rowsOf(page, 'الأجهزة').nth(5)).toBeInViewport({ ratio: 1 });
  });
});

for (const size of [
  { width: 390, height: 844 },
  { width: 1180, height: 820 },
] as const) {
  test(`at ${size.width}px every control is a 44px target, and axe finds nothing serious, light and dark`, async ({ page, context }) => {
    test.setTimeout(120_000);
    await actAs(context, 'owner');
    await page.setViewportSize(size);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openProducts(page);

    const screens: { name: string; open: () => Promise<void> }[] = [
      { name: 'products', open: async () => {} },
      // From 50rem the filters are menus: one open, with its boxes to tick.
      ...(size.width >= 800
        ? [
            {
              name: 'a filter’s menu',
              open: async () => {
                await page.getByRole('button', { name: 'التصنيف: الكل' }).click();
                await expect(page.getByRole('menuitemcheckbox').first()).toBeVisible();
              },
            },
          ]
        : []),
      {
        name: 'new product',
        open: async () => {
          if (size.width >= 800) {
            await page.keyboard.press('Escape');
            await expect(page.getByRole('menu')).toHaveCount(0);
          }
          await page.getByRole('button', { name: 'أضف صنفًا' }).click();
          const sheet = page.getByRole('dialog', { name: 'صنف جديد' });
          await sheet.getByRole('textbox', { name: 'الألوان' }).fill('أسود، أبيض');
          await sheet.getByRole('textbox', { name: 'الألوان' }).press('Enter');
          await sheet.getByRole('group', { name: 'اقتراحات السعات' }).getByRole('button', { name: '128GB' }).click();
        },
      },
      {
        name: 'categories',
        open: async () => {
          await page.keyboard.press('Escape');
          await page.getByRole('button', { name: 'التصنيفات' }).click();
          await expect(page.getByRole('dialog', { name: 'التصنيفات' })).toBeVisible();
        },
      },
      {
        name: 'product',
        open: async () => {
          await page.keyboard.press('Escape');
          await openProduct(page, 'iPhone 15 Pro Max');
        },
      },
      {
        name: 'devices',
        open: async () => {
          await page.goto('/v2/inventory/devices');
          await expect(title(page, 'الأجهزة')).toBeVisible(OPENING);
          await expect(page.locator('[data-slot="data-table"]')).toBeVisible();
        },
      },
      {
        name: 'device',
        open: async () => {
          await openDevice(page, USED_IPHONE);
        },
      },
      {
        name: 'IMEI correction',
        open: async () => {
          await page.getByRole('button', { name: 'صحّح الـIMEI' }).click();
          await page.getByRole('dialog', { name: 'صحّح الـIMEI' }).getByRole('textbox', { name: 'IMEI' }).fill(TAKEN);
          await expect(page.getByText('هذا الرقم مسجل لجهاز آخر في محلك.')).toBeVisible();
        },
      },
    ];

    for (const screen of screens) {
      await test.step(screen.name, async () => {
        await screen.open();
        await page.evaluate(async () => {
          await document.fonts.ready;
        });
        expect(await smallTargets(page), screen.name).toEqual([]);
        for (const scheme of ['light', 'dark'] as const) {
          await page.emulateMedia({ colorScheme: scheme });
          expect(await blockingViolations(page), `${screen.name}, ${scheme}`).toEqual([]);
        }
      });
    }
  });
}
