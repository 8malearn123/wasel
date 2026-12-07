import { expect, test, type Locator, type Page } from '@playwright/test';
import type { DemoPersona } from '../../src/backend/adapters/pglite/demo-db.generated';
import { actAs, blockingViolations, OPENING, runDemoTool, watchForErrors } from './support';

/*
 * The frame (plan 2.5, docs/design/ia.md) at the four widths it is drawn
 * for, on the demo (src/app/session-root.tsx): its five personas, its two
 * branches, and its tools for what a shop goes through (read-only, a paused
 * branch). Each test opens a new browser, where the demo opens cold, seconds
 * in CI: so a test walks through several things, and goes to the next width
 * by resizing rather than opening again. What the demo cannot reach is in the
 * unit tests, on the fixtures: a custom role, no shop, an add-on the shop
 * never had (src/app/router.test.tsx, src/app/frame/nav.test.ts).
 */

const SIZES = [
  { width: 390, height: 844, nav: 'tabs' },
  { width: 834, height: 1112, nav: 'tabs' },
  { width: 1180, height: 820, nav: 'sidebar' },
  { width: 1440, height: 900, nav: 'sidebar' },
] as const;

type Nav = (typeof SIZES)[number]['nav'];

/** The demo's shop (db/pglite/demo.sql). */
const SHOP = 'النخبة للجوالات';
const READ_ONLY = 'المحل في وضع القراءة لأن الاشتراك متوقف';

interface RoleCase {
  /** The persona's name, and their role as the account shows it. */
  who: { name: string; role: string };
  /** Where `/v2` takes the member, and that screen's title. */
  start: { path: string; title: string };
  /** Full-screen selling's way out, when the member starts there. */
  exit?: { path: string; title: string };
  /** The sidebar's links, in order. */
  sidebar: readonly string[];
  /** The tab bar, in order. */
  tabs: readonly string[];
  /** The section marked as the current one, where the member lands. */
  current: string;
  /** Whether the member works in both of the shop's branches, so the switcher shows. */
  branches: boolean;
}

// The demo's shop has every add-on (its trial), so no section carries the owner's «+».
const ROLES: Record<DemoPersona, RoleCase> = {
  owner: {
    who: { name: 'عبدالله', role: 'مالك' },
    start: { path: '/v2/today', title: 'اليوم' },
    sidebar: ['اليوم', 'البيع', 'المبيعات', 'الصيانة', 'المخزون', 'العملاء', 'التقارير', 'المتجر الإلكتروني', 'الإضافات', 'الإعدادات'],
    tabs: ['اليوم', 'البيع', 'مسح', 'الصيانة', 'المزيد'],
    current: 'اليوم',
    branches: true,
  },
  manager: {
    who: { name: 'نورة', role: 'مدير' },
    start: { path: '/v2/today', title: 'اليوم' },
    sidebar: ['اليوم', 'البيع', 'المبيعات', 'الصيانة', 'المخزون', 'العملاء', 'التقارير', 'المتجر الإلكتروني', 'الإعدادات'],
    tabs: ['اليوم', 'البيع', 'مسح', 'الصيانة', 'المزيد'],
    current: 'اليوم',
    branches: true,
  },
  cashier: {
    who: { name: 'فهد', role: 'كاشير' },
    start: { path: '/v2/sell', title: 'البيع' },
    exit: { path: '/v2/sales/invoices', title: 'الفواتير' },
    sidebar: ['اليوم', 'البيع', 'المبيعات', 'الصيانة', 'المخزون', 'العملاء', 'المتجر الإلكتروني', 'الإعدادات'],
    tabs: ['البيع', 'المبيعات', 'مسح', 'العملاء', 'المزيد'],
    current: 'المبيعات',
    branches: false,
  },
  technician: {
    who: { name: 'ماجد', role: 'فني' },
    start: { path: '/v2/repairs/board', title: 'لوحة الفني' },
    sidebar: ['اليوم', 'الصيانة', 'المخزون', 'العملاء', 'الإعدادات'],
    tabs: ['الصيانة', 'مسح', 'المخزون', 'المزيد'],
    current: 'الصيانة',
    branches: false,
  },
  accountant: {
    who: { name: 'ريم', role: 'محاسب' },
    start: { path: '/v2/reports/sales', title: 'المبيعات والربح' },
    sidebar: ['اليوم', 'المبيعات', 'المخزون', 'العملاء', 'التقارير', 'الإعدادات'],
    tabs: ['التقارير', 'المبيعات', 'المزيد'],
    current: 'التقارير',
    branches: true,
  },
};

