import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { DemoPersona } from '../../src/backend/adapters/pglite/demo-db.generated';
import { actAs, demoToolbar, OPENING, runDemoTool, said } from './support';

/**
 * Screenshots of the demo's entry, for review (M0.2): the welcome, over the
 * opening demo and over the ready one, and its way from scratch; the
 * toolbar, in full-screen selling too; «اليوم» on the ready shop, a new
 * one, two months on, past its trial and as the manager; «الإعدادات ←
 * المحل» with its errors, a logo, and in read-only mode. At the plan's
 * widths, in light and dark. The toolbar's menus and starting over's
 * confirmation are in frame-shots.spec.ts. Off unless PIXA_SHOTS_DIR says
 * where to write them:
 *
 *   PIXA_SHOTS_DIR=/tmp/shots npx playwright test tests/e2e/entry-shots.spec.ts --project=chromium
 */
const shotsDir = process.env.PIXA_SHOTS_DIR;
const widths = [
  { width: 390, height: 844 },
  { width: 834, height: 1112 },
  { width: 1180, height: 820 },
  { width: 1440, height: 900 },
] as const;
const themes = ['light', 'dark'] as const;
const READ_ONLY = 'المحل في وضع القراءة لأن الاشتراك متوقف';

const out = (name: string) => path.join(shotsDir ?? '.', `${name}.png`);

async function fontsIn(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

/** Opens the demo as a persona, at a path, and waits for its screen and the font. */
async function open(page: Page, at = '/v2/', persona: DemoPersona = 'owner') {
  await actAs(page.context(), persona);
  await page.goto(at);
  await expect(page.locator('main h1').first()).toBeVisible(OPENING);
  await fontsIn(page);
}

/** Closes the toasts a step left, so the screen shows as it stays. */
async function closeToasts(page: Page) {
  const toasts = page.getByRole('region', { name: 'الإشعارات' });
  for (const close of await toasts.getByRole('button', { name: 'أغلق' }).all()) await close.click();
  await expect(toasts.getByRole('dialog')).toHaveCount(0);
}

async function settle(page: Page) {
  // Past the 250ms enter and exit motion, and the frame after.
  await page.waitForTimeout(400);
}

/** Where the frame's sidebar takes the place of its top bar and tab bar (Tailwind's lg). */
const SIDEBAR_FROM = 1024;

/**
 * A screen as it shows, `<slug>-<width>-<theme>.png`. A long one whole
 * beside the sidebar. Narrower, the top bar and the tab bar stay put as the
 * page scrolls, and a full-page image would print them across its middle:
 * there it is its top, then its end as `<slug>-end-<width>-<theme>.png`.
 */
async function shoot(page: Page, slug: string, theme: string, whole = false) {
  const width = page.viewportSize()?.width ?? 0;
  await page.screenshot({ path: out(`${slug}-${width}-${theme}`), fullPage: whole && width >= SIDEBAR_FROM });
  if (!whole || width >= SIDEBAR_FROM) return;
  const scrolls = await page.evaluate(() => {
    const end = document.documentElement.scrollHeight - window.innerHeight;
    window.scrollTo(0, end);
    return end > 0;
  });
  if (!scrolls) return;
  await settle(page);
  await page.screenshot({ path: out(`${slug}-end-${width}-${theme}`) });
}

/** The demo's welcome (src/app/demo/demo-start.tsx). */
function welcome(page: Page) {
  return page.getByRole('dialog', { name: 'أهلًا بك في PIXA' });
}

/** A logo as a shop might have one: a 256px PNG, drawn in the page. */
async function logoPng(page: Page): Promise<Buffer> {
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const context = canvas.getContext('2d');
    if (context === null) throw new Error('no 2d canvas');
    context.fillStyle = '#4b3fd1';
    context.beginPath();
    context.roundRect(0, 0, 256, 256, 56);
    context.fill();
    context.fillStyle = '#ffffff';
    context.font = 'bold 150px "Noto Kufi Arabic", sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText('ن', 128, 140);
    return canvas.toDataURL('image/png');
  });
  return Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
}

