import { expect as expectNow, test, type Page } from '@playwright/test';
import type { Json } from '../../src/backend/rpc-error';
import { demoScope, OPENING, runDemoTool } from './support';

/**
 * The till's search on 2,000 things to sell (M2: under 100ms). The demo's
 * shop gets 2,000 accessories more (an import of products, as «المخزون»
 * does), then each search is timed in the page from the text arriving in the
 * field to the next painted frame that shows its results, three times; the
 * median must stay under 100ms in Chromium. The numbers are printed, and
 * again with the CPU slowed 4× (Chromium), as on a mid-range tablet.
 *
 * The search runs in the browser, on the list the till loads once
 * (`api.list_sellables`, src/features/sell/sellables.ts): no request per key.
 */
const BUDGET_MS = 100;
/** The demo's database answers in seconds on a busy machine: the import, the till's list. */
const expect = expectNow.configure({ timeout: 15_000 });
const ADDED = 2_000;

const KINDS = ['كفر', 'لاصقة شاشة', 'شاحن', 'كيبل', 'سماعة', 'حامل جوال', 'بطارية متنقلة', 'ساعة ذكية'];
const MODELS = ['iPhone 15', 'iPhone 15 Pro', 'iPhone 14', 'iPhone 13', 'Galaxy S24', 'Galaxy A55', 'Galaxy A35', 'Redmi Note 13', 'Pixel 8', 'Honor X9'];
const COLORS = ['أسود', 'أبيض', 'أزرق', 'أحمر', 'شفاف'];

function ean13(body: string): string {
  const sum = [...body].reduce((total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 1 : 3), 0);
  return `${body}${(10 - (sum % 10)) % 10}`;
}

/** 2,000 accessories, one variant each, named as a shop names them. */
function products(): Json[] {
  return Array.from({ length: ADDED }, (_, i) => ({
    kind: 'accessory',
    name: `${KINDS[i % KINDS.length]} ${MODELS[Math.floor(i / KINDS.length) % MODELS.length]} ${COLORS[i % COLORS.length]} ${i + 1}`,
    sku: `PERF-${String(i + 1).padStart(4, '0')}`,
    barcode: ean13(`629${String(i + 1).padStart(9, '0')}`),
    price: 1_000 + ((i * 137) % 50_000),
  }));
}

/** What is typed, and what it finds. */
const searches = [
  { name: 'one word (Arabic)', text: 'كفر' },
  { name: 'two words, Arabic and Latin', text: 'سماعة Galaxy' },
  { name: 'a model and a number', text: 'iPhone 13 7' },
  { name: 'an SKU in full', text: 'PERF-1234' },
  { name: 'without the hamza', text: 'ابيض' },
] as const;

/** One search: the field's text set as typing sets it, timed to the painted frame that shows its results. */
function timeSearch(page: Page, text: string): Promise<number> {
  return page.evaluate(async (text) => {
    const input = document.querySelector<HTMLInputElement>('input[data-sell-search]');
    const results = input?.closest('section')?.querySelector<HTMLElement>('[aria-live="off"]');
    // React watches the value through the prototype's setter: set it there, as typing would.
    // eslint-disable-next-line @typescript-eslint/unbound-method -- called on the input, below
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    if (!input || !results || !setValue) throw new Error('no search field');
    const start = performance.now();
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`no results for ${text}`)), 5_000);
      const observer = new MutationObserver(() => {
        observer.disconnect();
        clearTimeout(timer);
        resolve();
      });
      observer.observe(results, { subtree: true, childList: true, characterData: true });
      setValue.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    // The frame that shows it is painted when the task after its rAF runs.
    await new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
    return performance.now() - start;
  }, text);
}

/** Back to everything, untimed, and settled: the line under the tiles counts all of them again. */
async function clear(page: Page, all: string) {
  await page.evaluate(() => {
    const input = document.querySelector<HTMLInputElement>('input[data-sell-search]');
    // eslint-disable-next-line @typescript-eslint/unbound-method -- called on the input, below
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    if (!input || !setValue) throw new Error('no search field');
    setValue.call(input, '');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(page.getByText(/^تظهر أول/)).toContainText(all);
  await page.waitForTimeout(100);
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? Number.NaN;

async function measure(page: Page, all: string) {
  const results: Record<string, { median: number; runs: number[] }> = {};
  for (const { name, text } of searches) {
    const runs: number[] = [];
    for (let run = 0; run < 3; run += 1) {
      runs.push(Math.round(await timeSearch(page, text)));
      await clear(page, all);
    }
    results[name] = { median: median(runs), runs };
  }
  return results;
}

test.describe('the till’s search on 2,000 things to sell', () => {
  test.use({ viewport: { width: 1180, height: 820 } });

  test(`shows what it finds in under ${BUDGET_MS}ms`, async ({ page, browserName }, testInfo) => {
    test.setTimeout(240_000);
    await page.goto('/v2/');
    await expect(page.getByRole('heading', { level: 1, name: 'اليوم', exact: true })).toBeVisible(OPENING);
    const { shop_id } = await demoScope(page);
    await runDemoTool(page, 'import_batch', { shop_id, kind: 'products', mode: 'commit', rows: products() });

    await page.goto('/v2/sell');
    await expect(page.getByRole('heading', { level: 1, name: 'البيع', exact: true })).toBeVisible(OPENING);
    const shown = page.getByText(/^تظهر أول/);
    await expect(shown).toBeVisible();
    const all = (await shown.textContent())?.match(/من\s*⁨?([\d,]+)/)?.[1] ?? '';
    const total = Number(all.replaceAll(',', ''));
    expect(total).toBeGreaterThanOrEqual(ADDED);
    await page.locator('input[data-sell-search]').focus();

    const steps = await measure(page, all);
    const report: Record<string, unknown> = { browser: browserName, sellables: total, steps };
    if (browserName === 'chromium') {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      report.cpuSlowed4x = await measure(page, all);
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
    }
  });
});
