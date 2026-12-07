import { expect, type Page } from '@playwright/test';
import { OPENING } from './support';

/*
 * The catalog's and the devices' screens on the demo, for catalog.spec.ts
 * and catalog-shots.spec.ts.
 */

/** The demo's devices (db/pglite/demo.sql, private.demo_imei). */
export const USED_IPHONE = '353328117310027'; // iPhone 13, used, grade B, in «فرع العليا» (GR-000003)
export const SOLD_IPHONE = '353328117310001'; // its grade A twin, sold on the third day
export const MALAZ_GALAXY = '352605282120021'; // Galaxy S24, new, in «فرع الملز» (GR-000004)
export const TAKEN = '356938031060008'; // an iPhone 15 sold in «فرع الملز»: its number stays its own
export const FREE = '353328117310506'; // a valid IMEI no device has
export const WRONG_CHECK = '353328117310009'; // its check digit is wrong

export const title = (page: Page, name: string | RegExp) => page.getByRole('heading', { level: 1, name });

/** The list's rows: a grid's (not its header), or a phone's. */
export const rowsOf = (page: Page, list: string) =>
  page
    .locator('[data-slot="data-table"] [role="row"]')
    .filter({ has: page.getByRole('gridcell') })
    .or(page.getByRole('list', { name: list, exact: true }).getByRole('button'));

export async function openProducts(page: Page) {
  await page.goto('/v2/inventory/products');
  await expect(title(page, 'الأصناف')).toBeVisible(OPENING);
  await expect(page.locator('[data-slot="data-table-count"]')).toBeVisible();
}

/** A product's page, from the list searched by its name (the grid renders only the rows in view). */
export async function openProduct(page: Page, name: string) {
  await page.getByRole('searchbox', { name: 'ابحث في الأصناف' }).fill(name);
  // The search reaches the list a moment later, with the address: a row taken before it moves.
  await expect(page).toHaveURL(/[?&]q=/);
  await rowsOf(page, 'الأصناف').filter({ hasText: new RegExp(`^${name}\\b`) }).first().click();
  await expect(title(page, name)).toBeVisible();
}

/** A device's page, from the devices' list searched by its IMEI. */
export async function openDevice(page: Page, imei: string) {
  await page.goto(`/v2/inventory/devices?q=${imei}`);
  await expect(title(page, 'الأجهزة')).toBeVisible(OPENING);
  const rows = rowsOf(page, 'الأجهزة');
  await expect(rows).toHaveCount(1);
  await rows.first().click();
  await expect(page).toHaveURL(/\/v2\/inventory\/units\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('region', { name: 'سيرة الجهاز' })).toBeVisible();
}
