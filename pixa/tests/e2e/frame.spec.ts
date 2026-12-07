import { expect, test, type Locator, type Page } from '@playwright/test';
import { blockingViolations, watchForErrors } from './support';

/*
 * The frame (plan 2.5, docs/design/ia.md) at the four widths it is drawn
 * for, on the fixtures' session (src/app/dev/frame-fixtures.ts): `as=` picks
 * the role, `branches=` the shop's branches, `shop=` its state. The tab keeps
 * the fixture, so the addresses after the first need no query.
 */

const SIZES = [
  { width: 390, height: 844, nav: 'tabs' },
  { width: 834, height: 1112, nav: 'tabs' },
  { width: 1180, height: 820, nav: 'sidebar' },
  { width: 1440, height: 900, nav: 'sidebar' },
] as const;

/** A section of an add-on the shop does not have, as read to the owner beside its «+». */
const notAdded = (section: string) => `${section}، إضافة غير مفعّلة`;

interface RoleCase {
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
}

const ROLES: Record<string, RoleCase> = {
  owner: {
    start: { path: '/v2/today', title: 'اليوم' },
    sidebar: ['اليوم', 'البيع', 'المبيعات', 'الصيانة', 'المخزون', 'العملاء', 'التقارير', notAdded('المتجر الإلكتروني'), 'الإضافات', 'الإعدادات'],
    tabs: ['اليوم', 'البيع', 'مسح', 'الصيانة', 'المزيد'],
    current: 'اليوم',
  },
  manager: {
    start: { path: '/v2/today', title: 'اليوم' },
    sidebar: ['اليوم', 'البيع', 'المبيعات', 'الصيانة', 'المخزون', 'العملاء', 'التقارير', 'الإعدادات'],
    tabs: ['اليوم', 'البيع', 'مسح', 'الصيانة', 'المزيد'],
    current: 'اليوم',
  },
  cashier: {
    start: { path: '/v2/sell', title: 'البيع' },
    exit: { path: '/v2/sales/invoices', title: 'الفواتير' },
    sidebar: ['اليوم', 'البيع', 'المبيعات', 'الصيانة', 'المخزون', 'العملاء', 'الإعدادات'],
    tabs: ['البيع', 'المبيعات', 'مسح', 'العملاء', 'المزيد'],
    current: 'المبيعات',
  },
  technician: {
    start: { path: '/v2/repairs/board', title: 'لوحة الفني' },
    sidebar: ['اليوم', 'الصيانة', 'المخزون', 'العملاء', 'الإعدادات'],
    tabs: ['الصيانة', 'مسح', 'المخزون', 'المزيد'],
    current: 'الصيانة',
  },
  accountant: {
    start: { path: '/v2/reports/sales', title: 'المبيعات والربح' },
    sidebar: ['اليوم', 'المبيعات', 'المخزون', 'العملاء', 'التقارير', 'الإعدادات'],
    tabs: ['التقارير', 'المبيعات', 'المزيد'],
    current: 'التقارير',
  },
  // The fixtures' custom role («أمين المخزن»): its menu is built from its permissions.
  custom: {
    start: { path: '/v2/today', title: 'اليوم' },
    sidebar: ['اليوم', 'المخزون', 'الإعدادات'],
    tabs: ['اليوم', 'المخزون', 'مسح', 'المزيد'],
    current: 'اليوم',
  },
};

/** The IMEI of the fixtures' iPhone 15 Pro, which search finds. */
const IMEI = '352093124182253';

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

