import { expect, test, type Locator, type Page } from '@playwright/test';
import type { DemoPersona } from '../../src/backend/adapters/pglite/demo-db.generated';
import { actAs, blockingViolations, OPENING, queryDemo, runDemoTool, smallTargets, watchForErrors } from './support';

/*
 * «الإضافات» and the roles of «الفريق والأدوار» (M0.3), on the demo
 * (db/pglite/demo.sql): a shop in its trial with every add-on in it, «فرع
 * إضافي» paid for its second branch, and one role of its own, «مشرف
 * مبيعات». The owner's add-ons, each with how it stands and its price
 * before VAT and with it (D13), added and removed through the demo's tool
 * with the frame following, and the monthly bill; the roles, the built-in
 * ones read only, the shop's own created, edited and deleted. No price
 * reaches the team, and the database refuses what the screens hide.
 *
 * A role members are in (`role_in_use`) needs the members of M8: it is in
 * the unit tests, on the fixtures (src/features/team/team-screen.test.tsx).
 */

const READ_ONLY = 'المحل في وضع القراءة لأن الاشتراك متوقف';
const HELD = 'متوقف في وضع القراءة';
const NOT_IN_SHOP = 'هذه الميزة غير مفعّلة في محلك';
const ASK_OWNER = 'اطلب من المالك تفعيلها.';

function title(page: Page, name: string): Locator {
  return page.getByRole('heading', { level: 1, name, exact: true });
}

function sections(page: Page): Locator {
  return page.getByRole('navigation', { name: 'الأقسام' });
}

async function open(page: Page, path: string, name: string) {
  await page.goto(path);
  await expect(title(page, name)).toBeVisible(OPENING);
}

/** The persona's shop, for the endpoints the tests ask directly (contracts 1.2). */
async function shopOf(page: Page, as: DemoPersona): Promise<string> {
  const session = await queryDemo(page, 'get_session', {}, as);
  return (session.data as { active: { shop_id: string } }).active.shop_id;
}

/** No price of PIXA's own on the page, before VAT or with it: only the owner sees them. */
async function expectNoPrices(page: Page) {
  await expect(page.locator('[data-slot="monthly-price"]')).toHaveCount(0);
  await expect(page.getByText(/قبل الضريبة|شاملة الضريبة|شاملًا الضريبة/)).toHaveCount(0);
}

/** A held action: on screen, disabled, with the reason it is read with. */
async function expectHeld(action: Locator, reason: string) {
  await expect(action).toBeVisible();
  await expect(action).toHaveAttribute('aria-disabled', 'true');
  await expect(action).toHaveAccessibleDescription(reason);
}

