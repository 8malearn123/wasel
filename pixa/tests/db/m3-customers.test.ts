// M3: customers (contracts 1.13, 2.3). The phone in one form is the shop's
// key for them; consents are a ledger; the customer's file gathers their
// invoices, devices, trade-ins, credit and consents; warranties are found by
// IMEI or invoice; the receipt goes to their number unless they withdrew
// their consent. The data subject's requests (PDPL): an audited export, and
// anonymizing that removes the person and keeps the tax records. And the
// search that folds Arabic: «احمد» finds «أحمد», a phone however typed.
import { describe, expect, it } from 'vitest';
import type { Json } from '../../src/backend/rpc-error.ts';
import { addMember, command, expectError, newShop, plus, query, setClock, type Shop } from './fixtures.ts';
import type { Caller } from './harness.ts';
import { setupTestDb } from './harness.ts';
import { badLuhn, imei, item, phone, receive, receiveDevices } from './inventory-fixtures.ts';
import { assessedTradeIn, createReturn, customer, lineIds, mobile, stored } from './m3-fixtures.ts';
import { ADDRESS, sell, till } from './sales-fixtures.ts';

const db = setupTestDb();

const count = async (sql: string, params: unknown[]) => (await db().sql<{ n: number }>(sql, params))[0]?.n;

/** A number as typed with Arabic-Indic digits. */
const indic = (digits: string): string => digits.replace(/[0-9]/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)] ?? d);

type CustomerFile = {
  customer: {
    id: string;
    name: string | null;
    phone: string | null;
    email: string | null;
    address: Json;
    notes: string | null;
    last_visit_at: string | null;
    anonymized_at: string | null;
    version: number;
  };
  documents: { id: string; document_no: string; type_code: number }[];
  devices: { unit_id: string; imei1: string; document_id: string; warranty_until: string | null }[];
  trade_ins: { id: string; status: string }[];
  store_credit: { balance: number; ledger: { delta: number; reason: string }[] };
  consents: { channel: string; purpose: string; granted: boolean; evidence: string }[];
};

const file = async (shop: Shop, customerId: string, as?: Caller) =>
  (await query<CustomerFile>(db(), as ?? shop.owner, 'get_customer', shop.shopId, { customer_id: customerId })).data;

type Listed = { items: { id: string; name: string; phone: string; tier: null; points: null; store_credit: number }[]; next_cursor: string | null };

const list = async (shop: Shop, params: { [key: string]: Json } = {}, as?: Caller) =>
  (await query<Listed>(db(), as ?? shop.owner, 'list_customers', shop.shopId, params)).data;

const search = async (shop: Shop, q: string, types?: string[]) =>
  (
    await query<{ results: { type: string; id: string; title: string; subtitle: string }[] }>(db(), shop.owner, 'search_global', shop.shopId, {
      q,
      ...(types ? { types } : {}),
    })
  ).data.results;