for (const size of SIZES) {
  test.describe(`at ${size.width}px`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    for (const [role, expected] of Object.entries(ROLES)) {
      test(`the ${role} starts on «${expected.start.title}», with their sections only`, async ({ page }) => {
        const errors = watchForErrors(page);
        await page.goto(`/v2/?as=${role}`);
        await expect(title(page, expected.start.title)).toBeVisible();
        await expectPath(page, expected.start.path);
        await expect(page).toHaveTitle(`${expected.start.title} · PIXA`);

        if (expected.exit) {
          // Selling fills the screen: no menu, one way out.
          await expect(sections(page)).toHaveCount(0);
          await page.getByRole('link', { name: 'اخرج من البيع' }).click();
          await expect(title(page, expected.exit.title)).toBeVisible();
          await expectPath(page, expected.exit.path);
        }

        const names = size.nav === 'sidebar' ? expected.sidebar : expected.tabs;
        await expectControls(sections(page), names);
        await expect(sections(page).getByRole('link', { name: expected.current, exact: true })).toHaveAttribute('aria-current', 'page');

        if (size.nav === 'tabs') {
          // «المزيد» holds the rest of the sidebar, in its order; nothing the role does not have.
          const more = await openMore(page);
          await expectControls(
            more.getByRole('navigation', { name: 'المزيد' }),
            expected.sidebar.filter((name) => !expected.tabs.includes(name)),
          );
        }
        expect(errors).toEqual([]);
      });
    }

    test('⌘K finds «المخزون» from «مخزون», and Enter goes there', async ({ page }) => {
      const errors = watchForErrors(page);
      await page.goto('/v2/?as=owner');
      await expect(title(page, 'اليوم')).toBeVisible();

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
      expect(errors).toEqual([]);
    });

    test('the branch chosen stays after a reload; a paused branch cannot be chosen', async ({ page }) => {
      const errors = watchForErrors(page);
      await page.goto('/v2/?as=owner&branches=3');
      await expect(title(page, 'اليوم')).toBeVisible();

      await page.getByRole('button', { name: 'الفرع: فرع العليا' }).click();
      const menu = page.getByRole('menu');
      await expect(menu.getByRole('menuitemradio', { name: 'فرع العليا' })).toBeChecked();
      // Over the shop's branches: its data reads, but no one works in it.
      await expect(menu.getByRole('menuitemradio', { name: 'فرع الملز' })).toBeDisabled();
      await menu.getByRole('menuitemradio', { name: 'فرع النسيم' }).click();
      await expect(menu).toBeHidden();
      await expect(page.getByText('صرت في «فرع النسيم»')).toBeVisible();
      await expect(page.getByRole('button', { name: 'الفرع: فرع النسيم' })).toBeVisible();

      await page.reload();
      await expect(title(page, 'اليوم')).toBeVisible();
      await expect(page.getByRole('button', { name: 'الفرع: فرع النسيم' })).toBeVisible();
      expect(errors).toEqual([]);
    });

    test('selling fills the screen, and its one way out leads back', async ({ page }) => {
      const errors = watchForErrors(page);
      await page.goto('/v2/?as=owner');
      await expect(title(page, 'اليوم')).toBeVisible();

      await sections(page).getByRole('link', { name: 'البيع', exact: true }).click();
      await expect(title(page, 'البيع')).toBeVisible();
      await expectPath(page, '/v2/sell');
      await expect(sections(page)).toHaveCount(0);
      await expect(page.getByRole('banner')).toHaveCount(0);

      await page.getByRole('link', { name: 'اخرج من البيع' }).click();
      await expectPath(page, '/v2/today');
      await expect(title(page, 'اليوم')).toBeFocused();
      expect(errors).toEqual([]);
    });

    test('the owner’s «+» on a section the shop has not added leads to its add-on', async ({ page }) => {
      const errors = watchForErrors(page);
      await page.goto('/v2/?as=owner');
      await expect(title(page, 'اليوم')).toBeVisible();

      const menu = size.nav === 'sidebar' ? sections(page) : await openMore(page);
      await menu.getByRole('link', { name: notAdded('المتجر الإلكتروني') }).click();
      await expect(title(page, 'المتجر الإلكتروني')).toBeVisible();
      await expectPath(page, '/v2/addons/online_store');
      expect(errors).toEqual([]);
    });

    test('moving to another screen puts focus on its title and says its name; the skip link leads past the menu', async ({ page }) => {
      const errors = watchForErrors(page);
      await page.goto('/v2/?as=owner');
      await expect(title(page, 'اليوم')).toBeVisible();

      const skip = page.getByRole('link', { name: 'انتقل إلى المحتوى' });
      await skip.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('main')).toBeFocused();

      if (size.nav === 'sidebar') {
        await sections(page).getByRole('link', { name: 'المخزون', exact: true }).click();
      } else {
        const more = await openMore(page);
        await more.getByRole('link', { name: 'المخزون', exact: true }).click();
        await expect(more).toBeHidden();
      }
      await expectPath(page, '/v2/inventory/products');
      await expect(title(page, 'الأصناف')).toBeFocused();
      await expect(page.getByRole('status').filter({ hasText: 'الأصناف' })).toHaveCount(1);
      await expect(page).toHaveTitle('الأصناف · PIXA');
      expect(errors).toEqual([]);
    });

    test('a scanner’s burst, anywhere on a screen, opens search on what it read', async ({ page }) => {
      const errors = watchForErrors(page);
      await page.goto('/v2/?as=owner');
      await expect(title(page, 'اليوم')).toBeVisible();

      await scanWithReader(page, IMEI);
      const search = page.getByRole('dialog', { name: 'ابحث في PIXA' });
      await expect(search).toBeVisible();
      await expect(search.getByRole('combobox')).toHaveValue(IMEI);
      await expect(search.getByRole('option', { name: /iPhone 15 Pro/ })).toBeVisible();
      expect(errors).toEqual([]);
    });

    test('every control of the frame is a 44px target', async ({ page }) => {
      await page.goto('/v2/?as=owner&branches=2');
      await expect(title(page, 'اليوم')).toBeVisible();
      expect(await smallTargets(page), 'start').toEqual([]);

      // A section's tabs.
      await page.goto('/v2/inventory/products');
      await expect(title(page, 'الأصناف')).toBeVisible();
      expect(await smallTargets(page), 'inventory').toEqual([]);

      await page.goto('/v2/sell');
      await expect(title(page, 'البيع')).toBeVisible();
      expect(await smallTargets(page), 'selling').toEqual([]);
    });

    for (const scheme of ['light', 'dark'] as const) {
      test(`axe finds nothing serious in the frame, ${scheme}`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
        await page.goto('/v2/?as=owner&branches=2&shop=read_only');
        await expect(title(page, 'اليوم')).toBeVisible();
        await page.evaluate(async () => {
          await document.fonts.ready;
        });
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

        await page.goto('/v2/sell');
        await expect(title(page, 'البيع')).toBeVisible();
        expect(await blockingViolations(page), 'selling').toEqual([]);
      });
    }

    if (size.nav === 'tabs') {
      test('«مسح» opens the scanner sheet; with no camera here, the number typed by hand searches', async ({ page }) => {
        const errors = watchForErrors(page);
        await page.goto('/v2/?as=owner');
        await expect(title(page, 'اليوم')).toBeVisible();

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
        await expect(search.getByRole('option', { name: /iPhone 15 Pro/ })).toBeVisible();
        expect(errors).toEqual([]);
      });

      test('search opens from its button in the top bar', async ({ page }) => {
        await page.goto('/v2/?as=owner');
        await expect(title(page, 'اليوم')).toBeVisible();

        await page.getByRole('banner').getByRole('button', { name: 'ابحث' }).click();
        const search = page.getByRole('dialog', { name: 'ابحث في PIXA' });
        await expect(search.getByRole('combobox')).toBeFocused();
        await search.getByRole('combobox').fill('الجرد');
        await search.getByRole('option', { name: 'الجرد، في المخزون' }).click();
        await expectPath(page, '/v2/inventory/stocktake');
        await expect(title(page, 'الجرد')).toBeVisible();
      });
    }
  });
}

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
  { who: 'the owner with one branch', query: 'as=owner', branches: 1, scrollsAt: [1366] },
  { who: 'the owner with two branches', query: 'as=owner&branches=2', branches: 2, scrollsAt: [1024, 1366] },
  { who: 'the manager with two branches', query: 'as=manager&branches=2', branches: 2, scrollsAt: [1366] },
] as const;

