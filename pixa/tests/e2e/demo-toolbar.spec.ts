import { expect, test, type Locator, type Page } from '@playwright/test';
import { demoToolbar, OPENING, said, watchForErrors } from './support';

/*
 * The demo's toolbar (M0.2, src/app/demo/demo-bar.tsx): its place at each
 * size, the demo's clock, starting over from a scenario, and the welcome
 * again. Acting as another persona is in session.spec.ts.
 */

const READ_ONLY = 'المحل في وضع القراءة لأن الاشتراك متوقف';
const SIZES = [
  { width: 390, height: 844 },
  { width: 834, height: 1112 },
  { width: 1180, height: 820 },
  { width: 1440, height: 900 },
] as const;

test.use({ viewport: { width: 1440, height: 900 } });

function title(page: Page, name: string): Locator {
  return page.getByRole('heading', { level: 1, name, exact: true });
}

type Box = { x: number; y: number; width: number; height: number };

async function box(locator: Locator): Promise<Box> {
  const found = await locator.boundingBox();
  if (found === null) throw new Error('not laid out');
  return found;
}

/** Whether two boxes share any area. */
function overlap(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * From now on, keeps what each of `slots` says, however briefly: a state
 * gone before a test could wait for it (the demo starts over in a blink on
 * a fast machine). `kept()` reads them back, each slot's in the order it
 * said them.
 */
async function keepSaying(page: Page, slots: readonly string[]) {
  await page.evaluate((watched) => {
    const kept: string[] = [];
    Object.assign(window, { pixaSaid: kept });
    new MutationObserver(() => {
      for (const slot of watched) {
        const text = document.querySelector(`[data-slot="${slot}"]`)?.textContent;
        if (text && !kept.includes(`${slot}: ${text}`)) kept.push(`${slot}: ${text}`);
      }
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  }, slots);
}

async function kept(page: Page): Promise<string[]> {
  return await page.evaluate(() => (window as unknown as { pixaSaid: string[] }).pixaSaid);
}

test('has its place at every size: above the page, over nothing, in full-screen selling too', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('/v2/');
  await expect(title(page, 'اليوم')).toBeVisible(OPENING);
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await expect(demoToolbar(page)).toBeVisible();
    const bar = await box(demoToolbar(page));
    expect(bar.y, `${size.width}px: at the top`).toBe(0);
    // Above the screen, never over it.
    expect((await box(page.locator('#main'))).y, `${size.width}px: the screen under it`).toBeGreaterThanOrEqual(bar.y + bar.height);
    const sections = page.getByRole('navigation', { name: 'الأقسام' });
    expect(overlap(bar, await box(sections)), `${size.width}px: clear of the sections`).toBe(false);
    // Its controls fit, on a phone too.
    for (const control of await demoToolbar(page).getByRole('button').all()) {
      const it = await box(control);
      expect(it.x).toBeGreaterThanOrEqual(bar.x);
      expect(it.x + it.width).toBeLessThanOrEqual(bar.x + bar.width + 0.5);
    }
  }

  await page.goto('/v2/sell');
  await expect(title(page, 'البيع')).toBeVisible(OPENING);
  for (const size of SIZES) {
    await page.setViewportSize(size);
    const bar = await box(demoToolbar(page));
    expect(overlap(bar, await box(page.getByRole('link', { name: 'اخرج من البيع' }))), `${size.width}px: selling's way out`).toBe(false);
    expect((await box(page.locator('#main'))).y).toBeGreaterThanOrEqual(bar.y + bar.height);
  }
  expect(errors).toEqual([]);
});

test('moves the demo’s clock: a day on, past the trial into read-only mode, and back to now', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('/v2/');
  await expect(title(page, 'اليوم')).toBeVisible(OPENING);
  const trial = page.getByRole('region', { name: 'تجربتك المجانية' });
  // The ready shop is in day 4 of its 14.
  await expect(trial).toContainText(said('باقي 11 يومًا'));
  const clock = demoToolbar(page).getByRole('button', { name: /ساعة الديمو$/ });
  const day = (await clock.textContent()) ?? '';

  await clock.click();
  await expect(page.getByRole('menuitem')).toHaveText(['قدّمها يومًا', 'قدّمها أسبوعًا', 'إلى ما بعد نهاية التجربة', 'أعدها إلى الآن']);
  await page.getByRole('menuitem', { name: 'قدّمها يومًا' }).click();
  await expect(page.getByText('تقدّمت الساعة يومًا')).toBeVisible();
  await expect(trial).toContainText(said('باقي 10 أيام'));
  await expect(clock).not.toHaveText(day);

  await clock.click();
  await page.getByRole('menuitem', { name: 'إلى ما بعد نهاية التجربة' }).click();
  await expect(page.getByText('انتهت التجربة على ساعة الديمو')).toBeVisible();
  await expect(page.getByText(READ_ONLY)).toBeVisible();
  await expect(trial).toHaveCount(0);

  await clock.click();
  await page.getByRole('menuitem', { name: 'أعدها إلى الآن' }).click();
  await expect(page.getByText('عادت الساعة إلى الآن')).toBeVisible();
  await expect(page.getByText(READ_ONLY)).toHaveCount(0);
  await expect(trial).toContainText(said('باقي 11 يومًا'));
  await expect(clock).toHaveText(day);
  expect(errors).toEqual([]);
});

test('starts over from the scenario chosen, saying so on the toolbar and the screen until it is done', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('/v2/');
  await expect(title(page, 'اليوم')).toBeVisible(OPENING);
  await expect(page.getByRole('region', { name: 'تجربتك المجانية' })).toBeVisible();

  await demoToolbar(page).getByRole('button', { name: 'ابدأ الديمو من جديد' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'ابدأ الديمو من جديد؟' });
  await expect(confirm.getByRole('radio')).toHaveCount(3);
  await confirm.getByRole('radio', { name: /المحل بعد شهرين/ }).check();
  await keepSaying(page, ['demo-toolbar-waiting', 'demo-transition']);
  await confirm.getByRole('button', { name: 'ابدأ الديمو من جديد' }).click();

  await expect(page.getByText('بدأ الديمو من جديد بالمحل بعد شهرين')).toBeVisible(OPENING);
  // While it started over, the toolbar's menus waited, and the screen said so too.
  expect((await kept(page)).sort()).toEqual(['demo-toolbar-waiting: نبدأ الديمو من جديد…', 'demo-transition: نبدأ الديمو من جديد…']);
  await expect(demoToolbar(page).locator('[data-slot="demo-toolbar-waiting"]')).toHaveCount(0);
  await expect(page.locator('[data-slot="demo-transition"]')).toHaveCount(0);
  await expect(title(page, 'اليوم')).toBeVisible();
  // Two months on, subscribed: no trial left to count.
  await expect(page.getByRole('region', { name: 'المخزون المنخفض' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'تجربتك المجانية' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('opens the welcome again: either way starts the demo over, «تراجع» keeps it as it is', async ({ page }) => {
  await page.goto('/v2/');
  await expect(title(page, 'اليوم')).toBeVisible(OPENING);
  await demoToolbar(page).getByRole('button', { name: 'عن الديمو' }).click();
  const welcome = page.getByRole('dialog', { name: 'أهلًا بك في PIXA' });
  await expect(welcome).toContainText('كلاهما يبدأ الديمو من جديد، وما غيّرته فيه يُمحى.');
  await expect(welcome.getByRole('button', { name: 'تراجع' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(welcome).toBeHidden();
  await expect(title(page, 'اليوم')).toBeVisible();
});