describe('folding Arabic for search', () => {
  it('private.fold_ar: the hamzas, alif maqsura, ta marbuta, harakat, tatweel, both kinds of digits, and case', async () => {
    const cases: [string, string][] = [
      ['أحمد', 'احمد'],
      ['إسلام', 'اسلام'],
      ['آيفون', 'ايفون'],
      ['ٱلهدى', 'الهدي'],
      ['مؤسسة', 'موسسه'],
      ['هيئة', 'هييه'],
      ['مُحَمَّدٌ', 'محمد'],
      ['قُرْآن', 'قران'],
      ['ســـامسونج', 'سامسونج'],
      ['٠١٢٣٤٥٦٧٨٩', '0123456789'],
      ['۰۱۲۳۴۵۶۷۸۹', '0123456789'],
      ['iPhone 15 PRO', 'iphone 15 pro'],
      ['', ''],
    ];
    const rows = await db().sql<{ folded: string }>(
      'select private.fold_ar(x) as folded from jsonb_array_elements_text($1::jsonb) with ordinality as t(x, o) order by o',
      [JSON.stringify(cases.map((c) => c[0]))],
    );
    expect(rows.map((r) => r.folded)).toEqual(cases.map((c) => c[1]));
    expect((await db().sql<{ folded: string | null }>('select private.fold_ar(null) as folded'))[0]?.folded).toBeNull();
    // Fit for an expression index one day: immutable, parallel safe, its search_path empty.
    const [fn] = await db().sql<{ volatility: string; parallel: string; config: string[] }>(
      `select provolatile as volatility, proparallel as parallel, proconfig as config
         from pg_proc where oid = 'private.fold_ar(text)'::regprocedure`,
    );
    expect(fn).toEqual({ volatility: 'i', parallel: 's', config: ['search_path=""'] });
  });

  it('a phone however typed: private.phone_key, and the one form it is stored in', async () => {
    const typed = [
      '+966551234567',
      '966551234567',
      '00966551234567',
      '0551234567',
      '551234567',
      '٠٥٥١٢٣٤٥٦٧',
      '۰۵۵۱۲۳۴۵۶۷',
      '+966 55 123 4567',
      '055-123-4567',
    ];
    const rows = await db().sql<{ key: string; phone: string }>(
      `select private.phone_key(x) as key, private.normalize_phone(x) as phone
         from jsonb_array_elements_text($1::jsonb) with ordinality as t(x, o) order by o`,
      [JSON.stringify(typed)],
    );
    expect(rows).toEqual(typed.map(() => ({ key: '551234567', phone: '+966551234567' })));
    await expect(db().sql(`select private.normalize_phone('0451234567')`)).rejects.toThrow();
  });

  it('search_global and list_customers find a product and a customer however they are spelled, a customer by any form of the phone', async () => {
    const shop = await newShop(db());
    const product = await command<{ product_id: string }>(db(), shop.owner, 'create_product', shop.shopId, {
      kind: 'device',
      name: 'آيفون ١٥ برو',
      brand: 'أبل',
      model: 'A3102',
      tracking: 'serialized',
      variants: [{ storage: '256GB', identity: 'imei', price: 459900 }],
    });
    const productId = product.data.product_id;
    const { customerId } = await customer(db(), shop, { name: 'مـؤسـسة إتقان الهُدى', phone: '0551234567' });
    const someoneElse = await customer(db(), shop, { name: 'بوابة الاتصال', phone: '0569876543' });

    for (const q of ['ايفون', 'آيفون', 'ايفون 15 برو', 'آيفون ١٥', 'ابل', 'a3102']) {
      expect(await search(shop, q, ['product']), q).toEqual([expect.objectContaining({ type: 'product', id: productId })]);
    }
    for (const q of ['موسسه اتقان', 'مؤسسة', 'الهدي', 'إتقان', '0551234567', '551234567', '٠٥٥١٢٣٤٥٦٧', '+966 55 123 4567', '1234567']) {
      expect(await search(shop, q, ['customer']), q).toEqual([
        { type: 'customer', id: customerId, title: 'مـؤسـسة إتقان الهُدى', subtitle: '0551234567', status: null, branch_id: null },
      ]);
    }
    // Every kind at once: the customer and the product, each by its name.
    expect((await search(shop, 'اتقان')).map((r) => r.id)).toEqual([customerId]);
    expect((await search(shop, '٠٥٦٩')).map((r) => r.id)).toEqual([someoneElse.customerId]);

    // The customer list folds the same way.
    for (const q of ['موسسه', 'الهدي', '٠٥٥١', '+966 551', '1234']) {
      expect((await list(shop, { q })).items.map((c) => c.id), q).toEqual([customerId]);
    }
    expect((await list(shop, { q: 'اتصال' })).items.map((c) => c.id)).toEqual([someoneElse.customerId]);
  });
});

