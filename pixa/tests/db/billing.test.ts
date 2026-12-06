// api.billing_apply (contracts M8): the payment provider's events, applied
// by PIXA's billing service as service_role. Invariants 4 and 5 for PIXA's
// own invoices.
import { describe, expect, it } from 'vitest';
import { billingEvent, DAY, expectError, newShop, pendingInvoice, plus, uuid, type Shop } from './fixtures.ts';
import { SERVICE, setupTestDb } from './harness.ts';

const db = setupTestDb();

interface InvoiceRow {
  status: string;
  series_no: number | null;
  invoice_no: string | null;
  issued: boolean;
  hashed: boolean;
  buyer: Record<string, unknown> | null;
  seller: Record<string, unknown> | null;
  qr_tlv: string | null;
}

async function invoiceRow(id: string): Promise<InvoiceRow | undefined> {
  const [row] = await db().sql<InvoiceRow & Record<string, unknown>>(
    `select status, series_no::int, invoice_no, issued_at is not null as issued, issued_hash is not null as hashed,
            buyer, seller, qr_tlv
       from app.subscription_invoices where id = $1`,
    [id],
  );
  return row;
}

async function credits(shop: Shop): Promise<number> {
  const [row] = await db().sql<{ n: number }>(
    'select coalesce(sum(delta), 0)::int as n from app.message_credit_ledger where shop_id = $1',
    [shop.shopId],
  );
  return row?.n ?? 0;
}