test.describe('the owner', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('«الإضافات»: each add-on with how it stands, what it counts and its price, and the bill beside them', async ({ page }) => {
    const errors = watchForErrors(page);
    await open(page, '/v2/addons', 'الإضافات');
    const rows = page.locator('li[data-addon]');
    await expect(rows.getByRole('heading', { level: 3 })).toHaveText([
      'فرع إضافي',
      'الصيانة',
      'المتجر الإلكتروني',
      'الولاء والتسويق',
      'المحاسبة',
      'رصيد الرسائل',
    ]);

    // In the shop's trial, its days left by the database's clock; the price before VAT, and with it.
    const repairs = page.locator('li[data-addon="repairs"]');
    await expect(repairs).toContainText('في التجربة');
    await expect(repairs).toContainText(/تنتهي تجربتها بعد \d+ يومًا/);
    const price = repairs.locator('[data-slot="monthly-price"]');
    await expect(price).toContainText('49');
    await expect(price).toContainText('شهريًا، قبل الضريبة');
    await expect(price).toContainText('56.35');
    await expect(price).toContainText('شاملة الضريبة');

    // Paid from its first day, per branch; what the database counts for it.
    const branch = page.locator('li[data-addon="extra_branch"]');
    await expect(branch).toContainText('مفعّلة');
    await expect(branch).toContainText(/تتجدد في/);
    await expect(branch).toContainText('الفروع العاملة: 2، والباقة تشمل فرعًا منها.');
    await expect(branch.locator('[data-slot="monthly-price"]')).toContainText('لكل فرع شهريًا، قبل الضريبة');

    // Paid by use: no monthly price, its balance.
    const credits = page.locator('li[data-addon="message_credits"]');
    await expect(credits).toContainText('بالاستهلاك');
    await expect(credits).toContainText('الرصيد المتبقي: 50');
    await expect(credits.locator('[data-slot="monthly-price"]')).toHaveCount(0);

    // The bill, always on the page: its total as the database gives it, and the way to its screen.
    const summary = page.locator('[data-slot="bill-summary"]');
    await expect(summary.getByRole('heading', { level: 2, name: 'فاتورتك الشهرية' })).toBeVisible();
    await expect(summary.locator('[data-slot="bill-total"]')).toContainText('533.60');
    await summary.getByRole('link', { name: 'تفاصيل «فاتورتك الشهرية»' }).click();
    await expect(title(page, 'فاتورتك الشهرية')).toBeVisible();

    // The bill: the plan and each add-on, before VAT, the VAT and the total; the cycle, the next
    // payment at the trial's end, and the prices locked from the first payment.
    const bill = page.locator('[data-slot="monthly-bill"]');
    await expect(bill).toContainText('باقة PIXA');
    await expect(bill).toContainText('فرع إضافي');
    await expect(bill).toContainText('464');
    await expect(bill).toContainText('ضريبة القيمة المضافة');
    await expect(bill).toContainText('69.60');
    await expect(bill.locator('[data-slot="bill-total"]')).toContainText('533.60');
    await expect(bill).toContainText('كل شهر، شاملًا الضريبة');
    const about = page.getByRole('region', { name: 'عن الاشتراك' });
    await expect(about).toContainText('شهرية');
    await expect(about).toContainText(/عند نهاية التجربة/);
    await expect(about).toContainText('12 شهرًا من أول دفعة');

    // Each add-on leads to its page.
    await page.goBack();
    await expect(title(page, 'الإضافات')).toBeVisible();
    await rows.getByRole('link', { name: 'المحاسبة', exact: true }).click();
    await expect(title(page, 'المحاسبة')).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'ما تفعله' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'أزل المحاسبة' })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('an add-on added and removed from its page, the frame following; a branch more on the bill, one fewer refused', async ({ page }) => {
    const errors = watchForErrors(page);
    await open(page, '/v2/addons', 'الإضافات');
    // The shop removed «الصيانة»: its section carries the owner's «+».
    await runDemoTool(page, 'demo_toggle_addon', { addon_key: 'repairs', state: 'canceled' });
    const offered = sections(page).getByRole('link', { name: 'الصيانة، إضافة غير مفعّلة' });
    const section = sections(page).getByRole('link', { name: 'الصيانة', exact: true });
    await expect(offered).toBeVisible();
    await page.locator('li[data-addon="repairs"]').getByRole('link', { name: 'الصيانة', exact: true }).click();
    await expect(title(page, 'الصيانة')).toBeVisible();
    const standing = page.locator('[data-slot="addon-standing"]');
    await expect(standing).toContainText('أُزيلت');

    // Added, into the shop's trial: the question says what follows, the price, and that the demo charges nothing.
    await page.getByRole('button', { name: 'أضف الصيانة' }).click();
    const adding = page.getByRole('alertdialog', { name: 'أضف «الصيانة»؟' });
    await expect(adding).toContainText(/تدخل تجربتك المجانية حتى/);
    await expect(adding.locator('[data-slot="monthly-price"]')).toContainText('56.35');
    await expect(adding.locator('[data-slot="demo-charge-note"]')).toHaveText('هذا ديمو: لا يُخصم شيء، ولا تصدر فاتورة.');
    await adding.getByRole('button', { name: 'أضف الصيانة' }).click();
    await expect(adding).toBeHidden();
    await expect(page.getByText('أُضيفت إضافة «الصيانة»')).toBeVisible();
    await expect(standing).toContainText('في التجربة');
    // The frame follows: the section opens.
    await expect(section).toBeVisible();
    await expect(offered).toHaveCount(0);

    // Removed: the section shows «+» again, and leads to its data, kept, with the owner's way back.
    await page.getByRole('button', { name: 'أزل الصيانة' }).click();
    const removing = page.getByRole('alertdialog', { name: 'أزل «الصيانة»؟' });
    await expect(removing.locator('[data-slot="demo-charge-note"]')).toBeVisible();
    await removing.getByRole('button', { name: 'أزل الصيانة' }).click();
    await expect(removing).toBeHidden();
    await expect(page.getByText('أُزيلت إضافة «الصيانة»')).toBeVisible();
    await expect(standing).toContainText('أُزيلت');
    await expect(offered).toBeVisible();
    await expect(section).toHaveCount(0);
    await offered.click();
    const ended = page.locator('[data-slot="addon-ended"]');
    await expect(ended).toContainText('انتهت إضافة «الصيانة»، وبياناتها باقية للقراءة.');
    await expect(ended.locator('[data-slot="monthly-price"]')).toContainText('56.35');

    // «فرع إضافي»: one branch more, on the bill at once, as the database totals it (without «الصيانة» now).
    await open(page, '/v2/addons/extra_branch', 'فرع إضافي');
    await expect(standing).toContainText('فرع واحد مدفوع');
    const summary = page.locator('[data-slot="bill-summary"]');
    const total = summary.locator('[data-slot="bill-total"]');
    await expect(total).toContainText('477.25');
    await page.getByRole('button', { name: 'أضف فرعًا' }).click();
    const more = page.getByRole('alertdialog', { name: 'أضف فرعًا؟' });
    await expect(more).toContainText('تصير الفروع المدفوعة: 2.');
    await more.getByRole('button', { name: 'أضف فرعًا' }).click();
    await expect(more).toBeHidden();
    await expect(page.getByText('أُضيف فرع', { exact: true })).toBeVisible();
    await expect(standing).toContainText('فرعان مدفوعان');
    await expect(summary).toContainText('فرع إضافي × 2');
    await expect(total).toContainText('591.10');

    // One fewer: back to one.
    await page.getByRole('button', { name: 'أزل فرعًا' }).click();
    const fewer = page.getByRole('alertdialog', { name: 'أزل فرعًا؟' });
    await expect(fewer).toContainText('تصير الفروع المدفوعة: 1،');
    await fewer.getByRole('button', { name: 'أزل فرعًا' }).click();
    await expect(fewer).toBeHidden();
    await expect(standing).toContainText('فرع واحد مدفوع');
    await expect(total).toContainText('477.25');

    // One fewer again would leave the shop's two open branches without a paid one: the database
    // refuses and says why, and the question stays open.
    await page.getByRole('button', { name: 'أزل فرعًا' }).click();
    await expect(fewer).toContainText('تصير الفروع المدفوعة: 0،');
    await fewer.getByRole('button', { name: 'أزل فرعًا' }).click();
    await expect(page.getByText('الفروع العاملة: 2، ولا تكفيها هذه الكمية.')).toBeVisible();
    await expect(fewer).toBeVisible();
    await fewer.getByRole('button', { name: 'تراجع' }).click();
    await expect(fewer).toBeHidden();
    await expect(standing).toContainText('فرع واحد مدفوع');
    expect(errors).toEqual([]);
  });

  test('the roles: the built-in ones read only, by area; one of the shop’s own created, edited and deleted', async ({ page }) => {
    const errors = watchForErrors(page);
    await open(page, '/v2/settings/team', 'الفريق والأدوار');

    // The members come with the invites (M8): an honest empty state, nobody made up.
    const members = page.locator('[data-slot="members-soon"]');
    await expect(members.getByRole('heading', { level: 3, name: 'دعوة الأعضاء وقائمتهم قادمة' })).toBeVisible();
    await expect(members).toContainText('جرّب كل دور من شريط الديمو أعلى الشاشة');

    // The built-in roles: what each is for, read only.
    const builtIn = page.locator('li[data-role]:not([data-role="custom"])');
    await expect(builtIn.getByRole('heading', { level: 4 })).toHaveText(['مدير', 'كاشير', 'فني', 'محاسب']);
    await expect(builtIn.getByRole('button', { name: /^(عدّل|احذف)/ })).toHaveCount(0);
    await expect(page.locator('li[data-role="cashier"]')).toContainText('يبيع ويدير ورديته');

    // Their permissions by area, how each runs, and what a sensitive one exposes.
    await page.getByRole('button', { name: 'اعرض صلاحيات «كاشير»' }).click();
    const sheet = page.getByRole('dialog', { name: 'صلاحيات «كاشير»' });
    await expect(sheet.getByRole('heading', { level: 3, name: 'البيع', exact: true })).toBeVisible();
    const discount = sheet.locator('li[data-permission="pos.discount"]');
    await expect(discount).toContainText('الخصم على البيع');
    // The percentage in its own left-to-right run.
    await expect(discount).toContainText(/بلا موافقة حتى \u20665%\u2069/);
    await expect(discount).toContainText('حساسة: تُنقص سعر البيع');
    await expect(sheet.locator('li[data-permission="returns.create"]')).toContainText('بموافقة مدير');
    await expect(sheet.locator('li[data-permission="returns.create"]')).toContainText('حساسة: ترد المال للعميل');
    await expect(sheet.getByRole('button', { name: /^(عدّل|احذف)/ })).toHaveCount(0);
    await sheet.getByRole('button', { name: 'تراجع' }).click();
    await expect(sheet).toBeHidden();

    // The shop's own: the demo's «مشرف مبيعات», then a new one.
    const custom = page.locator('li[data-role="custom"]');
    await expect(custom.getByRole('heading', { level: 4 })).toHaveText(['مشرف مبيعات']);
    await page.getByRole('button', { name: 'أنشئ دورًا' }).click();
    const editor = page.getByRole('dialog', { name: 'دور جديد' });
    const name = editor.getByRole('textbox', { name: 'اسم الدور' });
    await expect(name).toBeFocused();
    // The owner's own permissions show, locked; a sensitive one says what it exposes.
    await expect(editor.getByRole('checkbox', { name: 'الاشتراك والإضافات والدفع' })).toBeDisabled();
    await expect(editor.getByRole('group', { name: 'المخزون' })).toContainText('حساسة: تكشف التكلفة والربح');

    // A name the shop has: the database says so, under the name.
    await name.fill('مشرف مبيعات');
    await editor.getByRole('checkbox', { name: 'رؤية الأصناف وأسعارها' }).check();
    await editor.getByRole('button', { name: 'أنشئ دورًا' }).click();
    await expect(name).toHaveAccessibleDescription(/يوجد دور بهذا الاسم. اختر اسمًا آخر./);
    await expect(name).toBeFocused();

    // Another name, and the discount up to a limit, above it with a manager's approval.
    await name.fill('أمين المخزن');
    const choice = editor.locator('li[data-permission="pos.discount"]');
    await choice.getByRole('checkbox', { name: 'الخصم على البيع' }).check();
    await choice.getByRole('radio', { name: 'حتى حد، وما فوقه بموافقة مدير' }).check();
    const limit = choice.getByRole('textbox', { name: 'الحد بلا موافقة، نسبة مئوية' });
    await editor.getByRole('button', { name: 'أنشئ دورًا' }).click();
    await expect(limit).toBeFocused();
    await expect(limit).toHaveAccessibleDescription(/اكتب الحد./);
    await limit.fill('7.5');
    await expect(editor.getByText('صلاحيتان مختارتان')).toBeVisible();
    await editor.getByRole('button', { name: 'أنشئ دورًا' }).click();
    await expect(editor).toBeHidden();
    await expect(page.getByText('أُنشئ الدور «أمين المخزن»')).toBeVisible();
    await expect(custom.getByRole('heading', { level: 4 })).toHaveText(['أمين المخزن', 'مشرف مبيعات']);

    // As the database keeps it: 7.5% is 750 basis points.
    const shop = await shopOf(page, 'owner');
    const listed = (await queryDemo(page, 'list_roles', { shop_id: shop })).data as {
      roles: { name: string; permissions: { key: string; mode: string; limit: number | null }[] }[];
    };
    expect(listed.roles.find((role) => role.name === 'أمين المخزن')?.permissions).toEqual([
      { key: 'catalog.view', mode: 'allow', limit: null },
      { key: 'pos.discount', mode: 'allow', limit: 750 },
    ]);

    // Edited: renamed, one permission fewer.
    await page.getByRole('button', { name: 'عدّل «أمين المخزن»' }).click();
    const edit = page.getByRole('dialog', { name: 'عدّل «أمين المخزن»' });
    await expect(edit.getByRole('textbox', { name: 'الحد بلا موافقة، نسبة مئوية' })).toHaveValue('7.5');
    await edit.getByRole('textbox', { name: 'اسم الدور' }).fill('أمين المستودع');
    await edit.getByRole('checkbox', { name: 'رؤية الأصناف وأسعارها' }).uncheck();
    await edit.getByRole('button', { name: 'احفظ الدور' }).click();
    await expect(edit).toBeHidden();
    await expect(page.getByText('حُفظ الدور «أمين المستودع»')).toBeVisible();
    await expect(custom.filter({ hasText: 'أمين المستودع' })).toContainText('صلاحية واحدة');

    // Deleted, after the question.
    await page.getByRole('button', { name: 'احذف «أمين المستودع»' }).click();
    const question = page.getByRole('alertdialog', { name: 'احذف الدور «أمين المستودع»؟' });
    await expect(question).toContainText('يُحذف الدور وصلاحياته، ولا يرجع.');
    await question.getByRole('button', { name: 'احذف الدور' }).click();
    await expect(question).toBeHidden();
    await expect(page.getByText('حُذف الدور «أمين المستودع»')).toBeVisible();
    await expect(custom.getByRole('heading', { level: 4 })).toHaveText(['مشرف مبيعات']);
    expect(errors).toEqual([]);
  });
});

