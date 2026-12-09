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

    // Tab from the last filter's button lands on the grid's one stop; the next Tab leaves it.
    await page.getByRole('button', { name: 'طريقة الدفع: الكل' }).focus();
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
    const filters = page.locator('[data-slot="filter-bar"]').getByRole('group', { name: 'الفلاتر', exact: true });
    const search = page.getByRole('searchbox', { name: 'ابحث في الفواتير' });
    const count = page.locator('[data-slot="data-table-count"]');

    await search.fill('عبدالله');
    // The search runs once typing stops.
    await expect(page).toHaveURL(/[?&]q=/);
    // A filter of several values: its menu stays open for more, and Escape gives focus back to its button.
    await filters.getByRole('button', { name: 'الحالة: الكل' }).click();
    const partly = page.getByRole('menuitemcheckbox', { name: 'مسترجعة جزئيًا' });
    await partly.click();
    await expect(page).toHaveURL(/[?&]status=partially_returned/);
    await expect(partly).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(filters.getByRole('button', { name: 'الحالة: مسترجعة جزئيًا' })).toBeFocused();
    await page.getByRole('columnheader', { name: 'العميل' }).getByRole('button').click();
    await expect(page).toHaveURL(/[?&]sort=customer/);
    await expect(count).toHaveText(/^\d+ من 2,000$/);
    const narrowed = await count.textContent();
    expect(await page.evaluate(() => history.length)).toBe(historyLength);

    await page.reload();
    await expect(search).toHaveValue('عبدالله');
    // The filter's button says what it is set to, and looks set.
    await expect(filters.getByRole('button', { name: 'الحالة: مسترجعة جزئيًا' })).toHaveAttribute('data-set', '');
    await expect(page.getByRole('columnheader', { name: 'العميل' })).toHaveAttribute('aria-sort', 'ascending');
    await expect(count).toHaveText(narrowed ?? '');

    // «امسح الفلاتر» clears the filters, and keeps the search and the sort.
    await filters.getByRole('button', { name: 'امسح الفلاتر' }).click();
    await expect(filters.getByRole('button', { name: 'الحالة: الكل' })).not.toHaveAttribute('data-set');
    await expect(filters.getByRole('button', { name: 'امسح الفلاتر' })).toHaveCount(0);
    await expect(filters.getByRole('button', { name: 'التاريخ: كل الأيام' })).toBeFocused();
    await expect(page).not.toHaveURL(/status=/);
    await expect(search).toHaveValue('عبدالله');
    await search.fill('');
    await expect(page).toHaveURL(/\/lists\?sort=customer$/);
    await expect(count).toHaveText('2,000 نتيجة');
  });

  test('a period is one choice from its menu, and a custom one’s two days come under the row', async ({ page }) => {
    await openGallery(page, '/lists');
    const filters = page.locator('[data-slot="filter-bar"]').getByRole('group', { name: 'الفلاتر', exact: true });
    // Picking closes the menu.
    await filters.getByRole('button', { name: 'التاريخ: كل الأيام' }).click();
    await page.getByRole('menuitemradio', { name: 'هذا الأسبوع' }).click();
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(page).toHaveURL(/[?&]day=this_week/);
    await expect(filters.getByRole('button', { name: 'التاريخ: هذا الأسبوع' })).toHaveAttribute('data-set', '');

    await filters.getByRole('button', { name: 'التاريخ: هذا الأسبوع' }).click();
    await page.getByRole('menuitemradio', { name: 'مخصص' }).click();
    const range = page.getByRole('group', { name: 'التاريخ', exact: true });
    await range.getByLabel('من', { exact: true }).fill('2026-12-01');
    await expect(page).toHaveURL(/[?&]day=2026-12-01\.\./);
    await expect(filters.getByRole('button', { name: /التاريخ: من / })).toHaveAttribute('data-set', '');
  });

  test('«select all» ticks every row the filters leave, and the bar acts on them', async ({ page }) => {
    await openGallery(page, '/lists');
    await page.getByRole('button', { name: 'الحالة: الكل' }).click();
    await page.getByRole('menuitemcheckbox', { name: 'مسترجعة', exact: true }).click();
    await page.keyboard.press('Escape');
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
