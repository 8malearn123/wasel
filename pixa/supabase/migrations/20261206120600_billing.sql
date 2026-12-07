-- PIXA's own billing: subscription invoices and the payment events that settle
-- them (docs/contracts.md 3.10 and M8, api.billing_apply). The commands that
-- create invoices (start_checkout, add_addon, buy_message_credits) come with
-- M8; this migration has what they and the demo need.

-- ---------------------------------------------------------------------------
-- ZATCA QR for simplified invoices (phase 1 TLV, also printed in phase 2):
-- 1 seller name, 2 VAT number, 3 time, 4 total with VAT, 5 VAT, base64.
-- ---------------------------------------------------------------------------
create function private.money_text(p_halalas bigint) returns text
language sql immutable set search_path = ''
as $$
  select case when p_halalas < 0 then '-' else '' end
      || (abs(p_halalas) / 100)::text || '.' || lpad((abs(p_halalas) % 100)::text, 2, '0')
$$;

create function private.tlv(p_tag int, p_value text) returns bytea
language plpgsql immutable set search_path = ''
as $$
declare
  v_bytes bytea := convert_to(coalesce(p_value, ''), 'UTF8');
begin
  if length(v_bytes) > 255 then
    raise exception using errcode = '22023', message = 'tlv value too long for tag ' || p_tag;
  end if;
  return set_byte('\x00'::bytea, 0, p_tag) || set_byte('\x00'::bytea, 0, length(v_bytes)) || v_bytes;
end
$$;