test('the manager has no «الإضافات» and no roles to manage, and the database gives them no bill and no price', async ({ page, context }) => {
  const errors = watchForErrors(page);
  await actAs(context, 'manager');
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, '/v2/', 'اليوم');
  await expect(sections(page).getByRole('link', { name: 'الإعدادات', exact: true })).toBeVisible();
  await expect(sections(page).getByRole('link', { name: 'الإضافات', exact: true })).toHaveCount(0);
  for (const [path, name] of [
    ['/v2/addons', 'الإضافات'],
    ['/v2/addons/repairs', 'الصيانة'],
    ['/v2/addons/bill', 'فاتورتك الشهرية'],
    ['/v2/settings/team', 'الفريق والأدوار'],
  ] as const) {
    await open(page, path, `لا تستطيع فتح «${name}»`);
    await expectNoPrices(page);
  }

  const shop = await shopOf(page, 'manager');
  await expect(queryDemo(page, 'get_monthly_bill', { shop_id: shop }, 'manager')).rejects.toThrow(/permission_denied/);
  const listed = (await queryDemo(page, 'list_addons', { shop_id: shop }, 'manager')).data as {
    addons: { price_monthly: number | null; price_monthly_with_vat: number | null }[];
  };
  expect(listed.addons.length).toBeGreaterThan(0);
  for (const addon of listed.addons) expect([addon.price_monthly, addon.price_monthly_with_vat]).toEqual([null, null]);
  await expect(
    runDemoTool(page, 'create_role', { shop_id: shop, name: 'دور المدير', permissions: [] }, 'manager'),
  ).rejects.toThrow(/permission_denied/);
  expect(errors).toEqual([]);
});