/** An IMEI of the demo's (db/pglite/demo.sql: demo_imei('35491124', 301000)), an iPhone 15 Pro Max that search finds. */
const IMEI = '354911243010006';
const DEVICE = /iPhone 15 Pro Max/;

function title(page: Page, name: string): Locator {
  return page.getByRole('heading', { level: 1, name, exact: true });
}

function sections(page: Page): Locator {
  return page.getByRole('navigation', { name: 'الأقسام' });
}

async function expectPath(page: Page, path: string) {
  await expect.poll(() => new URL(page.url()).pathname).toBe(path);
}

/** The links and buttons inside, in this order, by the names they are read by. */
async function expectControls(scope: Locator, names: readonly string[]) {
  const controls = scope.locator('a[href], button');
  await expect(controls).toHaveCount(names.length);
  for (const [index, name] of names.entries()) await expect(controls.nth(index)).toHaveAccessibleName(name);
}

/** Opens «المزيد» on the tab bar, and returns its sheet. */
async function openMore(page: Page): Promise<Locator> {
  await sections(page).getByRole('button', { name: 'المزيد' }).click();
  const sheet = page.getByRole('dialog', { name: 'المزيد' });
  await expect(sheet).toBeVisible();
  return sheet;
}

/** Goes to a section from the menu: the sidebar, a tab, or «المزيد». */
async function goTo(page: Page, nav: Nav, name: string) {
  await expect(sections(page)).toBeVisible();
  const link = sections(page).getByRole('link', { name, exact: true });
  if (nav === 'sidebar' || (await link.count()) > 0) {
    await link.click();
    return;
  }
  const more = await openMore(page);
  await more.getByRole('link', { name, exact: true }).click();
  await expect(more).toBeHidden();
}

