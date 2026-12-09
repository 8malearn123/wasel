// M3's invariants (contracts 1.15) see what they claim: every check of
// private.invariants_m3() fires on data broken behind the commands' back.
// PGlite only: each probe turns triggers and foreign keys off
// (session_replication_role, a superuser's setting) in a transaction it rolls
// back. On the data as the commands leave it, none fires (after every test).
import { beforeAll, describe, expect, inject, it } from 'vitest';
import type { Json } from '../../src/backend/rpc-error.ts';
import { command, query, type Shop } from './fixtures.ts';
import { setupTestDb } from './harness.ts';
import { item, phone, receive, receiveDevices } from './inventory-fixtures.ts';
import { assessedTradeIn, createReturn, customer, lineIds, pendingFile } from './m3-fixtures.ts';
import { ADDRESS, sell, till, vatShop } from './sales-fixtures.ts';

const db = setupTestDb();
const onPglite = inject('pixaDb').engine === 'pglite';

/**
 * One VAT-registered shop with M3's data of each kind: a partial return
 * with its photo, a store credit return and its credit spent, a price
 * correction and a debit note, a reissued invoice, trade-ins paid each way,
 * a refurbishment open and one finished, an anonymized customer.
 */
interface World {
  shop: Shop;
  /** The buyer: the partial return's, the store credit's. */
  buyer: string;
  /** A device and one of two chargers back in cash, a photo with them. */
  ret: { invoice: string; deviceLine: string; chargerLine: string; note: string; noteDeviceLine: string; noteChargerLine: string; photo: string };
  /** Two chargers: 25.00 credited, 15.00 debited. */
  adjusted: { invoice: string; line: string; credit: string; creditLine: string; debit: string };
  /** A device sold to the buyer, its invoice reissued to a business. */
  reissue: { invoice: string; line: string; note: string; replacement: string };
  /** Paid in cash, with a photo. */
  cashTradeIn: string;
  tradeInPhoto: string;
  /** Finished with a part. */
  finished: string;
  /** Open: its trade-in's device, in repair. */
  openUnit: string;
  anonymized: string;
  /** A second drawer's shift. */
  otherShift: string;
}

type Step = [sql: string, params?: unknown[]];

interface Probe {
  invariant: string;
  breaks: string;
  tamper: (w: World) => Step[];
  /** Nothing else sees it. */
  alone?: boolean;
}