test('the cashier sees no price anywhere, and «غير مفعّلة في محلك» on what the shop never had', async ({ page, context }) => {
  const errors = watchForErrors(page);
  await actAs(context, 'cashier');
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, '/v2/sales/invoices', 'الفواتير');
  await expect(sections(page).getByRole('link', { name: 'الإضافات', exact: true })).toHaveCount(0);
  await expect(sections(page).getByRole('link', { name: /إضافة غير مفعّلة/ })).toHaveCount(0);
  await expectNoPrices(page);
  await open(page, '/v2/addons/online_store', 'لا تستطيع فتح «المتجر الإلكتروني»');
  await expectNoPrices(page);

  // An add-on that ended: its data stays, under a notice with no price.
  await runDemoTool(page, 'demo_toggle_addon', { addon_key: 'online_store', state: 'canceled' });
  await open(page, '/v2/sales/store-orders', 'طلبات المتجر');
  const ended = page.locator('[data-slot="addon-ended"]');
  await expect(ended).toContainText('انتهت إضافة «المتجر الإلكتروني»، وبياناتها باقية للقراءة.');
  await expect(ended).toContainText(ASK_OWNER);
  await expectNoPrices(page);
  const shop = await shopOf(page, 'cashier');
  const listed = (await queryDemo(page, 'list_addons', { shop_id: shop }, 'cashier')).data as {
    addons: { price_monthly: number | null; price_monthly_with_vat: number | null }[];
  };
  for (const addon of listed.addons) expect([addon.price_monthly, addon.price_monthly_with_vat]).toEqual([null, null]);

  // A shop that never had «فرع إضافي»: a new one, from the demo's empty start (its trial leaves the
  // branches out, contracts 2.2). Its transfers are not on, and nothing says what they cost.
  await runDemoTool(page, 'demo_reset', { scenario: 'empty' });
  await runDemoTool(page, 'create_shop', { trade_name: 'محل التجربة', vat_registered: false, branch: { name: 'الفرع الأول' } });
  await open(page, '/v2/inventory/transfers', 'التحويلات');
  await expect(page.getByRole('heading', { name: NOT_IN_SHOP })).toBeVisible();
  await expect(page.getByText(ASK_OWNER)).toBeVisible();
  await expectNoPrices(page);
  expect(errors).toEqual([]);
});