describe('billing_apply', () => {
  it('is for service_role only', async () => {
    const shop = await newShop(db());
    const invoice = await pendingInvoice(db(), shop);
    const params = {
      event_id: 'evt_member',
      provider: 'moyasar',
      type: 'payment_succeeded',
      shop_id: shop.shopId,
      invoice_id: invoice.id,
      amount: invoice.total,
      occurred_at: new Date().toISOString(),
    };
    await expectError(db().rpc('billing_apply', params, shop.owner), 'permission_denied');
    await expectError(db().rpc('billing_apply', params, { kind: 'anon' }), 'permission_denied');
    expect((await invoiceRow(invoice.id))?.status).toBe('pending');
  });

  it('a payment issues the invoice: the next number, the shop as buyer, the hash', async () => {
    const shop = await newShop(db());
    const [before] = await db().sql<{ n: number }>(
      `select next_no::int as n from private.platform_series where code = 'subscription_invoice'`,
    );
    const invoice = await pendingInvoice(db(), shop, { from: shop.trialEndsAt, to: plus(shop.trialEndsAt, 30 * DAY) });
    expect(invoice.total).toBe(17135);
    const res = await billingEvent(db(), shop, 'payment_succeeded', invoice);
    expect(res.data).toMatchObject({ applied: true, duplicate: false });
    const row = await invoiceRow(invoice.id);
    const n = before?.n ?? 0;
    expect(row).toMatchObject({
      status: 'paid',
      series_no: n,
      invoice_no: `PIXA-${String(n).padStart(6, '0')}`,
      issued: true,
      hashed: true,
      buyer: { trade_name: 'محل الاختبار' },
      seller: { name: 'PIXA', vat_number: null },
      // PIXA's VAT number is not final yet: no QR until it is.
      qr_tlv: null,
    });
    const [sub] = await db().sql<{ status: string; unit_price: number; locked_months: number; grace_days: number }>(
      `select status, unit_price::int,
              (extract(year from age(price_locked_until, current_period_start)) * 12
                + extract(month from age(price_locked_until, current_period_start)))::int as locked_months,
              extract(day from grace_ends_at - current_period_end)::int as grace_days
         from app.shop_subscription where shop_id = $1`,
      [shop.shopId],
    );
    expect(sub).toEqual({ status: 'active', unit_price: 14900, locked_months: 12, grace_days: 7 });
  });

  it('the same event twice changes nothing the second time', async () => {
    const shop = await newShop(db());
    const invoice = await pendingInvoice(db(), shop);
    const eventId = `evt_${uuid()}`;
    const first = await billingEvent(db(), shop, 'payment_succeeded', invoice, { event_id: eventId });
    const second = await billingEvent(db(), shop, 'payment_succeeded', invoice, { event_id: eventId });
    expect(first.data.applied).toBe(true);
    expect(second.data).toMatchObject({ applied: false, duplicate: true });
    const events = await db().sql('select 1 from app.billing_events where event_id = $1', [eventId]);
    expect(events).toHaveLength(1);
  });

  it('a second success for a paid invoice is recorded and not applied', async () => {
    const shop = await newShop(db());
    const invoice = await pendingInvoice(db(), shop);
    await billingEvent(db(), shop, 'payment_succeeded', invoice);
    const again = await billingEvent(db(), shop, 'payment_succeeded', invoice);
    expect(again.data).toMatchObject({ applied: false, duplicate: false });
  });

  it.each([
    ['another amount', { amount: 1 }, 'amount'],
    ['an unknown invoice', { invoice_id: '00000000-0000-4000-8000-000000000000' }, 'invoice'],
    ['an unknown shop', { shop_id: '00000000-0000-4000-8000-000000000000' }, 'shop'],
  ])('%s: billing_event_invalid', async (_label, override, reason) => {
    const shop = await newShop(db());
    const invoice = await pendingInvoice(db(), shop);
    await expectError(billingEvent(db(), shop, 'payment_succeeded', invoice, override), 'billing_event_invalid', { reason });
    expect((await invoiceRow(invoice.id))?.status).toBe('pending');
  });

  it("another shop's invoice: billing_event_invalid", async () => {
    const one = await newShop(db());
    const two = await newShop(db());
    const invoice = await pendingInvoice(db(), two);
    await expectError(billingEvent(db(), one, 'payment_succeeded', invoice), 'billing_event_invalid', { reason: 'invoice' });
  });

  it.each([
    [{ type: 'payment_refunded' }, 'type'],
    [{ provider: 'stripe' }, 'provider'],
    [{ occurred_at: 'yesterday' }, 'occurred_at'],
    [{ extra: 1 }, 'extra'],
  ])('rejects %j', async (override, field) => {
    const shop = await newShop(db());
    const invoice = await pendingInvoice(db(), shop);
    await expectError(billingEvent(db(), shop, 'payment_succeeded', invoice, override), 'validation_failed', { field });
  });

  it('a failed payment takes no number: the next paid invoice has the next one', async () => {
    const shop = await newShop(db());
    const failed = await pendingInvoice(db(), shop);
    const paid = await pendingInvoice(db(), shop);
    const [before] = await db().sql<{ n: number }>(
      `select next_no::int as n from private.platform_series where code = 'subscription_invoice'`,
    );
    await billingEvent(db(), shop, 'payment_failed', failed);
    await billingEvent(db(), shop, 'payment_succeeded', paid);
    expect((await invoiceRow(failed.id))?.status).toBe('failed');
    expect((await invoiceRow(paid.id))?.series_no).toBe(before?.n);
    // A failed invoice may still be paid later.
    await billingEvent(db(), shop, 'payment_succeeded', failed);
    expect((await invoiceRow(failed.id))?.series_no).toBe((before?.n ?? 0) + 1);
  });

  it('message credits: bought, then refunded down to what is left', async () => {
    const shop = await newShop(db());
    const invoice = await pendingInvoice(db(), shop, {
      purpose: 'message_credits',
      lines: [{ key: 'message_credits', quantity: 1, unit_price: 5000 }],
      credits: 200,
    });
    await billingEvent(db(), shop, 'payment_succeeded', invoice);
    expect(await credits(shop)).toBe(250);
    await db().sql(`insert into app.message_credit_ledger (shop_id, delta, reason) values ($1, -230, 'send')`, [shop.shopId]);
    const refund = await billingEvent(db(), shop, 'refunded', invoice);
    expect(refund.data.applied).toBe(true);
    expect(await credits(shop)).toBe(0);
    expect((await invoiceRow(invoice.id))?.status).toBe('refunded');
  });

  it('a saved card keeps only the brand and last 4 in view; the reference stays on the subscription', async () => {
    const shop = await newShop(db());
    const res = await billingEvent(db(), shop, 'card_saved', null, {
      card: { brand: 'mada', last4: '4242', token_ref: 'tok_secret_123' },
    });
    expect(res.data.applied).toBe(true);
    const [sub] = await db().sql<{ card_brand: string; card_last4: string; card_token_ref: string }>(
      'select card_brand, card_last4, card_token_ref from app.shop_subscription where shop_id = $1',
      [shop.shopId],
    );
    expect(sub).toEqual({ card_brand: 'mada', card_last4: '4242', card_token_ref: 'tok_secret_123' });
    const [event] = await db().sql<{ payload: { card: { token_ref: string } } }>(
      `select payload from app.billing_events where shop_id = $1 and type = 'card_saved'`,
      [shop.shopId],
    );
    expect(event?.payload.card.token_ref).toBe('[kept]');
    await expectError(
      billingEvent(db(), shop, 'card_saved', null, { card: { brand: 'mada', last4: '42', token_ref: 'x' } }),
      'validation_failed',
      { field: 'card.last4' },
    );
  });

  it('an issued invoice does not change (invariant 4)', async () => {
    const shop = await newShop(db());
    const invoice = await pendingInvoice(db(), shop);
    await billingEvent(db(), shop, 'payment_succeeded', invoice);
    await expect(db().sql('update app.subscription_invoices set total = total + 1 where id = $1', [invoice.id])).rejects.toMatchObject({
      message: 'document_immutable',
    });
    await expect(db().sql('delete from app.subscription_invoices where id = $1', [invoice.id])).rejects.toMatchObject({
      message: 'document_immutable',
    });
    await expect(db().sql(`update app.billing_events set applied = false where shop_id = $1`, [shop.shopId])).rejects.toMatchObject({
      message: 'document_immutable',
    });
  });

  it('the service may also renew add-ons on the invoice', async () => {
    const shop = await newShop(db());
    const invoice = await pendingInvoice(db(), shop, {
      purpose: 'addon',
      lines: [{ key: 'extra_branch', quantity: 2, unit_price: 9900 }],
    });
    await db().rpc('billing_apply', {
      event_id: `evt_${uuid()}`,
      provider: 'demo',
      type: 'payment_succeeded',
      shop_id: shop.shopId,
      invoice_id: invoice.id,
      amount: invoice.total,
      occurred_at: new Date().toISOString(),
    }, SERVICE);
    const [row] = await db().sql<{ status: string; quantity: number }>(
      `select status, quantity from app.shop_addons where shop_id = $1 and addon_key = 'extra_branch'`,
      [shop.shopId],
    );
    expect(row).toEqual({ status: 'active', quantity: 2 });
    const [quota] = await db().sql<{ q: number }>(`select private.quota($1, 'branches') as q`, [shop.shopId]);
    expect(quota?.q).toBe(3);
  });
});

describe('ZATCA QR (phase 1 TLV)', () => {
  it('matches the published example', async () => {
    const [row] = await db().sql<{ qr: string }>(
      `select private.zatca_qr_tlv('Salla', '1234567891', '2021-07-12T14:25:09Z', 10000, 1500) as qr`,
    );
    expect(row?.qr).toBe('AQVTYWxsYQIKMTIzNDU2Nzg5MQMUMjAyMS0wNy0xMlQxNDoyNTowOVoEBjEwMC4wMAUFMTUuMDA=');
  });

  it('counts bytes, not characters, for Arabic names', async () => {
    const [row] = await db().sql<{ qr: string }>(
      `select private.zatca_qr_tlv('محل', '310123456700003', '2027-01-01T00:00:00Z', 11500, 1500) as qr`,
    );
    const bytes = Buffer.from(row?.qr ?? '', 'base64');
    expect(bytes[0]).toBe(1);
    expect(bytes[1]).toBe(Buffer.byteLength('محل'));
    expect(bytes.subarray(2, 2 + 6).toString('utf8')).toBe('محل');
  });
});
