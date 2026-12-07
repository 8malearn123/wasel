// M2's invariants (contracts 1.15) see what they claim: every check of
// private.invariants_m2() fires on data broken behind the commands' back.
// PGlite only: each probe turns triggers and foreign keys off
// (session_replication_role, a superuser's setting) in a transaction it rolls
// back. On the data as the commands leave it, none fires (after every test).
import { beforeAll, describe, expect, inject, it } from 'vitest';
import { command, uuid, type Shop } from './fixtures.ts';
import { setupTestDb } from './harness.ts';
import { item, phone, receive, receiveDevices } from './inventory-fixtures.ts';
import { sell, till, vatShop, type SaleResult, type Till } from './sales-fixtures.ts';

const db = setupTestDb();
const onPglite = inject('pixaDb').engine === 'pglite';

interface Sold {
  sale: string;
  doc: string;
  line: string;
}

/** One VAT-registered shop with a sale of each kind, and a shift in each state. */
interface World {
  shop: Shop;
  charger: string;
  /** 1 charger in cash, 2 by mada, a new device and a used one: all on `open`. */
  cash: Sold;
  card: Sold;
  device: Sold;
  used: Sold;
  open: Till;
  /** Counted, not closed. */
  counted: Till;
  /** A paid-out with its receipt, counted and closed. */
  closed: Till;
  receipt: string;
}

type Step = [sql: string, params?: unknown[]];

interface Probe {
  invariant: string;
  breaks: string;
  tamper: (w: World) => Step[];
  /** The money review's cases: before the check, nothing saw them. */
  alone?: boolean;
}