/** The states of a visitor who has answered the welcome, by name: how to reach each. */
const states: { slug: string; full?: boolean; open: (page: Page) => Promise<void> }[] = [
  {
    // The ready shop: day 4 of its trial, set up, the day's places, low stock in «فرع العليا».
    slug: 'today-ready',
    full: true,
    open: async (page) => {
      await open(page);
      await expect(page.locator('[data-slot="low-stock-count"]')).toHaveText(/صنف|أصناف/);
    },
  },
  {
    // The manager: no trial to count (the owner's), and the shop already set up.
    slug: 'today-manager',
    full: true,
    open: async (page) => {
      await open(page, '/v2/today', 'manager');
      await expect(page.locator('[data-slot="low-stock-count"]')).toHaveText(/صنف|أصناف/);
    },
  },
  {
    // Past the trial on the demo's clock: read-only, and the setup gone with it.
    slug: 'today-read-only',
    full: true,
    open: async (page) => {
      await open(page);
      await demoToolbar(page).getByRole('button', { name: /ساعة الديمو$/ }).click();
      await page.getByRole('menuitem', { name: 'إلى ما بعد نهاية التجربة' }).click();
      await expect(page.getByText(READ_ONLY)).toBeVisible();
      await closeToasts(page);
    },
  },
  {
    // Two months on, subscribed, from the toolbar's «ابدأ الديمو من جديد».
    slug: 'today-busy',
    full: true,
    open: async (page) => {
      await open(page);
      await demoToolbar(page).getByRole('button', { name: 'ابدأ الديمو من جديد' }).click();
      const confirm = page.getByRole('alertdialog', { name: 'ابدأ الديمو من جديد؟' });
      await confirm.getByRole('radio', { name: /المحل بعد شهرين/ }).check();
      await confirm.getByRole('button', { name: 'ابدأ الديمو من جديد' }).click();
      await expect(page.getByText('بدأ الديمو من جديد بالمحل بعد شهرين')).toBeVisible(OPENING);
      await expect(page.locator('[data-slot="low-stock-count"]')).toHaveText(/صنف|أصناف/);
      await closeToasts(page);
    },
  },
  {
    // The toolbar over full-screen selling: clear of its way out.
    slug: 'sell-toolbar',
    open: async (page) => {
      await open(page, '/v2/sell');
    },
  },
  {
    // The toolbar's «عن الديمو»: the welcome again, with what either way does to the demo.
    slug: 'welcome-again',
    open: async (page) => {
      await open(page);
      await demoToolbar(page).getByRole('button', { name: 'عن الديمو' }).click();
      await expect(welcome(page)).toBeVisible();
    },
  },
  {
    slug: 'shop-settings',
    full: true,
    open: async (page) => {
      await open(page, '/v2/settings/shop');
      await expect(page.getByRole('textbox', { name: 'اسم المحل', exact: true })).toHaveValue('النخبة للجوالات');
    },
  },
  {
    // What is wrong under its field, and focus on the first.
    slug: 'shop-settings-errors',
    full: true,
    open: async (page) => {
      await open(page, '/v2/settings/shop');
      await page.getByRole('textbox', { name: 'الرقم الضريبي', exact: true }).fill('31012345670000');
      await page.getByRole('textbox', { name: 'الرمز البريدي', exact: true }).fill('');
      await page.getByRole('button', { name: 'احفظ', exact: true }).click();
      await expect(page.getByText(said('اكتب الرمز البريدي.'))).toBeVisible();
    },
  },
  {
    // A logo saved, read back from this browser's IndexedDB.
    slug: 'shop-settings-logo',
    open: async (page) => {
      await open(page, '/v2/settings/shop');
      await page.locator('[data-slot="logo-input"]').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: await logoPng(page) });
      await page.getByRole('button', { name: 'احفظ', exact: true }).click();
      await expect(page.getByText('حُفظ', { exact: true })).toBeVisible();
      await closeToasts(page);
      // Back up from «احفظ» at the form's end, to the logo: the page's top,
      // or, where the logo is further down than that shows, the logo amid it.
      await page.evaluate(() => {
        window.scrollTo(0, 0);
        const logo = document.querySelector('[data-slot="logo-field"]');
        if (logo !== null && logo.getBoundingClientRect().bottom > window.innerHeight * 0.8) logo.scrollIntoView({ block: 'center' });
      });
      await expect(page.locator('[data-slot="logo-field"]').getByRole('img')).toBeInViewport();
    },
  },
  {
    slug: 'shop-settings-read-only',
    open: async (page) => {
      await open(page, '/v2/settings/shop');
      await runDemoTool(page, 'demo_toggle_addon', { addon_key: 'base', state: 'lapsed' });
      await expect(page.getByText(READ_ONLY)).toBeVisible();
    },
  },
];