test('read-only mode: the add-ons and the bill stay in sight, removing still runs, adding and the roles wait', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, '/v2/addons', 'الإضافات');
  await runDemoTool(page, 'demo_toggle_addon', { addon_key: 'online_store', state: 'canceled' });
  await runDemoTool(page, 'demo_toggle_addon', { addon_key: 'base', state: 'lapsed' });
  await expect(page.getByText(READ_ONLY)).toBeVisible();
  await expect(page.locator('li[data-addon]')).toHaveCount(6);
  await expect(page.locator('[data-slot="bill-summary"] [data-slot="bill-total"]')).toBeVisible();

  // Adding waits for the payment (add_addon, D17).
  await open(page, '/v2/addons/online_store', 'المتجر الإلكتروني');
  await expect(page.getByText(READ_ONLY)).toBeVisible();
  await expectHeld(page.getByRole('button', { name: 'أضف المتجر الإلكتروني' }), HELD);
  await page.getByRole('button', { name: 'أضف المتجر الإلكتروني' }).click({ force: true });
  await expect(page.getByRole('alertdialog')).toHaveCount(0);

  // Removing still runs (cancel_addon).
  await open(page, '/v2/addons/accounting', 'المحاسبة');
  await page.getByRole('button', { name: 'أزل المحاسبة' }).click();
  await page.getByRole('alertdialog', { name: 'أزل «المحاسبة»؟' }).getByRole('button', { name: 'أزل المحاسبة' }).click();
  await expect(page.getByText('أُزيلت إضافة «المحاسبة»')).toBeVisible();
  await expect(page.locator('[data-slot="addon-standing"]')).toContainText('أُزيلت');

  // The roles: in sight, their permissions too; creating, editing and deleting wait, and the database refuses them.
  await open(page, '/v2/settings/team', 'الفريق والأدوار');
  await expectHeld(page.getByRole('button', { name: 'أنشئ دورًا' }), HELD);
  await expectHeld(page.getByRole('button', { name: 'عدّل «مشرف مبيعات»' }), HELD);
  await expectHeld(page.getByRole('button', { name: 'احذف «مشرف مبيعات»' }), HELD);
  await page.getByRole('button', { name: 'اعرض صلاحيات «مدير»' }).click();
  await expect(page.getByRole('dialog', { name: 'صلاحيات «مدير»' })).toBeVisible();
  await page.keyboard.press('Escape');
  const shop = await shopOf(page, 'owner');
  await expect(runDemoTool(page, 'create_role', { shop_id: shop, name: 'دور', permissions: [] })).rejects.toThrow(
    /subscription_read_only/,
  );
  expect(errors).toEqual([]);
});