describe('create_customer and update_customer', () => {
  it('the phone in its one form is the key; edits need the version; a null removes the field', async () => {
    const shop = await newShop(db());
    const local = mobile();
    const created = await command<{ customer_id: string }>(db(), shop.owner, 'create_customer', shop.shopId, {
      name: 'عميل المعرض',
      phone: indic(local),
      email: 'buyer@example.com',
      address: ADDRESS,
      notes: 'يفضل التواصل مساءً',
    });
    const id = created.data.customer_id;
    expect((await file(shop, id)).customer).toMatchObject({
      name: 'عميل المعرض',
      phone: stored(local),
      email: 'buyer@example.com',
      address: ADDRESS,
      last_visit_at: null,
      anonymized_at: null,
      version: 1,
    });
    // The number however typed is taken, and the error names who has it.
    await expectError(customer(db(), shop, { phone: '+966 ' + local.slice(1) }), 'customer_phone_taken', { field: 'phone', customer_id: id });
    await expectError(customer(db(), shop, { phone: '0451234567' }), 'phone_invalid', { field: 'phone' });
    await expectError(customer(db(), shop, { phone: '' }), 'validation_failed', { field: 'phone' });
    // Another shop's customers are its own.
    await customer(db(), await newShop(db()), { phone: local });

    const update = (version: number, fields: { [key: string]: Json }) =>
      command<{ customer_id: string; version: number }>(db(), shop.owner, 'update_customer', shop.shopId, {
        customer_id: id,
        version,
        ...fields,
      });
    expect((await update(1, { name: 'عميل المعرض الدائم', email: null, notes: null })).data).toEqual({ customer_id: id, version: 2 });
    expect((await file(shop, id)).customer).toMatchObject({
      name: 'عميل المعرض الدائم',
      phone: stored(local),
      email: null,
      notes: null,
      address: ADDRESS,
      version: 2,
    });
    await expectError(update(1, { name: 'اسم آخر' }), 'version_conflict', { entity: 'customer', version: 2 });
    // Nothing changed, nothing written.
    expect((await update(2, { name: 'عميل المعرض الدائم', phone: '0' + local.slice(1) })).data.version).toBe(2);
    const second = await customer(db(), shop);
    await expectError(update(2, { phone: second.phone }), 'customer_phone_taken', { field: 'phone', customer_id: second.customerId });
    await expectError(update(2, { phone: null }), 'validation_failed', { field: 'phone', rule: 'required' });
    await expectError(update(2, { name: null }), 'validation_failed', { field: 'name', rule: 'required' });
    await expectError(update(2, { tier: 'gold' }), 'validation_failed', { field: 'tier' });
    const moved = mobile();
    expect((await update(2, { phone: moved })).data.version).toBe(3);
    expect((await file(shop, id)).customer.phone).toBe(stored(moved));

    // The audit trail names the fields, never their values (PDPL).
    const trail = await db().sql<{ t: string }>(
      `select concat_ws(' ', summary, before::text, after::text) as t from app.audit_events where entity_id = $1`,
      [id],
    );
    expect(trail).toHaveLength(4);
    for (const secret of ['عميل المعرض', local.slice(1), moved.slice(1), 'buyer@example.com', 'مساء']) {
      expect(trail.some((r) => r.t.includes(secret)), secret).toBe(false);
    }
  });

  it('who may: customers.manage writes, customers.view reads; another shop finds no one', async () => {
    const shop = await newShop(db());
    const accountant = await addMember(db(), shop, 'accountant');
    const cashier = await addMember(db(), shop, 'cashier');
    const technician = await addMember(db(), shop, 'technician');
    await expectError(customer(db(), shop, { as: accountant.caller }), 'permission_denied', { perm: 'customers.manage' });
    const mine = await customer(db(), shop, { as: cashier.caller, name: 'عميل الكاشير' });
    await customer(db(), shop, { as: technician.caller });
    for (const as of [accountant.caller, cashier.caller, technician.caller]) {
      expect((await file(shop, mine.customerId, as)).customer.name).toBe('عميل الكاشير');
      expect((await list(shop, {}, as)).items).toHaveLength(2);
    }
    const other = await newShop(db());
    await expectError(query(db(), other.owner, 'get_customer', other.shopId, { customer_id: mine.customerId }), 'not_found', {
      entity: 'customer',
    });
    await expectError(
      command(db(), other.owner, 'update_customer', other.shopId, { customer_id: mine.customerId, version: 1, name: 'x' }),
      'not_found',
      { entity: 'customer' },
    );
    expect((await list(other)).items).toEqual([]);
  });
});

