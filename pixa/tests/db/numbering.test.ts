// Invariant 5: gapless numbers (contracts 1.10, 1.11). A number is taken by
// updating its counter row inside the command's transaction, so a command
// that fails gives its number back.
import { describe, expect, it } from 'vitest';
import { addBranch, newShop, uuid } from './fixtures.ts';
import { setupTestDb } from './harness.ts';

const db = setupTestDb();

async function unitOf(shopId: string, code: string): Promise<string> {
  const [row] = await db().sql<{ id: string }>('select id from app.issuing_units where shop_id = $1 and code = $2', [shopId, code]);
  if (!row) throw new Error(`no unit ${code}`);
  return row.id;
}

async function nextNo(shopId: string, unitId: string) {
  const [row] = await db().sql<{ document_no: string; icv: number }>(
    'select document_no, icv::int from private.next_document_no($1, $2)',
    [shopId, unitId],
  );
  return row;
}

describe('document numbers of an issuing unit', () => {
  it('count up from 1 per unit, with the ICV alongside', async () => {
    const shop = await newShop(db());
    const b01 = await unitOf(shop.shopId, 'B01');
    const web = await unitOf(shop.shopId, 'WEB');
    expect(await nextNo(shop.shopId, b01)).toEqual({ document_no: 'B01-000001', icv: 1 });
    expect(await nextNo(shop.shopId, b01)).toEqual({ document_no: 'B01-000002', icv: 2 });
    expect(await nextNo(shop.shopId, web)).toEqual({ document_no: 'WEB-000001', icv: 1 });
    await addBranch(db(), shop, 'B02');
    const b02 = await unitOf(shop.shopId, 'B02');
    expect(await nextNo(shop.shopId, b02)).toEqual({ document_no: 'B02-000001', icv: 1 });
  });

  it('a failed transaction gives its number back', async () => {
    const shop = await newShop(db());
    const unit = await unitOf(shop.shopId, 'B01');
    await nextNo(shop.shopId, unit);
    await expect(
      db().sql(`select n.document_no, 1 / (n.icv - n.icv) from private.next_document_no($1, $2) n`, [shop.shopId, unit]),
    ).rejects.toMatchObject({ code: '22012' });
    expect(await nextNo(shop.shopId, unit)).toEqual({ document_no: 'B01-000002', icv: 2 });
  });

  it("another shop's unit: not_found", async () => {
    const one = await newShop(db());
    const two = await newShop(db());
    await expect(db().sql('select * from private.next_document_no($1, $2)', [one.shopId, await unitOf(two.shopId, 'B01')])).rejects.toMatchObject({
      message: 'not_found',
    });
  });

  it('pads to 6 digits, then grows', async () => {
    const [row] = await db().sql<{ a: string; b: string; c: string }>(
      `select private.format_doc_no('B01', 42) as a, private.format_doc_no('B01', 999999) as b, private.format_doc_no('WEB', 1000000) as c`,
    );
    expect(row).toEqual({ a: 'B01-000042', b: 'B01-999999', c: 'WEB-1000000' });
  });
});

describe('shop counters for documents that are not tax documents', () => {
  it('count per shop and kind', async () => {
    const one = await newShop(db());
    const two = await newShop(db());
    const next = async (shopId: string, kind: string) =>
      (await db().sql<{ n: string }>('select private.next_doc_counter($1, $2) as n', [shopId, kind]))[0]?.n;
    expect(await next(one.shopId, 'purchase_order')).toBe('PO-000001');
    expect(await next(one.shopId, 'purchase_order')).toBe('PO-000002');
    expect(await next(one.shopId, 'transfer')).toBe('TR-000001');
    expect(await next(one.shopId, 'repair_ticket')).toBe('RT-000001');
    expect(await next(one.shopId, 'stocktake')).toBe('ST-000001');
    expect(await next(two.shopId, 'purchase_order')).toBe('PO-000001');
    await expect(next(uuid(), 'purchase_order')).rejects.toThrow(/no counter/);
  });
});
