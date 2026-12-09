import { expect, test, type Page } from '@playwright/test';
import { openGallery } from './support';

/**
 * Client mode on 2,000 rows (plan 2.4: sort and filter under 100ms). Each
 * step is timed in the page from the click, or Enter, to the next painted
 * frame (as INP counts it), three times; the median must stay under 100ms in
 * Chromium. Scrolling is timed frame by frame. The numbers are printed, and
 * again with the CPU slowed 4× (Chromium), as on a mid-range phone.
 */
const BUDGET_MS = 100;

/**
 * A step and its way back: a sort turns on each click; a filter's value, from
 * its menu, goes on, then off (or back to «كل الأيام»).
 */
type Step =
  | { kind: 'sort'; header: string }
  | { kind: 'menu'; filter: string; on: string; off: string }
  | { kind: 'search'; text: string };

const steps: { name: string; step: Step }[] = [
  { name: 'sort by amount', step: { kind: 'sort', header: 'الإجمالي' } },
  { name: 'sort by name (Arabic collation)', step: { kind: 'sort', header: 'العميل' } },
  { name: 'status filter', step: { kind: 'menu', filter: 'الحالة', on: 'مسترجعة جزئيًا', off: 'مسترجعة جزئيًا' } },
  { name: 'period filter (this month)', step: { kind: 'menu', filter: 'التاريخ', on: 'هذا الشهر', off: 'كل الأيام' } },
  { name: 'search (Enter)', step: { kind: 'search', text: 'عبدالله' } },
];

/** One step, from the input to the painted frame that shows its result. */
function timeStep(page: Page, step: Step): Promise<number> {
  return page.evaluate(async (step) => {
    const count = () => document.querySelector('[data-slot="data-table-count"]')?.textContent ?? '';
    let act: () => void;
    let changed: () => boolean;
    if (step.kind === 'sort') {
      const header = [...document.querySelectorAll('[role="columnheader"]')].find((cell) => cell.textContent?.includes(step.header));
      const button = header?.querySelector('button');
      if (!header || !button) throw new Error(`no header ${step.header}`);
      const before = header.getAttribute('aria-sort');
      act = () => button.click();
      changed = () => header.getAttribute('aria-sort') !== before;
    } else if (step.kind === 'menu') {
      // The open menu's item, as a click on it (its menu is opened before the clock starts).
      const item = (text: string) =>
        [...document.querySelectorAll<HTMLElement>('[role="menu"] [role="menuitemcheckbox"], [role="menu"] [role="menuitemradio"]')].find(
          (node) => node.textContent?.trim() === text,
        );
      const on = item(step.on);
      const target = on?.getAttribute('aria-checked') === 'true' ? item(step.off) : on;
      if (!target) throw new Error(`no menu item ${step.on}`);
      const before = count();
      act = () => target.click();
      changed = () => count() !== before;
    } else {
      const input = document.querySelector<HTMLInputElement>('[data-slot="filter-bar"] input[type="search"]');
      // React watches the value through the prototype's setter: set it there, as typing would.
      // eslint-disable-next-line @typescript-eslint/unbound-method -- called on the input, below
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      if (!input || !setValue) throw new Error('no search field');
      // Type first (React keeps it), then time Enter, which runs the search at once.
      setValue.call(input, input.value === step.text ? '' : step.text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
      const before = count();
      act = () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      changed = () => count() !== before;
    }

    const start = performance.now();
    await new Promise<void>((resolve) => {
      const observer = new MutationObserver(() => {
        if (!changed()) return;
        observer.disconnect();
        resolve();
      });
      observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
      act();
    });
    // The frame that shows it is painted when the task after its rAF runs.
    await new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
    return performance.now() - start;
  }, step);
}

/** A fast fling through the list: 200px a frame, up to 300 frames. */
function scrollFrames(page: Page) {
  return page.evaluate(async () => {
    window.scrollTo(0, 0);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const frames: number[] = [];
    let last = performance.now();
    const end = document.documentElement.scrollHeight - window.innerHeight;
    await new Promise<void>((resolve) => {
      const frame = (now: number) => {
        frames.push(now - last);
        last = now;
        if (frames.length >= 300 || window.scrollY >= end) {
          resolve();
          return;
        }
        window.scrollBy(0, 200);
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
    frames.shift();
    frames.sort((a, b) => a - b);
    const at = (q: number) => Math.round(frames[Math.min(frames.length - 1, Math.floor(q * frames.length))] ?? 0);
    return { frames: frames.length, p50: at(0.5), p95: at(0.95), max: Math.round(frames.at(-1) ?? 0), over50ms: frames.filter((ms) => ms > 50).length };
  });
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? Number.NaN;

/** One step, timed; a filter's menu is opened before it and closed after, untimed. */
async function run(page: Page, step: Step): Promise<number> {
  if (step.kind !== 'menu') return timeStep(page, step);
  await page.locator('[data-slot="filter-menu-trigger"]').filter({ hasText: step.filter }).click();
  await expect(page.getByRole('menu')).toBeVisible();
  const ms = await timeStep(page, step);
  // Boxes to tick leave their menu open; a choice has closed its own.
  if (await page.getByRole('menu').isVisible()) await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  return ms;
}

async function measure(page: Page) {
  const results: Record<string, { median: number; runs: number[] }> = {};
  for (const { name, step } of steps) {
    // Three runs: on, off, on (or down, up, down).
    const runs: number[] = [];
    for (let time = 0; time < 3; time += 1) runs.push(Math.round(await run(page, step)));
    // Leave the view as it was for the next step: an odd number of toggles left it on.
    await run(page, step);
    results[name] = { median: median(runs), runs };
  }
  return results;
}

test.describe('client mode on 2,000 rows', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test(`sorts and filters in under ${BUDGET_MS}ms, and scrolls at full frame rate`, async ({ page, browserName }, testInfo) => {
    test.setTimeout(90_000);
    await openGallery(page, '/lists');
    await expect(page.getByRole('grid', { name: 'فواتير المبيعات' })).toHaveAttribute('aria-rowcount', '2001');

    const steps = await measure(page);
    const scroll = await scrollFrames(page);
    const report: Record<string, unknown> = { browser: browserName, steps, scroll };

    if (browserName === 'chromium') {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      await page.evaluate(() => window.scrollTo(0, 0));
      report.cpuSlowed4x = { steps: await measure(page), scroll: await scrollFrames(page) };
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    }

    const text = JSON.stringify(report, null, 2);
    console.log(text);
    await testInfo.attach('perf.json', { body: text, contentType: 'application/json' });

    // Asserted in Chromium only: headless WebKit draws at 30 frames a second even when idle.
    if (browserName === 'chromium') {
      for (const [name, result] of Object.entries(steps)) {
        expect(result.median, `${name}: ${result.runs.join(', ')}ms`).toBeLessThan(BUDGET_MS);
      }
      expect(scroll.p95, JSON.stringify(scroll)).toBeLessThan(50);
    }
  });
});