describe('consents', () => {
  it('a ledger: each grant and withdrawal is a row with its evidence, and the latest is in force', async () => {
    const shop = await newShop(db());
    const { customerId } = await customer(db(), shop, {
      consents: [
        { channel: 'whatsapp', purpose: 'service_updates', granted: true },
        { channel: 'whatsapp', purpose: 'marketing', granted: false },
      ],
    });
    const consent = (fields: { [key: string]: Json }) =>
      command<{ consent_id: string }>(db(), shop.owner, 'record_consent', shop.shopId, { customer_id: customerId, ...fields });
    await consent({ channel: 'whatsapp', purpose: 'marketing', granted: true, evidence: 'signed_form', note: 'استمارة المعرض' });
    await consent({ channel: 'whatsapp', purpose: 'marketing', granted: false, evidence: 'message_reply' });
    await consent({ channel: 'sms', purpose: 'service_updates', granted: true, evidence: 'link' });
    expect((await file(shop, customerId)).consents).toEqual([
      expect.objectContaining({ channel: 'sms', purpose: 'service_updates', granted: true, evidence: 'link' }),
      expect.objectContaining({ channel: 'whatsapp', purpose: 'marketing', granted: false, evidence: 'message_reply' }),
      expect.objectContaining({ channel: 'whatsapp', purpose: 'service_updates', granted: true, evidence: 'in_person' }),
    ]);
    expect(await count('select count(*)::int as n from app.customer_consents where customer_id = $1', [customerId])).toBe(5);

    await expectError(consent({ channel: 'whatsapp', purpose: 'marketing', granted: true }), 'validation_failed', {
      field: 'evidence',
      rule: 'required',
    });
    await expectError(consent({ channel: 'fax', purpose: 'marketing', granted: true, evidence: 'link' }), 'validation_failed', {
      field: 'channel',
    });
    await expectError(
      customer(db(), shop, {
        consents: [
          { channel: 'sms', purpose: 'marketing', granted: true },
          { channel: 'sms', purpose: 'marketing', granted: false },
        ],
      }),
      'validation_failed',
      { field: 'consents[1].purpose', rule: 'duplicate' },
    );
    const accountant = await addMember(db(), shop, 'accountant');
    await expectError(
      command(db(), accountant.caller, 'record_consent', shop.shopId, {
        customer_id: customerId,
        channel: 'sms',
        purpose: 'marketing',
        granted: true,
        evidence: 'link',
      }),
      'permission_denied',
      { perm: 'customers.manage' },
    );
  });
});