/** Keys sent as a barcode scanner sends them: fast, then Enter, to whatever has focus. */
async function scanWithReader(page: Page, value: string) {
  await page.evaluate(async (digits) => {
    const target = document.activeElement ?? document.body;
    const press = (key: string, code: string) =>
      target.dispatchEvent(new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true, composed: true }));
    for (const digit of digits) {
      press(digit, `Digit${digit}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    press('Enter', 'Enter');
  }, value);
}

/**
 * Every control on screen smaller than 44px either way. Hidden ones (the
 * skip link until it has focus) are not targets.
 */
function smallTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const controls = document.querySelectorAll<HTMLElement>(
      'a[href], button, input:not([type="hidden"]):not(.sr-only):not([aria-hidden="true"]), [role="option"], [role="menuitem"], [role="menuitemradio"]',
    );
    return [...controls]
      .filter((control) => control.getClientRects().length > 0 && !control.classList.contains('sr-only'))
      .map((control) => ({ control, box: control.getBoundingClientRect() }))
      .filter(({ box }) => box.height < 44 || box.width < 44)
      .map(
        ({ control, box }) =>
          `${control.tagName.toLowerCase()} «${control.getAttribute('aria-label') ?? control.textContent?.trim() ?? ''}» ${Math.round(box.width)}×${Math.round(box.height)}`,
      );
  });
}

for (const [persona, expected] of Object.entries(ROLES) as [DemoPersona, RoleCase][]) {
  test(`the ${persona} starts on «${expected.start.title}», with their sections only, at every width`, async ({ page, context }) => {
    const errors = watchForErrors(page);
    await actAs(context, persona);
    // Widest first: where selling's way out is checked, and the account is on screen.
    const widestFirst = [SIZES[3], SIZES[2], SIZES[1], SIZES[0]] as const;
    await page.setViewportSize(widestFirst[0]);
    await page.goto('/v2/');
    await expect(title(page, expected.start.title)).toBeVisible(OPENING);
    await expectPath(page, expected.start.path);
    await expect(page).toHaveTitle(`${expected.start.title} · PIXA`);

    if (expected.exit) {
      // Selling fills the screen: no menu, one way out.
      await expect(sections(page)).toHaveCount(0);
      await page.getByRole('link', { name: 'اخرج من البيع' }).click();
      await expect(title(page, expected.exit.title)).toBeVisible();
      await expectPath(page, expected.exit.path);
    }
    // Who, as what, in which shop.
    const account = page.locator('[data-slot="sidebar-account"]');
    await expect(account).toContainText(expected.who.name);
    await expect(account).toContainText(`${expected.who.role} · ${SHOP}`);

    for (const size of widestFirst) {
      await test.step(`${size.width}px`, async () => {
        await page.setViewportSize(size);
        await expectControls(sections(page), size.nav === 'sidebar' ? expected.sidebar : expected.tabs);
        await expect(sections(page).getByRole('link', { name: expected.current, exact: true })).toHaveAttribute('aria-current', 'page');
        // The switcher, in the sidebar's head or the top bar, for a member of more than one branch.
        await expect(page.getByRole('button', { name: /^الفرع: / })).toHaveCount(expected.branches ? 1 : 0);

        if (size.nav === 'tabs') {
          // «المزيد» holds the rest of the sidebar, in its order; nothing the role does not have.
          const more = await openMore(page);
          await expectControls(
            more.getByRole('navigation', { name: 'المزيد' }),
            expected.sidebar.filter((name) => !expected.tabs.includes(name)),
          );
          await page.keyboard.press('Escape');
          await expect(more).toBeHidden();
        }
      });
    }
    expect(errors).toEqual([]);
  });
}

for (const size of SIZES) {
  test.describe(`at ${size.width}px`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    test('the owner gets around: ⌘K, the skip link, focus on each title, selling and its way out, the scanner', async ({ page }) => {
      const errors = watchForErrors(page);
      await page.goto('/v2/');
      await expect(title(page, 'اليوم')).toBeVisible(OPENING);

      await test.step('⌘K finds «المخزون» from «مخزون», and Enter goes there', async () => {
        await page.keyboard.press('ControlOrMeta+KeyK');
        const search = page.getByRole('dialog', { name: 'ابحث في PIXA' });
        await expect(search).toBeVisible();
        const field = search.getByRole('combobox', { name: 'ابحث عن شاشة أو جهاز أو فاتورة أو عميل' });
        await expect(field).toBeFocused();
        await field.fill('مخزون');
        const first = search.getByRole('option').first();
        await expect(first).toHaveAccessibleName('المخزون');
        await expect(first).toHaveAttribute('aria-selected', 'true');

        await page.keyboard.press('Enter');
        await expect(search).toBeHidden();
        // A section opens on its first tab, and focus goes to its title.
        await expectPath(page, '/v2/inventory/products');
        await expect(title(page, 'الأصناف')).toBeFocused();
      });

      await test.step('the skip link leads past the menu; another screen puts focus on its title and says its name', async () => {
        const skip = page.getByRole('link', { name: 'انتقل إلى المحتوى' });
        await skip.focus();
        await page.keyboard.press('Enter');
        await expect(page.getByRole('main')).toBeFocused();

        await goTo(page, size.nav, 'اليوم');
        await expectPath(page, '/v2/today');
        await expect(title(page, 'اليوم')).toBeFocused();
        await expect(page.getByRole('status').filter({ hasText: 'اليوم' })).toHaveCount(1);
        await expect(page).toHaveTitle('اليوم · PIXA');
      });

      await test.step('selling fills the screen, and its one way out leads back', async () => {
        await sections(page).getByRole('link', { name: 'البيع', exact: true }).click();
        await expect(title(page, 'البيع')).toBeVisible();
        await expectPath(page, '/v2/sell');
        await expect(sections(page)).toHaveCount(0);
        await expect(page.getByRole('banner')).toHaveCount(0);

        await page.getByRole('link', { name: 'اخرج من البيع' }).click();
        await expectPath(page, '/v2/today');
        await expect(title(page, 'اليوم')).toBeFocused();
      });

      await test.step('a scanner’s burst, anywhere on a screen, opens search on the device it read', async () => {
        await scanWithReader(page, IMEI);
        const search = page.getByRole('dialog', { name: 'ابحث في PIXA' });
        await expect(search).toBeVisible();
        await expect(search.getByRole('combobox')).toHaveValue(IMEI);
        await expect(search.getByRole('option', { name: DEVICE })).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(search).toBeHidden();
      });

      if (size.nav === 'tabs') {
        await test.step('«مسح» opens the scanner sheet; with no camera here, the number typed by hand searches', async () => {
          await sections(page).getByRole('button', { name: 'مسح' }).click();
          const sheet = page.getByRole('dialog', { name: 'مسح' });
          await expect(sheet).toBeVisible();
          // No camera in a headless browser: denied or missing, it says so, and the field stays.
          await expect(sheet.getByRole('alert')).toContainText(/لا توجد كاميرا متاحة|لم يُسمح باستخدام الكاميرا/);
          const field = sheet.getByRole('textbox', { name: 'اكتب الرقم' });
          await field.fill(IMEI);
          await field.press('Enter');

          await expect(sheet).toBeHidden();
          const search = page.getByRole('dialog', { name: 'ابحث في PIXA' });
          await expect(search).toBeVisible();
          await expect(search.getByRole('option', { name: DEVICE })).toBeVisible();
          await page.keyboard.press('Escape');
          await expect(search).toBeHidden();
        });

        await test.step('search opens from its button in the top bar', async () => {
          await page.getByRole('banner').getByRole('button', { name: 'ابحث' }).click();
          const search = page.getByRole('dialog', { name: 'ابحث في PIXA' });
          await expect(search.getByRole('combobox')).toBeFocused();
          await search.getByRole('combobox').fill('الجرد');
          await search.getByRole('option', { name: 'الجرد، في المخزون' }).click();
          await expectPath(page, '/v2/inventory/stocktake');
          await expect(title(page, 'الجرد')).toBeVisible();
        });
      }
      expect(errors).toEqual([]);
    });

    test('every control is a 44px target, and axe finds nothing serious, light and dark, read-only too', async ({ page }) => {
      // Some twenty axe runs on one opening of the demo: WebKit on a busy machine takes most of the usual 30 s.
      test.setTimeout(90_000);
      await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
      await page.goto('/v2/');
      await expect(title(page, 'اليوم')).toBeVisible(OPENING);
      await page.evaluate(async () => {
        await document.fonts.ready;
      });

      // The start, with the branch switcher; a section's tabs; selling.
      expect(await smallTargets(page), 'start').toEqual([]);
      await goTo(page, size.nav, 'المخزون');
      await expect(title(page, 'الأصناف')).toBeVisible();
      expect(await smallTargets(page), 'inventory').toEqual([]);
      await sections(page).getByRole('link', { name: 'البيع', exact: true }).click();
      await expect(title(page, 'البيع')).toBeVisible();
      expect(await smallTargets(page), 'selling').toEqual([]);
      await page.getByRole('link', { name: 'اخرج من البيع' }).click();
      await expect(title(page, 'الأصناف')).toBeVisible();
      await goTo(page, size.nav, 'اليوم');
      await expect(title(page, 'اليوم')).toBeVisible();

      // The plan lapses: the notice at the top of every screen, with the owner's way to pay.
      await runDemoTool(page, 'demo_toggle_addon', { addon_key: 'base', state: 'lapsed' });
      await expect(page.getByText(READ_ONLY)).toBeVisible();
      expect(await smallTargets(page), 'read-only').toEqual([]);

      for (const scheme of ['light', 'dark'] as const) {
        await test.step(scheme, async () => {
          await page.emulateMedia({ colorScheme: scheme });
          expect(await blockingViolations(page), 'start').toEqual([]);

          await page.keyboard.press('ControlOrMeta+KeyK');
          const search = page.getByRole('dialog', { name: 'ابحث في PIXA' });
          await search.getByRole('combobox').fill('مخزون');
          await expect(search.getByRole('option').first()).toBeVisible();
          expect(await blockingViolations(page), 'search').toEqual([]);
          await page.keyboard.press('Escape');
          await expect(search).toBeHidden();

          if (size.nav === 'tabs') {
            const more = await openMore(page);
            expect(await blockingViolations(page), 'more').toEqual([]);
            await page.keyboard.press('Escape');
            await expect(more).toBeHidden();
          }

          await sections(page).getByRole('link', { name: 'البيع', exact: true }).click();
          await expect(title(page, 'البيع')).toBeVisible();
          expect(await blockingViolations(page), 'selling').toEqual([]);
          await page.getByRole('link', { name: 'اخرج من البيع' }).click();
          await expect(title(page, 'اليوم')).toBeVisible();
        });
      }
    });
  });
}

test.describe('the branch', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('the one chosen stays after a reload, in the top bar too; a paused one shows, not to be chosen', async ({ page }) => {
    const errors = watchForErrors(page);
    await page.goto('/v2/');
    await expect(title(page, 'اليوم')).toBeVisible(OPENING);

    await page.getByRole('button', { name: 'الفرع: فرع العليا' }).click();
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitemradio', { name: 'فرع العليا' })).toBeChecked();
    await menu.getByRole('menuitemradio', { name: 'فرع الملز' }).click();
    await expect(menu).toBeHidden();
    await expect(page.getByText('صرت في «فرع الملز»')).toBeVisible();
    await expect(page.getByRole('button', { name: 'الفرع: فرع الملز' })).toBeVisible();

    await page.reload();
    await expect(title(page, 'اليوم')).toBeVisible(OPENING);
    await expect(page.getByRole('button', { name: 'الفرع: فرع الملز' })).toBeVisible();
    // Under 1024px the switcher is in the top bar, on the same branch.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole('banner').getByRole('button', { name: 'الفرع: فرع الملز' })).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 900 });

    // The extra branch's add-on ends: «فرع الملز» is over the shop's branches, so paused. The frame moves
    // to a branch it can work in, and the paused one stays in the list, not to be chosen.
    await runDemoTool(page, 'demo_toggle_addon', { addon_key: 'extra_branch', state: 'canceled' });
    await expect(page.getByRole('button', { name: 'الفرع: فرع العليا' })).toBeVisible();
    await page.getByRole('button', { name: 'الفرع: فرع العليا' }).click();
    await expect(menu.getByRole('menuitemradio', { name: 'فرع العليا' })).toBeChecked();
    await expect(menu.getByRole('menuitemradio', { name: /فرع الملز/ })).toBeDisabled();
    await page.keyboard.press('Escape');
    expect(errors).toEqual([]);
  });
});

/*
 * The sidebar from 1024px (ia.md): its head (the mark, the branch, search)
 * and the account always in sight; the sections between them scroll where
 * the screen is too short for them, with a line at each edge they pass under.
 */
const SIDEBAR_SIZES = [
  { width: 1024, height: 768 },
  { width: 1180, height: 820 },
  // A shop's laptop, once the browser's bars are counted.
  { width: 1366, height: 657 },
  { width: 1440, height: 900 },
] as const;

const SIDEBAR_CASES = [
  { who: 'the owner, in two branches', persona: 'owner', scrollsAt: [1024, 1366] },
  { who: 'the manager, in two branches', persona: 'manager', scrollsAt: [1366] },
  { who: 'the technician, in one', persona: 'technician', scrollsAt: [] },
] as const;

/** A line that is not drawn. */
const NO_LINE = 'rgba(0, 0, 0, 0)';

for (const { who, persona, scrollsAt } of SIDEBAR_CASES) {
  test(`the sidebar, ${who}: the head and the account in sight at every height, the sections scrolling between them where short`, async ({ page, context }) => {
    const errors = watchForErrors(page);
    await actAs(context, persona);
    await page.setViewportSize(SIDEBAR_SIZES[0]);
    await page.goto('/v2/');
    await expect(page.locator('main h1')).toBeVisible(OPENING);
    const sidebar = page.getByRole('banner');
    const head = sidebar.locator('[data-slot="sidebar-head"]');
    const foot = sidebar.locator('[data-slot="sidebar-account"]');
    const list = sections(page);
    const last = list.getByRole('link', { name: 'الإعدادات', exact: true });

    for (const size of SIDEBAR_SIZES) {
      const scrolls = (scrollsAt as readonly number[]).includes(size.width);
      await test.step(`${size.width}×${size.height}: ${scrolls ? 'scrolling' : 'all shown'}`, async () => {
        await page.setViewportSize(size);
        await list.evaluate((nav) => nav.scrollTo({ top: 0 }));

        // Nothing scrolled yet: the head and the account are whole on screen.
        await expect(head.getByRole('link', { name: 'PIXA' })).toBeInViewport({ ratio: 1 });
        if (ROLES[persona].branches) await expect(head.getByRole('button', { name: /^الفرع: / })).toBeInViewport({ ratio: 1 });
        await expect(head.getByRole('button', { name: /ابحث/ })).toBeInViewport({ ratio: 1 });
        await expect(foot.getByRole('button')).toBeInViewport({ ratio: 1 });
        await expect(head).toHaveCSS('border-bottom-color', NO_LINE);

        if (scrolls) {
          // The last sections wait below a line over the account...
          await expect(last).not.toBeInViewport({ ratio: 1 });
          await expect(foot).not.toHaveCSS('border-top-color', NO_LINE);
          // ...and scrolling the list brings them up under a line below the head, the account staying put.
          await list.evaluate((nav) => nav.scrollTo({ top: nav.scrollHeight }));
          await expect(last).toBeInViewport({ ratio: 1 });
          await expect(head).not.toHaveCSS('border-bottom-color', NO_LINE);
          await expect(foot).toHaveCSS('border-top-color', NO_LINE);
          await expect(foot.getByRole('button')).toBeInViewport({ ratio: 1 });
        } else {
          await expect(last).toBeInViewport({ ratio: 1 });
          await expect(foot).toHaveCSS('border-top-color', NO_LINE);
        }
        expect(await smallTargets(page)).toEqual([]);

        if (persona === 'owner' && size.height < 700) {
          // A section reached by search is brought into sight in the list.
          await list.evaluate((nav) => nav.scrollTo({ top: 0 }));
          await expect(last).not.toBeInViewport({ ratio: 1 });
          await page.keyboard.press('ControlOrMeta+KeyK');
          const search = page.getByRole('dialog', { name: 'ابحث في PIXA' });
          await search.getByRole('combobox').fill('الإعدادات');
          await expect(search.getByRole('option').first()).toHaveAccessibleName('الإعدادات');
          await page.keyboard.press('Enter');
          await expect(search).toBeHidden();
          await expect(title(page, 'المحل')).toBeVisible();
          await expect(last).toHaveAttribute('aria-current', 'page');
          await expect(last).toBeInViewport({ ratio: 1 });
        }
      });
    }
    expect(errors).toEqual([]);
  });
}

test('a screen the role does not include, opened by its address, says so and leads back', async ({ page, context }) => {
  const errors = watchForErrors(page);
  await actAs(context, 'cashier');
  await page.goto('/v2/');
  await expect(title(page, 'البيع')).toBeVisible(OPENING);

  await page.goto('/v2/reports/vat');
  await expect(title(page, 'لا تستطيع فتح «الضريبة»')).toBeVisible(OPENING);
  await page.getByRole('link', { name: 'ارجع إلى «البيع»' }).click();
  await expectPath(page, '/v2/sell');
  expect(errors).toEqual([]);
});

test('a shop in read-only mode says so at the top of its screens, with the owner’s way to pay', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('/v2/');
  await expect(title(page, 'اليوم')).toBeVisible(OPENING);
  await expect(page.getByText(READ_ONLY)).toHaveCount(0);

  // The demo's tool, as its toolbar will (M0.2): the plan's grace ended yesterday.
  await runDemoTool(page, 'demo_toggle_addon', { addon_key: 'base', state: 'lapsed' });
  await expect(page.getByText(READ_ONLY)).toBeVisible();
  await expect(page.getByRole('link', { name: 'ادفع الاشتراك' })).toHaveAttribute('href', '/v2/settings/subscription');

  await sections(page).getByRole('link', { name: 'المخزون', exact: true }).click();
  await expect(title(page, 'الأصناف')).toBeVisible();
  await expect(page.getByText(READ_ONLY)).toBeVisible();

  // Paid again: the notice goes, everywhere.
  await runDemoTool(page, 'demo_toggle_addon', { addon_key: 'base', state: 'active' });
  await expect(page.getByText(READ_ONLY)).toHaveCount(0);
  expect(errors).toEqual([]);
});
