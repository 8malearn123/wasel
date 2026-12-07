import { expect, test, type Page } from '@playwright/test';
import { holdsFocus, keysKeepFocusIn, openGallery, watchForErrors } from './support';

const LEDGER = 'فواتير المبيعات';

/** Where focus is in the grid: its row's aria-rowindex, its cell's aria-colindex, and what holds it. */
function focusedCell(page: Page) {
  return page.evaluate(() => {
    const active = document.activeElement;
    const cell = active?.closest('[role="gridcell"], [role="columnheader"]');
    const row = active?.closest('[role="row"]');
    return {
      row: Number(row?.getAttribute('aria-rowindex')),
      col: Number(cell?.getAttribute('aria-colindex')),
      role: active?.getAttribute('role') ?? active?.tagName.toLowerCase() ?? '',
    };
  });
}

/** The amounts in the grid's total column, top to bottom, in halalas. */
function totals(page: Page, column: number) {
  return page
    .getByRole('grid', { name: LEDGER })
    .locator(`[role="row"] [role="gridcell"][aria-colindex="${column}"]`)
    .evaluateAll((cells) => cells.map((cell) => Number(cell.textContent?.replace(/[^\d]/g, ''))));
}

test.describe('the ledger from md: a grid', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('is one Tab stop, and the keys move through it (← towards the end), to row 2,000 and back', async ({ page }) => {
    const errors = watchForErrors(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openGallery(page, '/lists');
    const grid = page.getByRole('grid', { name: LEDGER });
    await expect(grid).toHaveAttribute('aria-rowcount', '2001');
    const colCount = Number(await grid.getAttribute('aria-colcount'));
    const selectAll = page.getByRole('checkbox', { name: 'اختر كل النتائج' });

    // Tab from the last filter chip lands on the grid's one stop; the next Tab leaves it.
    await page.getByRole('checkbox', { name: 'مقسّمة' }).focus();
    await page.keyboard.press('Tab');
    await expect(selectAll).toBeFocused();
    await page.keyboard.press('Tab');
    await expect.poll(() => holdsFocus(grid)).toBe(false);
    await page.keyboard.press('Shift+Tab');
    await expect(selectAll).toBeFocused();

    await page.keyboard.press('ArrowDown');
    expect(await focusedCell(page)).toEqual({ row: 2, col: 1, role: 'checkbox' });
    await page.keyboard.press('ArrowLeft');
    expect(await focusedCell(page)).toEqual({ row: 2, col: 2, role: 'gridcell' });

    // Space ticks the row; Escape unticks everything.
    const firstRow = grid.locator('[role="row"][aria-rowindex="2"]');
    await page.keyboard.press('Space');
    await expect(firstRow).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('المحدد: 1')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(firstRow).toHaveAttribute('aria-selected', 'false');
    await expect(page.getByText('المحدد: 1')).toBeHidden();

    // Ctrl+End: the last cell of row 2,000, drawn and on screen.
    await page.keyboard.press('Control+End');
    await expect.poll(() => focusedCell(page)).toEqual({ row: 2001, col: colCount, role: 'gridcell' });
    await expect(page.locator(':focus')).toBeInViewport();

    // Ctrl+Home: back to the first cell, with the first rows under it.
    await page.keyboard.press('Control+Home');
    await expect(selectAll).toBeFocused();
    await expect(firstRow).toBeInViewport();
    expect(errors).toEqual([]);
  });

  test('Enter opens the row; Escape closes it and focus goes back to the cell', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openGallery(page, '/lists');
    const cell = page.getByRole('grid', { name: LEDGER }).locator('[role="row"][aria-rowindex="3"] [role="gridcell"][aria-colindex="2"]');
    const number = (await cell.textContent())?.trim();
    await cell.focus();
    await page.keyboard.press('Enter');

    const sheet = page.getByRole('dialog', { name: `فاتورة ${number}` });
    await expect(sheet).toBeVisible();
    await expect.poll(() => holdsFocus(sheet)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(cell).toBeFocused();
  });

  test('sorts from the header: amounts from the largest first, then turned', async ({ page }) => {
    await openGallery(page, '/lists');
    const grid = page.getByRole('grid', { name: LEDGER });
    const header = page.getByRole('columnheader', { name: 'الإجمالي' });
    const column = Number(await header.getAttribute('aria-colindex'));

    await header.getByRole('button').click();
    await expect(header).toHaveAttribute('aria-sort', 'descending');
    await expect(page).toHaveURL(/[?&]sort=-total$/);
    const down = await totals(page, column);
    expect(down.length).toBeGreaterThan(5);
    expect(down).toEqual([...down].sort((a, b) => b - a));

    await header.getByRole('button').click();
    await expect(header).toHaveAttribute('aria-sort', 'ascending');
    const up = await totals(page, column);
    expect(up).toEqual([...up].sort((a, b) => a - b));
    // Only the sorted column says it is sorted.
    await expect(grid.locator('[role="columnheader"][aria-sort]')).toHaveCount(1);
  });

  test('keeps the search, filters and sort in the URL, through a reload, without adding history', async ({ page }) => {
    await openGallery(page, '/lists');
    const historyLength = await page.evaluate(() => history.length);
    const bar = page.locator('[data-slot="filter-bar"]');
    const search = page.getByRole('searchbox', { name: 'ابحث في الفواتير' });
    const count = page.locator('[data-slot="data-table-count"]');

    await search.fill('عبدالله');
    // The search runs once typing stops.
    await expect(page).toHaveURL(/[?&]q=/);
    await bar.getByText('مسترجعة جزئيًا', { exact: true }).click();
    await expect(page).toHaveURL(/[?&]status=partially_returned/);
    await page.getByRole('columnheader', { name: 'العميل' }).getByRole('button').click();
    await expect(page).toHaveURL(/[?&]sort=customer/);
    await expect(count).toHaveText(/^\d+ من 2,000$/);
    const narrowed = await count.textContent();
    expect(await page.evaluate(() => history.length)).toBe(historyLength);

    await page.reload();
    await expect(search).toHaveValue('عبدالله');
    await expect(page.getByRole('checkbox', { name: 'مسترجعة جزئيًا' })).toBeChecked();
    await expect(page.getByRole('columnheader', { name: 'العميل' })).toHaveAttribute('aria-sort', 'ascending');
    await expect(count).toHaveText(narrowed ?? '');
    // The summary names what narrows the list.
    // «أزل «البحث: عبدالله»», with the chip's text isolated inside it.
    await expect(page.getByRole('button', { name: 'البحث: عبدالله' })).toBeVisible();

    // «مسح الكل» clears the search and the filters, and keeps the sort.
    await bar.getByRole('button', { name: 'مسح الكل' }).click();
    await expect(search).toHaveValue('');
    await expect(page).toHaveURL(/\/lists\?sort=customer$/);
    await expect(count).toHaveText('2,000 نتيجة');
  });

  test('«select all» ticks every row the filters leave, and the bar acts on them', async ({ page }) => {
    await openGallery(page, '/lists');
    await page.locator('[data-slot="filter-bar"]').getByText('مسترجعة', { exact: true }).click();
    const count = page.locator('[data-slot="data-table-count"]');
    await expect(count).toHaveText(/^\d+ من 2,000$/);
    const shown = Number((await count.textContent())?.split(' ')[0]);

    await page.getByRole('checkbox', { name: 'اختر كل النتائج' }).click();
    const bar = page.locator('[data-slot="data-table-bulk-bar"]');
    await expect(bar).toContainText(`المحدد: ${shown}`);
    await bar.getByRole('button', { name: 'اطبع الإيصالات' }).click();
    await expect(page.getByRole('region', { name: 'الإشعارات' })).toContainText('طُبعت الإيصالات');
    await expect(bar).toBeHidden();
  });
});

