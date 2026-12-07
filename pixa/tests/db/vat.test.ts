// Invariant 8: VAT by both roundings, from the shared vectors (contracts 1.7).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Json } from '../../src/backend/rpc-error.ts';
import { command } from './fixtures.ts';
import { setupTestDb } from './harness.ts';
import { VAT_VECTORS } from './paths.ts';
import { amountDue, sell, till, vatShop } from './sales-fixtures.ts';

interface Vectors {
  round_half_up: { a: number; b: number; expected: number }[];
  cases: { id: string; lines: unknown[]; options: Record<string, unknown>; expected: Record<string, unknown> }[];
  errors: { id: string; lines: unknown[]; options: Record<string, unknown>; key: string }[];
}

const vectors = JSON.parse(readFileSync(VAT_VECTORS, 'utf8')) as Vectors;
const db = setupTestDb();

async function priceLines(lines: unknown[], options: Record<string, unknown>) {
  const [row] = await db().sql<{ r: Record<string, unknown> }>(
    'select private.price_lines($1::text::jsonb, $2::text::jsonb) as r',
    [JSON.stringify(lines), JSON.stringify(options)],
  );
  return row?.r;
}

describe('round_half_up', () => {
  it.each(vectors.round_half_up)('round_half_up($a / $b) = $expected', async ({ a, b, expected }) => {
    const [row] = await db().sql<{ r: number }>('select private.round_half_up($1, $2)::int as r', [a, b]);
    expect(row?.r).toBe(expected);
  });

  it('refuses negative and fractional inputs', async () => {
    await expect(db().sql('select private.round_half_up(-1, 2)')).rejects.toThrow(/round_half_up/);
    await expect(db().sql('select private.round_half_up(1.5, 2)')).rejects.toThrow(/round_half_up/);
  });
});

describe('price_lines', () => {
  it.each(vectors.cases)('$id', async ({ lines, options, expected }) => {
    expect(await priceLines(lines, options)).toMatchObject(expected);
  });

  it.each(vectors.cases)('$id: every line is net + vat, and BR-CO-17 holds per category', async ({ lines, options }) => {
    const r = (await priceLines(lines, options)) as {
      lines: { net: number; vat: number; total: number; amount: number; tax_category: string }[];
      categories: { tax_category: string; vat_rate_bp: number; taxable: number; vat: number }[];
      totals: Record<string, number>;
    };
    for (const line of r.lines) expect(line.total).toBe(line.net + line.vat);
    for (const c of r.categories) {
      expect(c.vat).toBe(Math.floor((2 * c.taxable * c.vat_rate_bp + 10000) / 20000));
    }
    const t = r.totals;
    expect((t.payable_rounding ?? 0) + (t.vat_adjustment ?? 0)).toBe(0);
    expect(t.amount_due).toBe(r.lines.reduce((n, l) => n + l.total, 0) - (t.prepaid_amount ?? 0));
  });

  it.each(vectors.errors)('$id: $key', async ({ lines, options, key }) => {
    await expect(priceLines(lines, options)).rejects.toMatchObject({ message: key });
  });
});

// The same vectors through the till (M2): a VAT-registered shop sells each
// cart, and the issued document stores the vectors' numbers. Deposits
// (prepaid_amount) arrive with the repairs and the store.
describe('complete_sale issues the vectors', () => {
  interface VectorLine {
    unit_price: number;
    qty: number;
    line_discount?: number;
    tax_category?: string;
  }

  it.each(vectors.cases.filter((c) => !c.options.prepaid_amount))('$id', async ({ lines, options, expected }) => {
    const shop = await vatShop(db());
    if (options.prices_include_vat === false) {
      await command(db(), shop.owner, 'update_settings', shop.shopId, {
        section: 'sales',
        version: 1,
        values: { prices_include_vat: false },
      });
    }
    const cart: Json[] = [];
    for (const [i, line] of (lines as VectorLine[]).entries()) {
      const product = await command<{ variant_ids: string[] }>(db(), shop.owner, 'create_product', shop.shopId, {
        kind: 'service',
        name: `خدمة ${i + 1}`,
        tracking: 'none',
        variants: [{ identity: 'none', price: line.unit_price, ...(line.tax_category ? { tax_category: line.tax_category } : {}) }],
      });
      cart.push({
        variant_id: product.data.variant_ids[0] ?? '',
        qty: line.qty,
        ...(line.line_discount ? { discount: { kind: 'amount', value: line.line_discount } } : {}),
      });
    }
    const t = await till(db(), shop);
    const docDiscount: { [key: string]: Json } = options.doc_discount
      ? { doc_discount: { kind: 'amount', value: options.doc_discount as number } }
      : {};
    const due = await amountDue(db(), shop, shop.owner, t.branch, { lines: cart, ...docDiscount });
    const sale = await sell(db(), shop, t, cart, {
      payments: due > 0 ? [{ tender: 'card', amount: due, card_network: 'mada' }] : [],
      extra: docDiscount,
    });
    const [doc] = await db().sql<Record<string, unknown>>(
      `select gross::int, discount_total::int, net_total::int, vat_lines_total::int, vat_total::int, vat_adjustment::int,
              total_with_vat::int, payable_rounding::int, prepaid_amount::int, amount_due::int, categories
         from app.tax_documents where id = $1`,
      [sale.data.document.id],
    );
    const docLines = await db().sql<Record<string, unknown>>(
      `select gross::int, line_discount::int, doc_discount::int, discount::int, amount::int, net::int, vat::int, total::int
         from app.tax_document_lines where document_id = $1 order by line_no`,
      [sale.data.document.id],
    );
    const { categories, ...totals } = doc ?? {};
    expect({ lines: docLines, totals, categories }).toMatchObject(expected);
  });
});