/** A line that is not drawn. */
const NO_LINE = 'rgba(0, 0, 0, 0)';

for (const size of SIDEBAR_SIZES) {
  test.describe(`the sidebar at ${size.width}×${size.height}`, () => {
    test.use({ viewport: size });

    for (const { who, query, branches, scrollsAt } of SIDEBAR_CASES) {
      const scrolls = (scrollsAt as readonly number[]).includes(size.width);
      test(`${who}: the head and the account in sight, the sections ${scrolls ? 'scrolling between them' : 'all shown'}`, async ({ page }) => {
        const errors = watchForErrors(page);
        await page.goto(`/v2/?${query}`);
        await expect(title(page, 'اليوم')).toBeVisible();
        const sidebar = page.getByRole('banner');
        const head = sidebar.locator('[data-slot="sidebar-head"]');
        const foot = sidebar.locator('[data-slot="sidebar-account"]');
        const list = sections(page);
        const last = list.getByRole('link', { name: 'الإعدادات', exact: true });

        // Nothing scrolled yet: the head and the account are whole on screen.
        await expect(head.getByRole('link', { name: 'PIXA' })).toBeInViewport({ ratio: 1 });
        if (branches > 1) await expect(head.getByRole('button', { name: /^الفرع: / })).toBeInViewport({ ratio: 1 });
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
        expect(errors).toEqual([]);
      });
    }

    if (size.height < 700) {
      test('a section reached by search is brought into sight in the list', async ({ page }) => {
        await page.goto('/v2/?as=owner&branches=2');
        await expect(title(page, 'اليوم')).toBeVisible();
        const settings = sections(page).getByRole('link', { name: 'الإعدادات', exact: true });
        await expect(settings).not.toBeInViewport({ ratio: 1 });

        await page.keyboard.press('ControlOrMeta+KeyK');
        const search = page.getByRole('dialog', { name: 'ابحث في PIXA' });
        await search.getByRole('combobox').fill('الإعدادات');
        await expect(search.getByRole('option').first()).toHaveAccessibleName('الإعدادات');
        await page.keyboard.press('Enter');
        await expect(title(page, 'المحل')).toBeVisible();
        await expect(settings).toHaveAttribute('aria-current', 'page');
        await expect(settings).toBeInViewport({ ratio: 1 });
      });
    }
  });
}