const PROBES: Probe[] = [
  // 1. A device is sold once.
  {
    invariant: 'I1 sold device and its active sale disagree',
    breaks: 'a sold device back in stock',
    tamper: (w) => [[`update app.device_units set status = 'in_stock' where id = (select unit_id from app.tax_document_lines where id = $1)`, [w.device.line]]],
  },
  {
    invariant: 'I1 device sold twice',
    breaks: 'a second active sale of the device',
    tamper: (w) => [
      ['drop index app.unit_sales_active'],
      [
        `insert into app.unit_sales (shop_id, branch_id, unit_id, sale_id, line_id, sold_at)
         select shop_id, branch_id, unit_id, $2, $3, sold_at from app.unit_sales where line_id = $1`,
        [w.device.line, w.cash.sale, w.cash.line],
      ],
    ],
  },
  {
    invariant: 'I1 sale link differs from its line',
    breaks: "the device's sale link names another sale",
    tamper: (w) => [['update app.unit_sales set sale_id = $2 where line_id = $1', [w.device.line, w.cash.sale]]],
  },
  {
    invariant: 'I1 device line without its sale link',
    breaks: "the device's sale link deleted",
    tamper: (w) => [['delete from app.unit_sales where line_id = $1', [w.device.line]]],
  },
  {
    invariant: 'I1 device line of another variant',
    breaks: "the device's line of the charger",
    tamper: (w) => [['update app.tax_document_lines set variant_id = $2 where id = $1', [w.device.line, w.charger]]],
  },

  // 2. A sale's movements belong to it, and equal its lines.
  {
    invariant: 'I2 movement without its document',
    breaks: 'a sale movement of no sale',
    tamper: (w) => [[`update app.stock_movements set doc_id = gen_random_uuid() where doc_type = 'sale' and doc_line_id = $1`, [w.cash.line]]],
  },
  {
    invariant: 'I2 sale line differs from its movements',
    breaks: "a line's movement deleted",
    tamper: (w) => [[`delete from app.stock_movements where doc_type = 'sale' and doc_line_id = $1`, [w.cash.line]]],
  },
  {
    invariant: "I2 sale movement off its invoice's lines",
    breaks: 'one more charger out on the sale, on no line, the level and the average in step',
    alone: true,
    tamper: (w) => [
      [
        `insert into app.stock_movements (shop_id, branch_id, variant_id, bucket, qty, doc_type, doc_id, reason, member_id)
         select shop_id, branch_id, $2::uuid, 'on_hand', -1, 'sale', id, 'sale', member_id from app.sales where id = $1`,
        [w.cash.sale, w.charger],
      ],
      ['update app.stock_levels set on_hand = on_hand - 1 where variant_id = $1', [w.charger]],
      ['update app.variant_costs set qty_basis = qty_basis - 1 where variant_id = $1', [w.charger]],
    ],
  },

  // 4. An issued document does not change.
  {
    invariant: 'I4 issued document changed',
    breaks: "a line's description",
    tamper: (w) => [[`update app.tax_document_lines set description = 'شاحن آخر' where id = $1`, [w.cash.line]]],
  },

  // 5. No gaps per issuing unit.
  {
    invariant: 'I5 document numbers of an issuing unit',
    breaks: 'a number skipped',
    tamper: (w) => [['update app.issuing_units set next_document_no = next_document_no + 1 where shop_id = $1', [w.shop.shopId]]],
  },
  {
    invariant: 'I5 ICVs of an issuing unit',
    breaks: 'an ICV skipped',
    tamper: (w) => [['update app.issuing_units set next_icv = next_icv + 1 where shop_id = $1', [w.shop.shopId]]],
  },

  // 6. Payments equal the amount due, on the sale's shift.
  {
    invariant: 'I6 payments differ from the amount due',
    breaks: 'a payment deleted',
    tamper: (w) => [['delete from app.payments where document_id = $1', [w.card.doc]]],
  },
  {
    invariant: 'I6 cash outside a shift',
    breaks: 'cash on no shift',
    tamper: (w) => [['update app.payments set shift_id = gen_random_uuid() where document_id = $1', [w.cash.doc]]],
  },
  {
    invariant: 'I6 in-store sale outside a shift of its drawer',
    breaks: "a sale on another drawer than its shift's",
    tamper: (w) => [['update app.sales set register_id = $2 where id = $1', [w.cash.sale, w.counted.registerId]]],
  },
  {
    invariant: "I6 payment on another shift than its sale's",
    breaks: 'a card payment on another shift',
    tamper: (w) => [['update app.payments set shift_id = $2 where document_id = $1', [w.card.doc, w.closed.shiftId]]],
  },

  // 7. Nothing lands on a shift after its count.
  {
    invariant: 'I7 activity after the shift was counted',
    breaks: 'a paid-in after the count',
    tamper: (w) => [
      [
        `insert into app.cash_movements (shop_id, branch_id, shift_id, type, direction, amount, reason, member_id)
         select shop_id, branch_id, id, 'paid_in', 'in', 500, 'فكة', opened_by from app.shifts where id = $1`,
        [w.counted.shiftId],
      ],
    ],
  },
  {
    invariant: 'I7 close movement outside the close',
    breaks: "the close's drop a minute early",
    tamper: (w) => [[`update app.cash_movements set at = at - interval '1 minute' where shift_id = $1 and at_close`, [w.closed.shiftId]]],
  },
  {
    invariant: 'I7 closed shift cash differs from its float',
    breaks: 'a closed float of 1.00 more',
    tamper: (w) => [['update app.shifts set float_kept = float_kept + 100 where id = $1', [w.closed.shiftId]]],
  },
  {
    invariant: 'I7 shift status and counts disagree',
    breaks: 'a counted shift without its count',
    tamper: (w) => [['delete from app.shift_counts where shift_id = $1', [w.counted.shiftId]]],
  },
  {
    invariant: 'I7 closed shift variance differs from its last count',
    breaks: "a closed shift's variance",
    tamper: (w) => [['update app.shifts set variance = variance + 1 where id = $1', [w.closed.shiftId]]],
  },
  {
    invariant: 'I7 drawer with two shifts not closed',
    breaks: 'the counted shift moved to the open drawer',
    tamper: (w) => [
      ['drop index app.shifts_register_active'],
      ['update app.shifts set register_id = $2 where id = $1', [w.counted.shiftId, w.open.registerId]],
    ],
  },

  // 8. The arithmetic of lines and documents.
  {
    invariant: 'I8 line arithmetic',
    breaks: '0.01 from VAT to net',
    tamper: (w) => [['update app.tax_document_lines set net = net + 1, vat = vat - 1 where id = $1', [w.cash.line]]],
  },
  {
    invariant: 'I8 document arithmetic',
    breaks: "the document's discount",
    tamper: (w) => [['update app.tax_documents set discount_total = discount_total + 1 where id = $1', [w.cash.doc]]],
  },

  // 9. One sales ledger.
  {
    invariant: 'I9 sale without one invoice',
    breaks: 'a sale with no invoice',
    tamper: (w) => [
      [
        `insert into app.sales (id, shop_id, branch_id, channel, register_id, shift_id, member_id, completed_at)
         select gen_random_uuid(), shop_id, branch_id, channel, register_id, shift_id, member_id, completed_at
           from app.sales where id = $1`,
        [w.cash.sale],
      ],
    ],
  },

  // Costs (D9).
  {
    invariant: 'invoice line without its cost',
    breaks: "a line's cost deleted",
    tamper: (w) => [['delete from app.line_costs where line_id = $1', [w.cash.line]]],
  },
  {
    invariant: 'invoice line cost differs from its stock',
    breaks: 'a charger sold at no cost',
    alone: true,
    tamper: (w) => [['update app.line_costs set unit_cost = 0, cost = 0 where line_id = $1', [w.cash.line]]],
  },
  {
    invariant: 'invoice line cost differs from its stock',
    breaks: 'a new device sold at 0.01',
    alone: true,
    tamper: (w) => [['update app.line_costs set unit_cost = 1, cost = 1 where line_id = $1', [w.device.line]]],
  },
  {
    invariant: 'invoice line cost differs from its stock',
    breaks: 'a used device sold at the average, its movement saying the same',
    alone: true,
    tamper: (w) => [
      ['update app.line_costs set unit_cost = 300000, cost = 300000 where line_id = $1', [w.used.line]],
      [
        `update app.stock_movement_costs set unit_cost = 300000
          where movement_id in (select id from app.stock_movements where doc_type = 'sale' and doc_line_id = $1)`,
        [w.used.line],
      ],
    ],
  },

  // 16. No fee on a payment.
  {
    invariant: 'I16 fee column on payments',
    breaks: 'a fee column',
    tamper: () => [['alter table app.payments add column card_fee bigint']],
  },

  // E-invoicing.
  {
    invariant: 'ZATCA attempts and VAT registration disagree',
    breaks: "an invoice's attempt deleted",
    tamper: (w) => [['delete from app.zatca_documents where document_id = $1', [w.card.doc]]],
  },
  {
    invariant: 'ZATCA first attempt differs from its document',
    breaks: "the first attempt's UUID",
    tamper: (w) => [['update app.zatca_documents set uuid = gen_random_uuid() where document_id = $1', [w.cash.doc]]],
  },
  {
    invariant: 'ZATCA simulated chain broken',
    breaks: "the second invoice's previous hash",
    tamper: (w) => [[`update app.zatca_documents set pih = 'x' where document_id = $1`, [w.card.doc]]],
  },

  // The day's numbers (1.14).
  {
    invariant: 'daily stats differ from the documents',
    breaks: "the day's sales 0.01 more",
    tamper: (w) => [['update app.daily_stats set sales_amount = sales_amount + 1 where shop_id = $1', [w.shop.shopId]]],
  },

  // 13. A cash movement's files carry its branch.
  {
    invariant: "I13 attachment off its cash movement's branch",
    breaks: "a paid-out's receipt without its branch",
    tamper: (w) => [['update app.attachments set branch_id = null where id = $1', [w.receipt]]],
  },
];