test.describe('the ledger on a phone: a list of rows', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('lists rows with no sideways scroll, and sorts from a menu', async ({ page }) => {
    await openGallery(page, '/lists');
    const list = page.getByRole('list', { name: LEDGER });
    await expect(list.getByRole('listitem').first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

    await page.getByRole('button', { name: 'الترتيب' }).click();
    await page.getByRole('menuitemradio', { name: 'الإجمالي: الأكثر أولًا' }).click();
    await expect(page).toHaveURL(/[?&]sort=-total$/);
  });

  test('opens the filters in a sheet that holds focus, closes on Escape and gives focus back', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openGallery(page, '/lists');
    const open = page.getByRole('button', { name: 'الفلاتر' });
    await open.click();

    const sheet = page.getByRole('dialog', { name: 'الفلاتر' });
    await expect(sheet).toBeVisible();
    await expect.poll(() => holdsFocus(sheet)).toBe(true);
    await keysKeepFocusIn(page, sheet, [
      ...Array<string>(12).fill('Tab'),
      ...Array<string>(3).fill('Shift+Tab'),
    ]);

    // A change applies at once, under the sheet.
    await sheet.getByText('مسترجعة جزئيًا', { exact: true }).click();
    await expect(page).toHaveURL(/[?&]status=partially_returned/);
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(open).toBeFocused();
    await expect(open).toHaveAccessibleName(/^الفلاتر\s?، فلتر واحد مفعّل$/);
  });
});