describe('a sale to a customer', () => {
  it('their file holds the invoice and the device under warranty; get_unit and check_warranty find it by IMEI or invoice', async () => {
    const shop = await newShop(db());
    const iphone = (await phone(db(), shop)).variantIds[0] ?? '';
    const devices = await receiveDevices(db(), shop, iphone, 1);
    const t = await till(db(), shop);
    const { customerId } = await customer(db(), shop);
    const sale = await sell(db(), shop, t, [{ variant_id: iphone, qty: 1 }], { extra: { customer_id: customerId } });
    const invoice = sale.data.document.id;
    const unit = devices.unitIds[0] ?? '';
    const code = devices.imeis[0] ?? '';

    const f = await file(shop, customerId);
    expect(f.customer.last_visit_at).toBe(sale.data.document.issued_at);
    expect(f.documents).toEqual([expect.objectContaining({ id: invoice, type_code: 388 })]);
    expect(f.devices).toEqual([expect.objectContaining({ unit_id: unit, imei1: code, document_id: invoice })]);
    const until = f.devices[0]?.warranty_until ?? '';
    // Twelve months from the sale, in the shop's calendar.
    const sold = new Date(new Date(sale.data.document.issued_at).toLocaleString('en-US', { timeZone: 'Asia/Riyadh' }));
    sold.setMonth(sold.getMonth() + 12);
    const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    expect(until).toBe(ymd(sold));

    const unitView = await query<{ warranty: { customer_until: string | null }; links: { sale_document_id?: string } }>(
      db(),
      shop.owner,
      'get_unit',
      shop.shopId,
      { unit_id: unit },
    );
    expect(unitView.data.warranty.customer_until).toBe(until);
    expect(unitView.data.links).toEqual({ sale_document_id: invoice });

    const check = async (params: { [key: string]: Json }, as?: Caller) =>
      (
        await query<{ items: { unit_id: string; imei1: string; document_id: string; customer_until: string; active: boolean }[] }>(
          db(),
          as ?? shop.owner,
          'check_warranty',
          shop.shopId,
          params,
        )
      ).data.items;
    const found = [expect.objectContaining({ unit_id: unit, imei1: code, document_id: invoice, customer_until: until, active: true })];
    expect(await check({ imei: code })).toEqual(found);
    expect(await check({ imei: indic(code) })).toEqual(found);
    expect(await check({ document_id: invoice })).toEqual(found);
    const technician = await addMember(db(), shop, 'technician');
    expect(await check({ imei: code }, technician.caller)).toEqual(found);
    await expectError(check({ imei: badLuhn(code) }), 'imei_invalid', { field: 'imei' });
    await expectError(check({ imei: imei() }), 'imei_not_found');
    await expectError(check({}), 'validation_failed', { field: 'imei', rule: 'required' });
    await expectError(check({ imei: code, document_id: invoice }), 'validation_failed', { field: 'document_id' });
    // A device never sold has no warranty to show.
    const [spare] = (await receiveDevices(db(), shop, iphone, 1)).imeis;
    expect(await check({ imei: spare ?? '' })).toEqual([]);

    // A year and two days on, it has run out.
    await setClock(db(), { offset: '367 days' });
    expect(await check({ imei: code })).toEqual([expect.objectContaining({ unit_id: unit, active: false })]);
  });

  it('the receipt goes to their number with the sale, unless they withdrew their consent; send_receipt defaults to it', async () => {
    const shop = await newShop(db());
    const charger = (await item(db(), shop, { price: 10000 })).variantIds[0] ?? '';
    await receive(db(), shop, [{ variant_id: charger, qty: 10, unit_cost: 1500 }]);
    const t = await till(db(), shop);
    const buyer = await customer(db(), shop, { consents: [{ channel: 'whatsapp', purpose: 'service_updates', granted: true }] });
    const saleTo = (customerId: string) =>
      sell(db(), shop, t, [{ variant_id: charger, qty: 1 }], { extra: { customer_id: customerId, send_receipt: { channel: 'whatsapp' } } });
    const sentFor = async (documentId: string) =>
      (await db().sql<{ to_phone: string }>('select to_phone from app.messages where document_id = $1', [documentId])).map((m) => m.to_phone);
    const send = (documentId: string, extra: { [key: string]: Json } = {}) =>
      command<{ message_id: string }>(db(), shop.owner, 'send_receipt', shop.shopId, {
        branch_id: shop.branchId,
        document_id: documentId,
        channel: 'whatsapp',
        ...extra,
      });

    const first = await saleTo(buyer.customerId);
    expect(first.data.receipt_queued).toBe(true);
    expect(await sentFor(first.data.document.id)).toEqual([stored(buyer.phone)]);
    await send(first.data.document.id);
    expect(await sentFor(first.data.document.id)).toEqual([stored(buyer.phone), stored(buyer.phone)]);

    // Withdrawn: the sale goes through without it, and their number gets none on request.
    await command(db(), shop.owner, 'record_consent', shop.shopId, {
      customer_id: buyer.customerId,
      channel: 'whatsapp',
      purpose: 'service_updates',
      granted: false,
      evidence: 'message_reply',
    });
    const second = await saleTo(buyer.customerId);
    expect(second.data.receipt_queued).toBe(false);
    await expectError(send(second.data.document.id), 'consent_missing', { channel: 'whatsapp', purpose: 'service_updates' });
    await expectError(send(second.data.document.id, { phone: buyer.phone }), 'consent_missing');
    // Another number given at the counter is theirs to give.
    const given = mobile();
    await send(second.data.document.id, { phone: given });
    expect(await sentFor(second.data.document.id)).toEqual([stored(given)]);

    // Never asked: a service message goes (consent is asked for marketing, 1.9).
    const plain = await customer(db(), shop);
    const third = await saleTo(plain.customerId);
    expect(third.data.receipt_queued).toBe(true);
    expect(await sentFor(third.data.document.id)).toEqual([stored(plain.phone)]);
    // Without a customer and without a number there is no one to send to.
    const anonymous = await sell(db(), shop, t, [{ variant_id: charger, qty: 1 }], { extra: { send_receipt: { channel: 'whatsapp' } } });
    expect(anonymous.data.receipt_queued).toBe(false);
    await expectError(send(anonymous.data.document.id), 'validation_failed', { field: 'phone', rule: 'required' });
  });
});

