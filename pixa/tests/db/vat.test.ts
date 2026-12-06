// Invariant 8: VAT by both roundings, from the shared vectors (contracts 1.7).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { setupTestDb } from './harness.ts';
import { VAT_VECTORS } from './paths.ts';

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