create function private.zatca_qr_tlv(
  p_seller_name text, p_vat_number text, p_at timestamptz, p_total bigint, p_vat bigint
) returns text
language sql stable set search_path = ''
as $$
  select replace(encode(
           private.tlv(1, p_seller_name)
        || private.tlv(2, p_vat_number)
        || private.tlv(3, to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
        || private.tlv(4, private.money_text(p_total))
        || private.tlv(5, private.money_text(p_vat)),
         'base64'), E'\n', '')
$$;

-- PIXA as the seller on its own invoices. The registration numbers are filled
-- in once the company's are final (phase 5); until then invoices carry no QR.
create function private.platform_seller() returns jsonb
language sql immutable set search_path = ''
as $$
  select jsonb_build_object(
    'name', 'PIXA',
    'legal_name', null,
    'vat_number', null,
    'cr_number', null,
    'address', null
  )
$$;

-- The buyer on a subscription invoice: the shop as it is when the invoice is
-- issued.
create function private.shop_buyer(p_shop uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'trade_name', s.trade_name, 'legal_name', s.legal_name, 'vat_number', s.vat_number,
    'cr_number', s.cr_number, 'address', s.address
  )
  from app.shops s
  where s.id = p_shop
$$;

-- ---------------------------------------------------------------------------
-- A pending subscription invoice. p_lines: [{ key, quantity, unit_price }],
-- prices before VAT (contracts 2.2). Priced by private.price_lines.
-- ---------------------------------------------------------------------------
create function private.create_subscription_invoice(
  p_shop uuid,
  p_purpose text,
  p_cycle text,
  p_period_from timestamptz,
  p_period_to timestamptz,
  p_lines jsonb,
  p_credits int default 0
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_priced jsonb;
  v_lines jsonb;
  v_id uuid;
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception using errcode = '22023', message = 'subscription invoice needs lines';
  end if;
  v_priced := private.price_lines(
    (select jsonb_agg(jsonb_build_object('unit_price', (l ->> 'unit_price')::bigint, 'qty', (l ->> 'quantity')::int)
                      order by o)
       from jsonb_array_elements(p_lines) with ordinality as x(l, o)),
    jsonb_build_object('prices_include_vat', false)
  );
  select jsonb_agg(jsonb_build_object(
           'key', l ->> 'key',
           'quantity', (l ->> 'quantity')::int,
           'unit_price', (l ->> 'unit_price')::bigint,
           'net', (v_priced -> 'lines' -> (o::int - 1) ->> 'net')::bigint,
           'vat', (v_priced -> 'lines' -> (o::int - 1) ->> 'vat')::bigint,
           'total', (v_priced -> 'lines' -> (o::int - 1) ->> 'total')::bigint
         ) order by o)
    into v_lines
    from jsonb_array_elements(p_lines) with ordinality as x(l, o);
  insert into app.subscription_invoices (
    shop_id, purpose, status, cycle, period_from, period_to, lines, net, vat, total, credits
  ) values (
    p_shop, p_purpose, 'pending', p_cycle, p_period_from, p_period_to, v_lines,
    (v_priced #>> '{totals,net_total}')::bigint,
    (v_priced #>> '{totals,vat_total}')::bigint,
    (v_priced #>> '{totals,total_with_vat}')::bigint,
    coalesce(p_credits, 0)
  )
  returning id into v_id;
  return v_id;
end
$$;

-- ---------------------------------------------------------------------------
-- The subscription as billing_apply reports it.
-- ---------------------------------------------------------------------------
create function private.subscription_summary(p_shop uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'status', private.effective_status(s.status, s.trial_ends_at, s.current_period_end, s.grace_ends_at,
                                       s.cancel_at_period_end, private.clock_now()),
    'current_period_end', s.current_period_end,
    'shop_mode', private.shop_mode(p_shop)
  )
  from app.shop_subscription s
  where s.shop_id = p_shop
$$;

-- ---------------------------------------------------------------------------
-- private.apply_billing_event: the body of api.billing_apply, also used by
-- the demo's simulated payments. A repeated (provider, event_id) of the same
-- shop and invoice changes nothing.
-- Lock order (contracts 1.11): the subscription row, the invoice, the add-on
-- rows, then the platform series last.
--
-- Events may arrive in any order (contracts 3.10):
-- - a payment never moves a period, its grace or an add-on's end backwards:
--   a late payment of an older invoice is recorded, and the newer period
--   stays;
-- - a refund of an invoice that is not paid yet is refused with
--   billing_event_early and not recorded, so the billing service sends it
--   again after the payment.
-- ---------------------------------------------------------------------------
create function private.apply_billing_event(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_event_id text;
  v_provider text;
  v_type text;
  v_shop uuid;
  v_invoice_id uuid;
  v_amount bigint;
  v_occurred_at timestamptz;
  v_card jsonb;
  v_sub app.shop_subscription;
  v_inv app.subscription_invoices;
  v_now timestamptz := private.clock_now();
  v_applied boolean := false;
  v_line jsonb;
  v_grace timestamptz;
  v_no record;
  v_seller jsonb;
  v_balance bigint;
  v_prev app.billing_events;
  v_newer boolean;
begin
  perform private.require_object(p, 'p');
  perform private.check_fields(p, array[
    'event_id', 'provider', 'type', 'shop_id', 'invoice_id', 'amount', 'occurred_at', 'card']);
  v_event_id := private.get_text(p, 'event_id', true, 200);
  v_provider := private.get_enum(p, 'provider', true, array['moyasar', 'demo']);
  v_type := private.get_enum(p, 'type', true, array['payment_succeeded', 'payment_failed', 'refunded', 'card_saved']);
  v_shop := private.get_uuid(p, 'shop_id', true);
  v_invoice_id := private.get_uuid(p, 'invoice_id', false);
  v_amount := private.get_int(p, 'amount', false, 0, null);
  v_occurred_at := private.get_ts(p, 'occurred_at', true);
  if v_type = 'card_saved' then
    v_card := private.require_object(p -> 'card', 'card');
    perform private.check_fields(v_card, array['brand', 'last4', 'token_ref'], 'card.');
    perform private.get_text(v_card, 'brand', true, 40, 'card.');
    if private.get_text(v_card, 'last4', true, 4, 'card.') !~ '^[0-9]{4}$' then
      perform private.invalid('card.last4', 'format');
    end if;
    perform private.get_text(v_card, 'token_ref', true, 200, 'card.');
  elsif p ? 'card' then
    perform private.invalid('card', 'unexpected');
  end if;
  if v_type <> 'card_saved' and v_invoice_id is null then
    perform private.invalid('invoice_id', 'required');
  end if;

  -- The shop, locked first.
  select * into v_sub from app.shop_subscription s where s.shop_id = v_shop for update;
  if not found then
    perform private.raise('billing_event_invalid', jsonb_build_object('reason', 'shop'));
  end if;

  -- A repeated event: no effect. The same id for another shop or invoice is
  -- not a repeat but a provider error.
  select * into v_prev from app.billing_events e where e.provider = v_provider and e.event_id = v_event_id;
  if found then
    if v_prev.shop_id = v_shop and v_prev.invoice_id is not distinct from v_invoice_id then
      return jsonb_build_object('applied', false, 'duplicate', true, 'subscription', private.subscription_summary(v_shop));
    end if;
    perform private.raise('billing_event_invalid', jsonb_build_object('reason', 'duplicate_event'));
  end if;

  if v_invoice_id is not null then
    select * into v_inv from app.subscription_invoices i
     where i.id = v_invoice_id and i.shop_id = v_shop
       for update;
    if not found then
      perform private.raise('billing_event_invalid', jsonb_build_object('reason', 'invoice'));
    end if;
    if v_amount is not null and v_amount <> v_inv.total then
      perform private.raise('billing_event_invalid', jsonb_build_object('reason', 'amount'));
    end if;
  end if;

  if v_type = 'payment_succeeded' and v_inv.status in ('pending', 'failed') then
    v_applied := true;
    -- The period the invoice pays for, if it is not older than the one the
    -- row already has. Grace is 7 days, none when the row is set to end with
    -- its period (contracts 1.9); it never moves back either.
    v_newer := v_inv.period_to is not null
               and (v_sub.current_period_end is null or v_inv.period_to >= v_sub.current_period_end);
    if v_inv.purpose in ('subscription', 'pay_past_due') and v_newer then
      v_grace := case when v_sub.cancel_at_period_end then v_inv.period_to else v_inv.period_to + interval '7 days' end;
      update app.shop_subscription s
         set status = 'active',
             cycle = coalesce(v_inv.cycle, s.cycle),
             current_period_start = v_inv.period_from,
             current_period_end = v_inv.period_to,
             grace_ends_at = greatest(s.grace_ends_at, v_grace),
             unit_price = case when s.price_locked_until is null or s.price_locked_until <= v_now
                               then (select (l ->> 'unit_price')::bigint from jsonb_array_elements(v_inv.lines) l
                                      where l ->> 'key' = 'base')
                               else s.unit_price end,
             price_locked_until = case when s.price_locked_until is null or s.price_locked_until <= v_now
                                       then v_inv.period_from + interval '12 months'
                                       else s.price_locked_until end,
             version = s.version + 1,
             updated_at = v_now
       where s.shop_id = v_shop;
    end if;
    if v_inv.purpose in ('subscription', 'pay_past_due', 'addon') and v_inv.period_to is not null then
      for v_line in
        select l from jsonb_array_elements(v_inv.lines) l
         where l ->> 'key' <> 'base'
         order by l ->> 'key'
      loop
        insert into app.shop_addons as sa (
          shop_id, addon_key, status, quantity, current_period_start, current_period_end, grace_ends_at,
          unit_price, price_locked_until
        ) values (
          v_shop, v_line ->> 'key', 'active', (v_line ->> 'quantity')::int, v_inv.period_from, v_inv.period_to,
          v_inv.period_to + interval '7 days', (v_line ->> 'unit_price')::bigint, v_inv.period_from + interval '12 months'
        )
        on conflict (shop_id, addon_key) do update
          set status = 'active',
              quantity = (v_line ->> 'quantity')::int,
              pending_quantity = null,
              current_period_start = v_inv.period_from,
              current_period_end = v_inv.period_to,
              grace_ends_at = greatest(sa.grace_ends_at,
                                       case when sa.cancel_at_period_end then v_inv.period_to
                                            else v_inv.period_to + interval '7 days' end),
              unit_price = case when sa.price_locked_until is null or sa.price_locked_until <= v_now
                                then (v_line ->> 'unit_price')::bigint else sa.unit_price end,
              price_locked_until = case when sa.price_locked_until is null or sa.price_locked_until <= v_now
                                        then v_inv.period_from + interval '12 months' else sa.price_locked_until end,
              version = sa.version + 1,
              updated_at = v_now
          -- A late payment of an older period leaves the add-on as it is.
          where sa.current_period_end is null or v_inv.period_to >= sa.current_period_end;
      end loop;
    end if;
    if v_inv.purpose = 'message_credits' and v_inv.credits > 0 then
      insert into app.message_credit_ledger (shop_id, delta, reason, invoice_id)
      values (v_shop, v_inv.credits, 'purchase', v_inv.id);
    end if;

    -- Issue: the number last (lock order), then the snapshot and its hash.
    select * into v_no from private.next_platform_no('subscription_invoice');
    v_seller := private.platform_seller();
    v_inv.status := 'paid';
    v_inv.series_no := v_no.series_no;
    v_inv.invoice_no := v_no.number;
    v_inv.issued_at := v_now;
    v_inv.seller := v_seller;
    v_inv.buyer := private.shop_buyer(v_shop);
    v_inv.qr_tlv := case when v_seller ->> 'vat_number' is not null then private.zatca_qr_tlv(
      coalesce(v_seller ->> 'legal_name', v_seller ->> 'name'), v_seller ->> 'vat_number', v_now, v_inv.total, v_inv.vat) end;
    v_inv.issued_hash := private.subscription_invoice_hash(v_inv);
    update app.subscription_invoices i
       set status = v_inv.status,
           series_no = v_inv.series_no,
           invoice_no = v_inv.invoice_no,
           issued_at = v_inv.issued_at,
           seller = v_inv.seller,
           buyer = v_inv.buyer,
           qr_tlv = v_inv.qr_tlv,
           issued_hash = v_inv.issued_hash
     where i.id = v_inv.id;

  elsif v_type = 'payment_failed' and v_inv.status = 'pending' then
    v_applied := true;
    update app.subscription_invoices i set status = 'failed', failed_at = v_now where i.id = v_inv.id;
    if v_inv.purpose in ('subscription', 'pay_past_due') and v_sub.status <> 'canceled' then
      -- Grace stays where the paid period put it; a shop that never paid has
      -- none (contracts 2.2, D19).
      update app.shop_subscription s
         set status = 'past_due', version = s.version + 1, updated_at = v_now
       where s.shop_id = v_shop;
    elsif v_inv.purpose = 'addon' then
      update app.shop_addons sa
         set status = 'past_due', version = sa.version + 1, updated_at = v_now
       where sa.shop_id = v_shop
         and sa.status <> 'canceled'
         and sa.addon_key in (select l ->> 'key' from jsonb_array_elements(v_inv.lines) l);
    end if;

  elsif v_type = 'refunded' and v_inv.status in ('pending', 'failed') then
    -- Its payment has not arrived yet: refuse without recording it, so the
    -- billing service sends it again after the payment.
    perform private.raise('billing_event_early', jsonb_build_object(
      'reason', 'refund_before_payment', 'invoice_id', v_inv.id, 'status', v_inv.status));

  elsif v_type = 'refunded' and v_inv.status = 'paid' then
    v_applied := true;
    update app.subscription_invoices i set status = 'refunded', refunded_at = v_now where i.id = v_inv.id;
    if v_inv.purpose = 'message_credits' and v_inv.credits > 0 then
      -- Take back what is left of the refunded credits; the balance never goes
      -- below zero.
      select coalesce(sum(l.delta), 0) into v_balance from app.message_credit_ledger l where l.shop_id = v_shop;
      if least(v_balance, v_inv.credits) > 0 then
        insert into app.message_credit_ledger (shop_id, delta, reason, invoice_id)
        values (v_shop, -least(v_balance, v_inv.credits)::int, 'refund', v_inv.id);
      end if;
    end if;

  elsif v_type = 'card_saved' then
    v_applied := true;
    update app.shop_subscription s
       set card_brand = v_card ->> 'brand',
           card_last4 = v_card ->> 'last4',
           card_token_ref = v_card ->> 'token_ref',
           version = s.version + 1,
           updated_at = v_now
     where s.shop_id = v_shop;
  end if;

  begin
    insert into app.billing_events (provider, event_id, type, shop_id, invoice_id, amount, occurred_at, payload, applied)
    values (v_provider, v_event_id, v_type, v_shop, v_invoice_id, v_amount, v_occurred_at,
            -- The card reference is kept on the subscription only.
            case when v_card is null then p else jsonb_set(p, '{card,token_ref}', '"[kept]"'::jsonb) end,
            v_applied);
  exception when unique_violation then
    -- The same event id, sent for another shop: a provider error.
    perform private.raise('billing_event_invalid', jsonb_build_object('reason', 'duplicate_event'));
  end;

  return jsonb_build_object(
    'applied', v_applied,
    'duplicate', false,
    'subscription', private.subscription_summary(v_shop)
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.billing_apply · service. Called by PIXA's billing service as
-- service_role, never by members. Its own idempotency is the event id.
-- ---------------------------------------------------------------------------
create function api.billing_apply(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
begin
  perform set_config('pixa.command', 'billing_apply', true);
  return private.ok(private.apply_billing_event(p));
end
$$;

grant execute on function api.billing_apply(jsonb) to service_role;