describe('a parked cart', () => {
  it('keeps its customer and its invoice discount, and comes back with them', async () => {
    const shop = await newShop(db());
    const charger = (await item(db(), shop, { price: 10000 })).variantIds[0] ?? '';
    await receive(db(), shop, [{ variant_id: charger, qty: 5, unit_cost: 1500 }]);
    const { customerId } = await customer(db(), shop, { name: 'عميل الانتظار' });
    const discount = { kind: 'percent', value: 500, reason: 'عميل دائم' };
    const parked = await command<{ parked_cart_id: string }>(db(), shop.owner, 'park_cart', shop.shopId, {
      branch_id: shop.branchId,
      lines: [{ variant_id: charger, qty: 2 }],
      customer_id: customerId,
      doc_discount: discount,
      label: 'طاولة 2',
    });
    await command(db(), shop.owner, 'park_cart', shop.shopId, { branch_id: shop.branchId, lines: [{ variant_id: charger, qty: 1 }] });
    type Carts = { carts: { id: string; customer_id: string | null; customer_name: string | null; doc_discount: Json }[] };
    const carts = async () => (await query<Carts>(db(), shop.owner, 'list_parked_carts', shop.shopId, { branch_id: shop.branchId })).data.carts;
    expect(await carts()).toEqual([
      expect.objectContaining({ customer_id: null, customer_name: null, doc_discount: null }),
      expect.objectContaining({ id: parked.data.parked_cart_id, customer_id: customerId, customer_name: 'عميل الانتظار', doc_discount: discount }),
    ]);
    await expectError(
      command(db(), shop.owner, 'park_cart', shop.shopId, {
        branch_id: shop.branchId,
        lines: [{ variant_id: charger, qty: 1 }],
        doc_discount: { kind: 'percent', value: 10001 },
      }),
      'validation_failed',
      { field: 'doc_discount.value' },
    );
    // Sold as it was parked: the discount is the sale's.
    const t = await till(db(), shop);
    const sale = await sell(db(), shop, t, [{ variant_id: charger, qty: 2 }], {
      extra: { customer_id: customerId, doc_discount: discount, parked_cart_id: parked.data.parked_cart_id },
    });
    expect(sale.data.document.totals.amount_due).toBe(19000);
    expect(await carts()).toHaveLength(1);
  });
});

describe('list_customers', () => {
  it('by name, a page at a time, with their store credit; a tier finds no one before loyalty', async () => {
    const shop = await newShop(db());
    const ids = [];
    for (const name of ['مؤسسة يسر', 'تقنية الجوال', 'بوابة الاتصال', 'سما المعرض']) {
      ids.push({ name, id: (await customer(db(), shop, { name })).customerId });
    }
    const byName = ['بوابة الاتصال', 'تقنية الجوال', 'سما المعرض', 'مؤسسة يسر'];
    const first = await list(shop, { page: { limit: 2 } });
    expect(first.items.map((c) => c.name)).toEqual(byName.slice(0, 2));
    expect(first.items[0]).toMatchObject({ tier: null, points: null, store_credit: 0 });
    const rest = await list(shop, { page: { limit: 2, cursor: first.next_cursor } });
    expect(rest.items.map((c) => c.name)).toEqual(byName.slice(2));
    expect(rest.next_cursor).toBeNull();
    expect((await list(shop, { tier: 'gold' })).items).toEqual([]);
    expect((await list(shop, { q: 'غير موجود' })).items).toEqual([]);
    await expectError(list(shop, { page: { cursor: 'bm90IGpzb24=' } }), 'validation_failed', { field: 'page.cursor' });
  });
});