const PROBES: Probe[] = [
  // 1. A device's sale ends by its document.
  {
    invariant: 'I1 device sale ended without its document',
    breaks: "the returned device's sale ended by its invoice",
    tamper: (w) => [['update app.unit_sales set ended_document_id = $2 where line_id = $1', [w.ret.deviceLine, w.ret.invoice]]],
  },
  {
    invariant: 'I1 device line of a note without its return',
    breaks: "the returned device's sale still active",
    tamper: (w) => [
      ['update app.unit_sales set returned_at = null, ended_by = null, ended_document_id = null where line_id = $1', [w.ret.deviceLine]],
    ],
  },

  // 2. Nothing comes back beyond what was sold; the movements follow.
  {
    invariant: 'I2 line returned more than it sold',
    breaks: "the device's note line twice",
    tamper: (w) => [
      [
        `insert into app.tax_document_lines
         select * from jsonb_populate_record(null::app.tax_document_lines,
           (select to_jsonb(l) || jsonb_build_object('id', gen_random_uuid(), 'line_no', l.line_no + 100)
              from app.tax_document_lines l where l.id = $1))`,
        [w.ret.noteDeviceLine],
      ],
    ],
  },
  {
    invariant: 'I2 return line differs from its movements',
    breaks: 'a device restocked into faulty',
    tamper: (w) => [[`update app.stock_movements set bucket = 'faulty' where doc_type = 'credit_note' and doc_line_id = $1`, [w.ret.noteDeviceLine]]],
  },
  {
    invariant: 'I2 credit note movement off its lines',
    breaks: "a return movement of no line",
    tamper: (w) => [
      [`update app.stock_movements set doc_line_id = gen_random_uuid() where doc_type = 'credit_note' and doc_line_id = $1`, [w.ret.noteChargerLine]],
    ],
  },
  {
    invariant: 'I2 movement without its document',
    breaks: 'a trade-in movement of no trade-in',
    tamper: (w) => [[`update app.stock_movements set doc_id = gen_random_uuid() where doc_type = 'trade_in' and doc_id = $1`, [w.cashTradeIn]]],
  },
  {
    invariant: 'I2 trade-in device differs from its movements',
    breaks: "a bought device's movement deleted",
    tamper: (w) => [[`delete from app.stock_movements where doc_type = 'trade_in' and doc_id = $1`, [w.cashTradeIn]]],
  },
  {
    invariant: 'I2 refurbishment differs from its movements',
    breaks: "a refurbishment's part back on the shelf",
    tamper: (w) => [[`delete from app.stock_movements where doc_type = 'refurbishment' and doc_id = $1 and unit_id is null`, [w.finished]]],
  },

  // Costs (D9).
  {
    invariant: 'note line cost differs from its invoice line',
    breaks: 'a returned charger back at 0.01 more than it sold at',
    tamper: (w) => [['update app.line_costs set unit_cost = unit_cost + 1, cost = cost + 1 where line_id = $1', [w.ret.noteChargerLine]]],
  },
  {
    invariant: 'note line cost differs from its invoice line',
    breaks: 'a price correction with a cost',
    tamper: (w) => [
      [
        `insert into app.line_costs (line_id, shop_id, branch_id, unit_cost, cost)
         select id, shop_id, branch_id, 0, 0 from app.tax_document_lines where id = $1`,
        [w.adjusted.creditLine],
      ],
    ],
  },

  // Money (1.12).
  {
    invariant: 'credit exceeds its invoice line',
    breaks: 'a price correction of 1,000.00 more, its line in step',
    tamper: (w) => [
      [
        `update app.tax_document_lines
            set unit_price = unit_price + 100000, gross = gross + 100000, amount = amount + 100000,
                net = net + 100000, total = total + 100000
          where id = $1`,
        [w.adjusted.creditLine],
      ],
    ],
  },
  {
    invariant: 'credit exceeds its invoice',
    breaks: "the device's return on the chargers' invoice",
    tamper: (w) => [['update app.tax_documents set invoice_id = $2 where id = $1', [w.ret.note, w.adjusted.invoice]]],
  },
  {
    invariant: 'refunds exceed what the tender paid',
    breaks: '10,000.00 more cash back',
    tamper: (w) => [['update app.payments set amount = amount + 1000000 where document_id = $1', [w.ret.note]]],
  },
  {
    invariant: 'note of a document that is not an invoice',
    breaks: 'a credit note of the debit note',
    tamper: (w) => [['update app.tax_documents set invoice_id = $2 where id = $1', [w.adjusted.credit, w.adjusted.debit]]],
  },
  {
    invariant: 'note line differs from its invoice line',
    breaks: "a price correction's line of no invoice line",
    tamper: (w) => [['update app.tax_document_lines set original_line_id = null where id = $1', [w.adjusted.creditLine]]],
  },

  // 9. A reissue is its invoice again, for another buyer.
  {
    invariant: 'I9 reissued invoice differs from the one it replaces',
    breaks: "the replacement's line described otherwise",
    tamper: (w) => [[`update app.tax_document_lines set description = 'جهاز آخر' where document_id = $1`, [w.reissue.replacement]]],
  },
  {
    invariant: 'I9 reissue credit note without its invoice',
    breaks: 'the replacement no longer replacing',
    tamper: (w) => [['update app.tax_documents set replaces_document_id = null where id = $1', [w.reissue.replacement]]],
  },
  {
    invariant: "I9 replaced invoice's device still sold on it",
    breaks: 'the device still sold on the replaced invoice',
    tamper: (w) => [
      ['drop index app.unit_sales_active'],
      ['update app.unit_sales set returned_at = null, ended_by = null, ended_document_id = null where line_id = $1', [w.reissue.line]],
    ],
  },

  // 6. Shifts.
  {
    invariant: "I6 invoice on another shift than its sale's",
    breaks: 'the replacement on a shift',
    tamper: (w) => [['update app.tax_documents set shift_id = (select shift_id from app.tax_documents where id = $2) where id = $1', [w.reissue.replacement, w.ret.note]]],
  },
  {
    invariant: 'I6 note payments off its shift',
    breaks: "a refund from another drawer's shift",
    tamper: (w) => [['update app.payments set shift_id = $2 where document_id = $1', [w.ret.note, w.otherShift]]],
  },

  // Store credit.
  {
    invariant: 'store credit ledger differs from its payments',
    breaks: 'a store credit refund 0.01 more in the ledger',
    tamper: (w) => [[`update app.store_credit_ledger set delta = delta + 1 where customer_id = $1 and reason = 'refund'`, [w.buyer]]],
  },
  {
    invariant: 'store credit below zero',
    breaks: '10,000.00 more spent than held',
    tamper: (w) => [[`update app.store_credit_ledger set delta = delta - 1000000 where customer_id = $1 and reason = 'payment'`, [w.buyer]]],
  },

  // Trade-ins.
  {
    invariant: 'trade-in money differs from its price',
    breaks: 'a cash payout 0.01 more than agreed',
    tamper: (w) => [['update app.cash_movements set amount = amount + 1 where trade_in_id = $1', [w.cashTradeIn]]],
  },
  {
    invariant: 'completed trade-in without its device',
    breaks: "the device's purchase gone from its history",
    tamper: (w) => [[`delete from app.unit_events where doc_type = 'trade_in' and doc_id = $1`, [w.cashTradeIn]]],
  },

  // 15. An ID by its number, never its image.
  {
    invariant: "I15 trade-in seller's ID number malformed",
    breaks: 'a national ID of four digits, its check dropped',
    tamper: (w) => [
      [
        `do $$
         begin
           execute (select format('alter table app.trade_ins drop constraint %I', conname)
                      from pg_constraint
                     where conrelid = 'app.trade_ins'::regclass and contype = 'c'
                       and pg_get_constraintdef(oid) like '%seller_id_number ~%');
         end
         $$`,
      ],
      [`update app.trade_ins set seller_id_number = '1234' where id = $1`, [w.cashTradeIn]],
    ],
  },
  {
    invariant: 'I15 trade-in file that could be an ID image',
    breaks: "a trade-in's photo made a document",
    tamper: (w) => [[`update app.attachments set kind = 'document' where id = $1`, [w.tradeInPhoto]]],
  },

  // 13. Files carry their branch.
  {
    invariant: "I13 attachment off its trade-in's branch",
    breaks: "a trade-in's photo without its branch",
    tamper: (w) => [['update app.attachments set branch_id = null where id = $1', [w.tradeInPhoto]]],
  },
  {
    invariant: "I13 attachment off its credit note's branch",
    breaks: "a return's photo without its branch",
    tamper: (w) => [['update app.attachments set branch_id = null where id = $1', [w.ret.photo]]],
  },

  // Warranties.
  {
    invariant: "warranty and the device's sale disagree",
    breaks: "a warranty of someone else than the invoice's customer",
    alone: true,
    tamper: (w) => [['update app.warranties set customer_id = gen_random_uuid() where line_id = $1', [w.ret.deviceLine]]],
  },
  {
    invariant: "warranty and the device's sale disagree",
    breaks: 'a warranty of a charger',
    alone: true,
    tamper: (w) => [
      [
        `insert into app.warranties (shop_id, branch_id, unit_id, line_id, document_id, document_no, customer_id, delivered_at,
                                     customer_until, voided_at, void_reason)
         select shop_id, branch_id, unit_id, $2, document_id, document_no, customer_id, delivered_at, customer_until, voided_at,
                void_reason
           from app.warranties where line_id = $1`,
        [w.ret.deviceLine, w.ret.chargerLine],
      ],
    ],
  },

  // PDPL.
  {
    invariant: 'anonymized customer with personal data',
    breaks: 'an anonymized customer named again',
    tamper: (w) => [[`update app.customers set name = 'عاد باسمه' where id = $1`, [w.anonymized]]],
  },
  {
    invariant: 'anonymized customer with personal data',
    breaks: "an anonymized customer's consent note back",
    tamper: (w) => [[`update app.customer_consents set note = 'وافق في المعرض' where customer_id = $1`, [w.anonymized]]],
  },

  // Refurbishment.
  {
    invariant: 'refurbishment and its device disagree',
    breaks: 'a device in repair back in stock',
    tamper: (w) => [[`update app.device_units set status = 'in_stock' where id = $1`, [w.openUnit]]],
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

describe.runIf(onPglite)('invariants_m3 see what they claim', () => {
  let w: World;

  beforeAll(async () => {
    const shop = await vatShop(db());
    const own = { branch_id: shop.branchId };
    const iphone = (await phone(db(), shop)).variantIds[0] ?? '';
    const charger = (await item(db(), shop, { price: 10000 })).variantIds[0] ?? '';
    const screen = (await item(db(), shop, { kind: 'part', name: 'شاشة آيفون 15', price: 60000 })).variantIds[0] ?? '';
    await receive(db(), shop, [
      { variant_id: charger, qty: 10, unit_cost: 4000 },
      { variant_id: screen, qty: 2, unit_cost: 25000 },
    ]);
    const devices = await receiveDevices(db(), shop, iphone, 2);
    const t = await till(db(), shop, { float: 200000 });
    const other = await till(db(), shop);
    const buyer = (await customer(db(), shop, { consents: [{ channel: 'whatsapp', purpose: 'service_updates', granted: true }] }))
      .customerId;
    const toBuyer = { extra: { customer_id: buyer } };
    const perUnit = async (documentId: string, lineId: string) => {
      const res = await query<{ lines: { line_id: string; amount_per_unit: number }[] }>(db(), shop.owner, 'get_returnable_lines', shop.shopId, {
        document_id: documentId,
      });
      return res.data.lines.find((l) => l.line_id === lineId)?.amount_per_unit ?? 0;
    };

    // A partial return: the device and one of two chargers, in cash, with a photo.
    const sold = await sell(db(), shop, t, [{ unit_id: devices.unitIds[0] ?? '', qty: 1 }, { variant_id: charger, qty: 2 }], toBuyer);
    const invoice = sold.data.document.id;
    const [deviceLine = '', chargerLine = ''] = await lineIds(db(), invoice);
    const photo = await pendingFile(db(), shop, 'credit_note');
    const back = (await perUnit(invoice, deviceLine)) + (await perUnit(invoice, chargerLine));
    const ret = await createReturn(db(), shop, {
      document_id: invoice,
      lines: [
        { line_id: deviceLine, qty: 1, imei: devices.imeis[0] ?? '', disposition: 'restock' },
        { line_id: chargerLine, qty: 1, disposition: 'restock' },
      ],
      refunds: [{ tender: 'cash', amount: back }],
      shift_id: t.shiftId,
      attachment_ids: [photo],
    });
    const note = ret.data.credit_note.id;
    const [noteDeviceLine = '', noteChargerLine = ''] = await lineIds(db(), note);

    // Store credit: two chargers back as credit, one of them spent.
    const credited = await sell(db(), shop, t, [{ variant_id: charger, qty: 3 }], toBuyer);
    const [creditedLine = ''] = await lineIds(db(), credited.data.document.id);
    const charge = await perUnit(credited.data.document.id, creditedLine);
    await createReturn(db(), shop, {
      document_id: credited.data.document.id,
      reason: 'exchange',
      lines: [{ line_id: creditedLine, qty: 2, disposition: 'restock' }],
      refunds: [{ tender: 'store_credit', amount: 2 * charge }],
    });
    await sell(db(), shop, t, [{ variant_id: charger, qty: 1 }], { ...toBuyer, payments: [{ tender: 'store_credit', amount: charge }] });

    // A price correction and a debit note on two chargers.
    const adjustedSale = await sell(db(), shop, t, [{ variant_id: charger, qty: 2 }]);
    const adjustedInvoice = adjustedSale.data.document.id;
    const [adjustedLine = ''] = await lineIds(db(), adjustedInvoice);
    const credit = await command<{ credit_note: { id: string } }>(db(), shop.owner, 'issue_credit_note', shop.shopId, {
      ...own,
      document_id: adjustedInvoice,
      lines: [{ line_id: adjustedLine, amount: 2500 }],
      reason_code: 'discount_after_sale',
      reason_text: 'خصم بعد البيع',
      refunds: [{ tender: 'cash', amount: 2500 }],
      shift_id: t.shiftId,
    });
    const [creditLine = ''] = await lineIds(db(), credit.data.credit_note.id);
    const debit = await command<{ debit_note: { id: string } }>(db(), shop.owner, 'issue_debit_note', shop.shopId, {
      ...own,
      document_id: adjustedInvoice,
      lines: [{ line_id: adjustedLine, description: 'فرق سعر الشاحن', amount: 1500 }],
      reason_code: 'price_correction',
      reason_text: 'فرق سعر',
      payments: [{ tender: 'cash', amount: 1500 }],
      shift_id: t.shiftId,
    });

    // A device sold to the buyer, its invoice reissued to a business.
    const business = await sell(db(), shop, t, [{ unit_id: devices.unitIds[1] ?? '', qty: 1 }], toBuyer);
    const [businessLine = ''] = await lineIds(db(), business.data.document.id);
    const reissued = await command<{ credit_note: { id: string }; invoice: { id: string } }>(db(), shop.owner, 'reissue_invoice', shop.shopId, {
      ...own,
      document_id: business.data.document.id,
      buyer: { name: 'شركة الأفق', vat_number: '300000000000003', address: ADDRESS },
    });

    // Trade-ins: in cash with a photo, for store credit to refurbish (left
    // open), in a sale with its surplus in cash, and one refurbished with a part.
    const accept = (tradeInId: string, params: { [key: string]: Json }) =>
      command<{ unit: { id: string } }>(db(), shop.owner, 'accept_trade_in', shop.shopId, { ...own, trade_in_id: tradeInId, ...params });
    const tradeInPhoto = await pendingFile(db(), shop, 'trade_in');
    const inCash = await assessedTradeIn(db(), shop, iphone, { offer: 80000, photos: [tradeInPhoto] });
    await accept(inCash.tradeInId, { payout: { method: 'cash' }, shift_id: t.shiftId });
    const toRepair = await assessedTradeIn(db(), shop, iphone, { offer: 90000, needsRefurbishment: true, grade: 'C' });
    const open = await accept(toRepair.tradeInId, { payout: { method: 'store_credit' } });
    const inSale = await assessedTradeIn(db(), shop, iphone, { offer: 50000 });
    await sell(db(), shop, t, [{ variant_id: charger, qty: 1 }], {
      payments: [],
      extra: { customer_id: inSale.customerId, trade_in_ids: [inSale.tradeInId], trade_in_surplus: 'cash' },
    });
    const repaired = await assessedTradeIn(db(), shop, iphone, { offer: 70000, needsRefurbishment: true, grade: 'C' });
    const bought = await accept(repaired.tradeInId, { payout: { method: 'store_credit' } });
    await command(db(), shop.owner, 'finish_refurbishment', shop.shopId, {
      ...own,
      unit_id: bought.data.unit.id,
      grade: 'A',
      price: 249900,
      parts: [{ variant_id: screen, qty: 1 }],
    });
    const [finished] = await db().sql<{ id: string }>('select id from app.refurbishments where unit_id = $1', [bought.data.unit.id]);

    // A customer who asked to be forgotten.
    const gone = await customer(db(), shop, { consents: [{ channel: 'sms', purpose: 'marketing', granted: true }] });
    await command(db(), shop.owner, 'record_consent', shop.shopId, {
      customer_id: gone.customerId,
      channel: 'whatsapp',
      purpose: 'marketing',
      granted: true,
      evidence: 'signed_form',
      note: 'استمارة المعرض',
    });
    await command(db(), shop.owner, 'anonymize_customer', shop.shopId, { customer_id: gone.customerId, reason: 'طلب صاحب البيانات' });

    w = {
      shop,
      buyer,
      ret: { invoice, deviceLine, chargerLine, note, noteDeviceLine, noteChargerLine, photo },
      adjusted: { invoice: adjustedInvoice, line: adjustedLine, credit: credit.data.credit_note.id, creditLine, debit: debit.data.debit_note.id },
      reissue: {
        invoice: business.data.document.id,
        line: businessLine,
        note: reissued.data.credit_note.id,
        replacement: reissued.data.invoice.id,
      },
      cashTradeIn: inCash.tradeInId,
      tradeInPhoto,
      finished: finished?.id ?? '',
      openUnit: open.data.unit.id,
      anonymized: gone.customerId,
      otherShift: other.shiftId,
    };
  });

  it('the world is whole', async () => {
    expect(await probe([])).toEqual([]);
  });

  it('every check has a probe', async () => {
    const [fn] = await db().sql<{ src: string }>(`select prosrc as src from pg_proc where oid = 'private.invariants_m3()'::regprocedure`);
    const checks = [...(fn?.src ?? '').matchAll(/select '((?:[^']|'')+)',/g)].map((m) => (m[1] ?? '').replaceAll("''", "'"));
    expect(checks.length).toBeGreaterThan(25);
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