for (const size of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
] as const) {
  test(`every control is a 44px target, and axe finds nothing serious, light and dark, at ${size.width}px`, async ({ page }) => {
    // Some twenty axe runs on one opening of the demo.
    test.setTimeout(120_000);
    await page.setViewportSize(size);
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await open(page, '/v2/addons', 'الإضافات');
    await expect(page.locator('[data-slot="bill-total"]')).toBeVisible();
    await page.evaluate(async () => {
      await document.fonts.ready;
    });

    const screens = [
      { path: '/v2/addons', title: 'الإضافات', ready: page.locator('[data-slot="bill-total"]').first() },
      { path: '/v2/addons/repairs', title: 'الصيانة', ready: page.getByRole('button', { name: 'أزل الصيانة' }) },
      { path: '/v2/addons/extra_branch', title: 'فرع إضافي', ready: page.getByRole('button', { name: 'أضف فرعًا' }) },
      { path: '/v2/addons/bill', title: 'فاتورتك الشهرية', ready: page.getByRole('region', { name: 'عن الاشتراك' }) },
      { path: '/v2/settings/team', title: 'الفريق والأدوار', ready: page.locator('li[data-role="manager"]') },
    ];
    for (const scheme of ['light', 'dark'] as const) {
      await test.step(scheme, async () => {
        await page.emulateMedia({ colorScheme: scheme });
        for (const screen of screens) {
          await open(page, screen.path, screen.title);
          await expect(screen.ready).toBeVisible();
          if (scheme === 'light') expect(await smallTargets(page), screen.path).toEqual([]);
          expect(await blockingViolations(page), screen.path).toEqual([]);
        }

        // The questions and the sheets.
        await open(page, '/v2/addons/repairs', 'الصيانة');
        await page.getByRole('button', { name: 'أزل الصيانة' }).click();
        await expect(page.getByRole('alertdialog')).toBeVisible();
        expect(await blockingViolations(page), 'remove question').toEqual([]);
        await page.keyboard.press('Escape');

        await open(page, '/v2/settings/team', 'الفريق والأدوار');
        await page.getByRole('button', { name: 'اعرض صلاحيات «كاشير»' }).click();
        const sheet = page.getByRole('dialog', { name: 'صلاحيات «كاشير»' });
        await expect(sheet).toBeVisible();
        expect(await blockingViolations(page), 'role sheet').toEqual([]);
        await sheet.getByRole('button', { name: 'انسخ إلى دور جديد' }).click();
        const editor = page.getByRole('dialog', { name: 'دور جديد من «كاشير»' });
        await expect(editor).toBeVisible();
        // A limit field in sight, and the problems of an empty name.
        await editor.getByRole('button', { name: 'أنشئ دورًا' }).click();
        await expect(editor.getByText('اكتب اسم الدور.')).toBeVisible();
        if (scheme === 'light') expect(await smallTargets(page), 'editor').toEqual([]);
        expect(await blockingViolations(page), 'role editor').toEqual([]);
        await page.keyboard.press('Escape');
        await expect(editor).toBeHidden();
      });
    }
  });
}