describe("the data subject's requests (PDPL)", () => {
  it('export: everything the shop holds on them, ID numbers included; the request is recorded, the data is not', async () => {
    const shop = await newShop(db());
    const iphone = (await phone(db(), shop)).variantIds[0] ?? '';
    await receiveDevices(db(), shop, iphone, 1);
    const t = await till(db(), shop);
    const { customerId, phone: number } = await customer(db(), shop, {
      name: 'عميل التصدير',
      consents: [{ channel: 'sms', purpose: 'marketing', granted: true }],
    });
    await command(db(), shop.owner, 'record_consent', shop.shopId, {
      customer_id: customerId,
      channel: 'sms',
      purpose: 'marketing',
      granted: false,
      evidence: 'message_reply',
    });
    await sell(db(), shop, t, [{ variant_id: iphone, qty: 1 }], { extra: { customer_id: customerId } });
    const tradeIn = await assessedTradeIn(db(), shop, iphone, { customerId });
    const [seller] = await db().sql<{ n: string }>('select seller_id_number as n from app.trade_ins where id = $1', [tradeIn.tradeInId]);

    type Export = {
      generated_at: string;
      data: {
        profile: { id: string; name: string; phone: string };
        documents: { type_code: number }[];
        devices: { imei1: string }[];
        repairs: Json[];
        trade_ins: { id_type: string; id_number: string; status: string; imei1: string }[];
        consents: { granted: boolean; evidence: string }[];
        loyalty: Json[];
        store_credit: Json[];
      };
    };
    const manager = await addMember(db(), shop, 'manager');
    const cashier = await addMember(db(), shop, 'cashier');
    const exportData = (as: Caller, extra: { [key: string]: Json } = {}) =>
      query<Export>(db(), as, 'export_customer_data', shop.shopId, { customer_id: customerId, ...extra });
    await expectError(exportData(cashier.caller), 'permission_denied', { perm: 'customers.privacy' });
    await expectError(exportData(manager.caller, { request_ref: 'REQ-17', extra: 1 }), 'validation_failed', { field: 'extra' });

    const res = (await exportData(manager.caller, { request_ref: 'REQ-17' })).data;
    expect(res.data.profile).toMatchObject({ id: customerId, name: 'عميل التصدير', phone: stored(number) });
    expect(res.data.documents).toEqual([expect.objectContaining({ type_code: 388 })]);
    expect(res.data.devices).toHaveLength(1);
    expect(res.data.trade_ins).toEqual([
      expect.objectContaining({ id_type: 'national_id', id_number: seller?.n, status: 'assessed', imei1: tradeIn.imei }),
    ]);
    // The consents' whole ledger, not only what is in force.
    expect(res.data.consents.map((c) => [c.granted, c.evidence])).toEqual([
      [true, 'in_person'],
      [false, 'message_reply'],
    ]);
    expect(res.data).toMatchObject({ repairs: [], loyalty: [], store_credit: [] });

    // Who asked and the reference are recorded; the answer is not.
    const audit = await db().sql<{ member: string; after: Json }>(
      `select actor_member_id as member, after from app.audit_events where command = 'export_customer_data' and entity_id = $1`,
      [customerId],
    );
    expect(audit).toEqual([{ member: manager.memberId, after: { request_ref: 'REQ-17' } }]);
    const other = await newShop(db());
    await expectError(query(db(), other.owner, 'export_customer_data', other.shopId, { customer_id: customerId }), 'not_found', {
      entity: 'customer',
    });
  });

  it('anonymize: the person goes and the tax records stay; not while the shop owes them', async () => {
    const shop = await newShop(db());
    const iphone = (await phone(db(), shop)).variantIds[0] ?? '';
    await receiveDevices(db(), shop, iphone, 1);
    const charger = (await item(db(), shop, { price: 10000 })).variantIds[0] ?? '';
    await receive(db(), shop, [{ variant_id: charger, qty: 5, unit_cost: 1500 }]);
    const t = await till(db(), shop);
    const name = 'عميل الحذف';
    const { customerId, phone: number } = await customer(db(), shop, {
      name,
      consents: [{ channel: 'whatsapp', purpose: 'service_updates', granted: true }],
    });
    await command(db(), shop.owner, 'update_customer', shop.shopId, {
      customer_id: customerId,
      version: 1,
      email: 'erase@example.com',
      notes: 'عميل دائم',
    });
    await command(db(), shop.owner, 'record_consent', shop.shopId, {
      customer_id: customerId,
      channel: 'sms',
      purpose: 'marketing',
      granted: true,
      evidence: 'signed_form',
      note: 'وافق في المعرض',
    });
    const sale = await sell(db(), shop, t, [{ variant_id: iphone, qty: 1 }], { extra: { customer_id: customerId } });
    await command(db(), shop.owner, 'park_cart', shop.shopId, {
      branch_id: shop.branchId,
      lines: [{ variant_id: charger, qty: 1 }],
      customer_id: customerId,
    });
    const tradeIn = await assessedTradeIn(db(), shop, iphone, { customerId });

    const anonymize = (as?: Caller) =>
      command<{ anonymized_at: string }>(db(), as ?? shop.owner, 'anonymize_customer', shop.shopId, {
        customer_id: customerId,
        reason: 'طلب صاحب البيانات',
        request_ref: 'REQ-18',
      });
    await expectError(anonymize(), 'customer_has_balance', { store_credit: 0, open_trade_ins: 1 });
    await command(db(), shop.owner, 'cancel_trade_in', shop.shopId, {
      branch_id: shop.branchId,
      trade_in_id: tradeIn.tradeInId,
      reason: 'غيّر رأيه',
    });
    const cashier = await addMember(db(), shop, 'cashier');
    await expectError(anonymize(cashier.caller), 'permission_denied', { perm: 'customers.privacy' });
    const done = await anonymize();

    const f = await file(shop, customerId);
    expect(f.customer).toMatchObject({
      name: null,
      phone: null,
      email: null,
      address: null,
      notes: null,
      anonymized_at: done.data.anonymized_at,
    });
    // The tax records stay as issued (article 66), and so does the consents' ledger, without its notes.
    expect(f.documents).toEqual([expect.objectContaining({ id: sale.data.document.id })]);
    await query(db(), shop.owner, 'get_document', shop.shopId, { document_id: sale.data.document.id });
    expect(f.consents).toHaveLength(2);
    expect(await count('select count(*)::int as n from app.customer_consents where customer_id = $1 and note is not null', [customerId])).toBe(0);
    expect(await count('select count(*)::int as n from app.parked_carts where customer_id = $1', [customerId])).toBe(0);
    // No one by that name or number any more, and the number is free.
    expect((await list(shop, { q: 'الحذف' })).items).toEqual([]);
    expect(await search(shop, 'الحذف', ['customer'])).toEqual([]);
    await customer(db(), shop, { phone: number });
    // Nothing more is done to them.
    await expectError(anonymize(), 'state_conflict', { entity: 'customer', state: 'anonymized' });
    await expectError(
      command(db(), shop.owner, 'update_customer', shop.shopId, { customer_id: customerId, version: 3, name: 'x' }),
      'state_conflict',
    );
    await expectError(
      sell(db(), shop, t, [{ variant_id: charger, qty: 1 }], { extra: { customer_id: customerId } }),
      'state_conflict',
      { entity: 'customer' },
    );
    await expectError(
      query(db(), shop.owner, 'price_cart', shop.shopId, {
        branch_id: shop.branchId,
        lines: [{ variant_id: charger, qty: 1 }],
        customer_id: customerId,
      }),
      'state_conflict',
    );
    // The audit trail says what was asked, never who.
    const trail = await db().sql<{ t: string }>(
      `select concat_ws(' ', summary, before::text, after::text) as t from app.audit_events where shop_id = $1`,
      [shop.shopId],
    );
    for (const secret of [name, number.slice(1), 'erase@example.com', 'عميل دائم', 'وافق في المعرض']) {
      expect(trail.some((r) => r.t.includes(secret)), secret).toBe(false);
    }
  });

  it('a customer with store credit is owed it first', async () => {
    const shop = await newShop(db());
    const charger = (await item(db(), shop, { price: 10000 })).variantIds[0] ?? '';
    await receive(db(), shop, [{ variant_id: charger, qty: 5, unit_cost: 1500 }]);
    const t = await till(db(), shop);
    const { customerId } = await customer(db(), shop);
    const sale = await sell(db(), shop, t, [{ variant_id: charger, qty: 1 }], { extra: { customer_id: customerId } });
    const [line = ''] = await lineIds(db(), sale.data.document.id);
    const ret = await createReturn(db(), shop, {
      document_id: sale.data.document.id,
      lines: [{ line_id: line, qty: 1, disposition: 'restock' }],
      refunds: [{ tender: 'store_credit', amount: 10000 }],
    });
    await expectError(
      command(db(), shop.owner, 'anonymize_customer', shop.shopId, { customer_id: customerId, reason: 'طلب صاحب البيانات' }),
      'customer_has_balance',
      { store_credit: 10000, open_trade_ins: 0 },
    );
    expect((await list(shop)).items).toEqual([expect.objectContaining({ id: customerId, store_credit: 10000 })]);
    expect((await file(shop, customerId)).store_credit).toEqual({
      balance: 10000,
      ledger: [expect.objectContaining({ delta: 10000, reason: 'refund', document_no: ret.data.credit_note.document_no })],
    });
  });

  it('a lapsed plan: the requests and the reads go on; nothing else is written', async () => {
    const shop = await newShop(db());
    const { customerId } = await customer(db(), shop, { name: 'عميل القراءة' });
    await setClock(db(), { frozenAt: plus(shop.trialEndsAt, 1000) });
    await expectError(customer(db(), shop), 'subscription_read_only', { command: 'create_customer' });
    await expectError(
      command(db(), shop.owner, 'update_customer', shop.shopId, { customer_id: customerId, version: 1, name: 'x' }),
      'subscription_read_only',
    );
    await expectError(
      command(db(), shop.owner, 'record_consent', shop.shopId, {
        customer_id: customerId,
        channel: 'sms',
        purpose: 'marketing',
        granted: false,
        evidence: 'link',
      }),
      'subscription_read_only',
    );
    expect((await list(shop)).items.map((c) => c.id)).toEqual([customerId]);
    expect((await file(shop, customerId)).customer.name).toBe('عميل القراءة');
    expect((await search(shop, 'القراءة')).map((r) => r.id)).toEqual([customerId]);
    await query(db(), shop.owner, 'export_customer_data', shop.shopId, { customer_id: customerId });
    await command(db(), shop.owner, 'anonymize_customer', shop.shopId, { customer_id: customerId, reason: 'طلب صاحب البيانات' });
    expect((await list(shop)).items).toEqual([]);
  });
});