test('a screen the role does not include, opened by its address, says so and leads back', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('/v2/?as=cashier');
  await expect(title(page, 'البيع')).toBeVisible();

  await page.goto('/v2/reports/vat');
  await expect(title(page, 'لا تستطيع فتح «الضريبة»')).toBeVisible();
  await page.getByRole('link', { name: 'ارجع إلى «البيع»' }).click();
  await expectPath(page, '/v2/sell');
  expect(errors).toEqual([]);
});

test('a shop in read-only mode says so at the top of its screens, with the owner’s way to pay', async ({ page }) => {
  await page.goto('/v2/?as=owner&shop=read_only');
  await expect(title(page, 'اليوم')).toBeVisible();
  await expect(page.getByText('المحل في وضع القراءة لأن الاشتراك متوقف')).toBeVisible();
  await expect(page.getByRole('link', { name: 'ادفع الاشتراك' })).toBeVisible();

  await page.goto('/v2/inventory/products');
  await expect(title(page, 'الأصناف')).toBeVisible();
  await expect(page.getByText('المحل في وضع القراءة لأن الاشتراك متوقف')).toBeVisible();
});

test('signed in, in no shop yet: it says so, with no menu', async ({ page }) => {
  await page.goto('/v2/?shop=none');
  await expect(title(page, 'لم تنضم إلى محل بعد')).toBeVisible();
  await expect(sections(page)).toHaveCount(0);
});