test.describe('entry screenshots', () => {
  test.skip(!shotsDir, 'Set PIXA_SHOTS_DIR to write the entry screenshots.');

  for (const theme of themes) {
    for (const state of states) {
      for (const size of widths) {
        test(`${state.slug}, ${theme}, ${size.width}px`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
          await page.setViewportSize(size);
          await state.open(page);
          await settle(page);
          await shoot(page, state.slug, theme, state.full);
        });
      }
    }
  }

  test.describe('a first visit', () => {
    test.use({ storageState: { cookies: [], origins: [] } });

    for (const theme of themes) {
      for (const size of widths) {
        test(`the welcome while the demo opens, ${theme}, ${size.width}px`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
          await page.setViewportSize(size);
          // The demo's files held back: the welcome over the boot screen.
          await page.context().route('**/v2/demo/**', () => new Promise<void>(() => {}));
          await page.goto('/v2/');
          await expect(welcome(page)).toBeVisible(OPENING);
          await fontsIn(page);
          await settle(page);
          await shoot(page, 'welcome-opening', theme);
        });

        test(`the welcome over the open demo, ${theme}, ${size.width}px`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
          await page.setViewportSize(size);
          await page.goto('/v2/');
          await expect(page.locator('main h1')).toHaveText('اليوم', OPENING);
          await expect(welcome(page)).toBeVisible();
          await fontsIn(page);
          await settle(page);
          await shoot(page, 'welcome', theme);
        });

        test(`from scratch: the name, ${theme}, ${size.width}px`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
          await page.setViewportSize(size);
          await page.goto('/v2/');
          await welcome(page).getByRole('button', { name: 'ابدأ محلك من الصفر' }).click(OPENING);
          const named = page.getByRole('dialog', { name: 'ابدأ محلك من الصفر' });
          await named.getByRole('button', { name: 'افتح محلي' }).click();
          await expect(named.getByText('اكتب اسم المحل')).toBeVisible();
          await fontsIn(page);
          await settle(page);
          await shoot(page, 'scratch-name', theme);
        });

        test(`from scratch: the new shop's «اليوم», ${theme}, ${size.width}px`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
          await page.setViewportSize(size);
          await page.goto('/v2/');
          await welcome(page).getByRole('button', { name: 'ابدأ محلك من الصفر' }).click(OPENING);
          const named = page.getByRole('dialog', { name: 'ابدأ محلك من الصفر' });
          await named.getByRole('textbox', { name: 'اسم المحل' }).fill('محل التجربة');
          await named.getByRole('button', { name: 'افتح محلي' }).click();
          await expect(page.getByText('محلك جاهز، وتجربته 14 يومًا')).toBeVisible(OPENING);
          await expect(page.locator('[data-slot="setup-step"]')).toHaveCount(3);
          await expect(page.locator('[data-slot="low-stock-count"]')).toHaveText('لا أصناف');
          await closeToasts(page);
          await fontsIn(page);
          await settle(page);
          await shoot(page, 'today-scratch', theme, true);
        });
      }
    }
  });
});