/** What private.invariant_violations() reports after `steps`, rolled back. */
async function probe(steps: Step[]): Promise<string[]> {
  await db().sql('begin');
  try {
    await db().sql('set local session_replication_role = replica');
    for (const [sql, params] of steps) {
      await db().sql(sql, params ?? []);
    }
    const rows = await db().sql<{ invariant: string }>('select invariant from private.invariant_violations()');
    return [...new Set(rows.map((r) => r.invariant))].sort();
  } finally {
    await db().sql('rollback');
  }
}

async function sold(res: { data: SaleResult }): Promise<Sold> {
  const [line] = await db().sql<{ id: string }>('select id from app.tax_document_lines where document_id = $1 order by line_no', [
    res.data.document.id,
  ]);
  return { sale: res.data.sale_id, doc: res.data.document.id, line: line?.id ?? '' };
}

describe.runIf(onPglite)('invariants_m2 see what they claim', () => {
  let w: World;

  beforeAll(async () => {
    const shop = await vatShop(db());
    const own = { branch_id: shop.branchId };
    const charger = (await item(db(), shop, { price: 10000 })).variantIds[0] ?? '';
    await receive(db(), shop, [{ variant_id: charger, qty: 10, unit_cost: 4000 }]);
    const iphone = (await phone(db(), shop)).variantIds[0] ?? '';
    const fresh = await receiveDevices(db(), shop, iphone, 1);
    const second = await receiveDevices(db(), shop, iphone, 1, { condition: 'used', cost: 150000, price: 199900 });

    const open = await till(db(), shop, { float: 5000 });
    const mada = (amount: number) => ({ payments: [{ tender: 'card', amount, card_network: 'mada' }] });
    const cash = await sold(await sell(db(), shop, open, [{ variant_id: charger, qty: 1 }]));
    const card = await sold(await sell(db(), shop, open, [{ variant_id: charger, qty: 2 }], mada(20000)));
    const device = await sold(await sell(db(), shop, open, [{ unit_id: fresh.unitIds[0] ?? '', qty: 1 }], mada(349900)));
    const used = await sold(await sell(db(), shop, open, [{ unit_id: second.unitIds[0] ?? '', qty: 1 }], mada(199900)));

    const counted = await till(db(), shop, { float: 1000 });
    await command(db(), shop.owner, 'submit_shift_count', shop.shopId, {
      ...own,
      shift_id: counted.shiftId,
      counts: [{ tender: 'cash', counted: 1000 }],
    });

    const closed = await till(db(), shop, { float: 10000 });
    const file = await command<{ attachment_id: string }>(db(), shop.owner, 'create_attachment', shop.shopId, {
      kind: 'evidence',
      entity_type: 'cash_movement',
      storage_path: `${shop.shopId}/evidence/${uuid()}.jpg`,
      sha256: 'c'.repeat(64),
      mime: 'image/jpeg',
      bytes: 2048,
    });
    await command(db(), shop.owner, 'record_cash_movement', shop.shopId, {
      ...own,
      shift_id: closed.shiftId,
      type: 'paid_out',
      amount: 2000,
      reason: 'مصروف',
      attachment_ids: [file.data.attachment_id],
    });
    await command(db(), shop.owner, 'submit_shift_count', shop.shopId, {
      ...own,
      shift_id: closed.shiftId,
      counts: [{ tender: 'cash', counted: 8000 }],
    });
    await command(db(), shop.owner, 'close_shift', shop.shopId, { ...own, shift_id: closed.shiftId, float_kept: 0 });

    w = { shop, charger, cash, card, device, used, open, counted, closed, receipt: file.data.attachment_id };
  });

  it('every check has a probe', async () => {
    const [fn] = await db().sql<{ src: string }>(`select prosrc as src from pg_proc where oid = 'private.invariants_m2()'::regprocedure`);
    const checks = [...(fn?.src ?? '').matchAll(/select '((?:[^']|'')+)',/g)].map((m) => (m[1] ?? '').replaceAll("''", "'"));
    expect(checks.length).toBeGreaterThan(30);
    expect([...new Set(checks)].sort()).toEqual([...new Set(PROBES.map((p) => p.invariant))].sort());
  });

  it.each(PROBES)('$invariant: $breaks', async ({ invariant, tamper, alone }) => {
    const seen = await probe(tamper(w));
    if (alone) {
      expect(seen).toEqual([invariant]);
    } else {
      expect(seen).toContain(invariant);
    }
  });
});
