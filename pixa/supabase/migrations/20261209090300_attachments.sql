-- Attachments, with M3 (docs/contracts.md, create_attachment):
--
-- - A return's photos: files of a credit note (entity_type 'credit_note'),
--   uploaded before the return and linked by create_return (its
--   attachment_ids), which works in read-only mode (1.9), so they are
--   accepted then too. A trade-in's files are its device's photos and the
--   seller's signature: a document could be an image of an ID, which is
--   never kept (invariant 15).
-- - One row per stored file: a path names one file for good (a logo's is
--   <shop_id>/logo/<sha256>.png), so the same path is not recorded twice.
--   Saved again by whoever saved it, for the same entity, kind and content,
--   it is the same attachment (a retry with a new key); a file of the
--   shop's own entities (the logo, a product's or a device's photo) is
--   shared the same way by any member, since every member reads it anyway.
--   Anything else is attachment_path_taken: no member records another's
--   upload as theirs, nor one file for two documents.
--
-- api.create_attachment (20261206120500_m0_api.sql) is replaced whole, and
-- otherwise as before.

alter table app.attachments drop constraint attachments_entity_type_check;
alter table app.attachments add constraint attachments_entity_type_check check (entity_type in (
  'product', 'unit', 'repair_ticket', 'trade_in', 'stock_adjustment', 'cash_movement', 'expense', 'shop',
  'credit_note'));
alter table app.attachments add constraint attachments_path_unique unique (shop_id, storage_path);

insert into private.error_catalog (key, message_ar, hint_ar, message_en, hint_en, source) values
  ('attachment_path_taken', 'هذا الملف مسجل في مرفق آخر.', 'اختر ملفًا آخر، أو اطلب ممن رفعه أن يرفقه.',
   'This file is recorded in another attachment.', 'Choose another file, or ask whoever uploaded it to attach it.', 'db');

-- ---------------------------------------------------------------------------
-- api.create_attachment · command · idempotent. Permission and feature are
-- those of the entity the file belongs to. A branch's document takes files
-- from its branch's members only, and the file carries that branch (2.3).
-- ---------------------------------------------------------------------------
create or replace function api.create_attachment(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_entity_type text;
  v_kind text;
  v_entity_id uuid;
  v_path text;
  v_sha text;
  v_mime text;
  v_bytes bigint;
  v_branch uuid;
  v_member app.memberships;
  v_id uuid;
  a app.attachments;
begin
  ctx := private.begin_command('create_attachment', p);
  if ctx.replay is not null then return ctx.replay; end if;
  perform private.require_writable();
  v_entity_type := private.get_enum(p, 'entity_type', true, array[
    'product', 'unit', 'repair_ticket', 'trade_in', 'stock_adjustment', 'cash_movement', 'expense', 'shop',
    'credit_note']);
  if lower(coalesce(p ->> 'kind', '')) in (
    'id_document', 'id', 'id_card', 'id_image', 'identity', 'national_id', 'iqama', 'passport'
  ) then
    perform private.raise('id_image_forbidden');
  end if;
  v_kind := private.get_enum(p, 'kind', true, array['photo', 'evidence', 'signature', 'document', 'logo']);
  -- A trade-in's files are its device's photos and the seller's signature;
  -- a document could be an image of the seller's ID (invariant 15).
  if v_entity_type = 'trade_in' and v_kind not in ('photo', 'evidence', 'signature') then
    perform private.raise('id_image_forbidden', jsonb_build_object('field', 'kind'));
  end if;
  if v_entity_type = 'credit_note' and v_kind not in ('photo', 'evidence', 'signature') then
    perform private.invalid('kind', 'one_of', '["photo", "evidence", "signature"]'::jsonb);
  end if;
  -- In read-only mode only what the allowed commands need (contracts 1.9,
  -- D17): the customer's signature when a repair is handed over or closed,
  -- and a return's files (create_return).
  if private.shop_mode(ctx.shop_id) = 'read_only'
     and not (v_kind = 'signature' and v_entity_type = 'repair_ticket')
     and v_entity_type <> 'credit_note' then
    perform private.raise('subscription_read_only', jsonb_build_object('command', 'create_attachment'));
  end if;
  case v_entity_type
    when 'shop' then
      perform private.require_perm('shop.settings');
    when 'product', 'unit' then
      perform private.require_feature('inventory');
      perform private.require_perm('catalog.manage');
    when 'stock_adjustment' then
      perform private.require_feature('inventory');
      perform private.require_perm('inventory.adjust');
    when 'cash_movement' then
      -- The receipt of a paid-out (M2). shift.cash_move has a limit, checked
      -- by record_cash_movement on the amount; here any grant of it will do.
      perform private.require_feature('pos');
      perform private.require_any_perm(array['shift.cash_move']);
    when 'repair_ticket' then
      -- The handover signature serves deliver_repair and
      -- close_repair_unrepaired, which work after the add-on ends («تصفية»).
      if v_kind = 'signature' then
        perform private.require_feature_ever('repairs');
      else
        perform private.require_feature('repairs');
      end if;
      perform private.require_perm('repairs.intake');
    when 'trade_in' then
      perform private.require_feature('trade_in');
      perform private.require_perm('trade_in.create');
    when 'credit_note' then
      -- A return's files (M3), before the return: any grant of
      -- returns.create, since the return itself asks for the approval its
      -- grant needs; the add-on had once, as create_return.
      perform private.require_feature_ever('returns');
      perform private.require_any_perm(array['returns.create']);
    when 'expense' then
      perform private.require_feature('accounting');
      perform private.require_perm('expenses.manage');
  end case;

  perform private.check_fields(p, array['kind', 'entity_type', 'entity_id', 'storage_path', 'sha256', 'mime', 'bytes']);
  v_entity_id := private.get_uuid(p, 'entity_id', false);
  -- A path in the shop's own folder: <shop_id>/ then segments of letters,
  -- digits, '.', '_' and '-' that start with a letter or digit. No scheme,
  -- no '..', no backslash, no percent-encoding, no other shop's folder: the
  -- path is returned to members (logo_url) and handed to the storage API.
  v_path := private.get_text(p, 'storage_path', true, 300);
  if left(v_path, 37) is distinct from ctx.shop_id::text || '/'
     or v_path !~ '^[0-9a-f-]{36}(/[A-Za-z0-9][A-Za-z0-9._-]{0,127})+$'
     or strpos(v_path, '..') > 0 then
    perform private.invalid('storage_path', 'format');
  end if;
  v_sha := lower(private.get_text(p, 'sha256', true, 64));
  if v_sha !~ '^[0-9a-f]{64}$' then
    perform private.invalid('sha256', 'format');
  end if;
  v_mime := lower(private.get_text(p, 'mime', true, 100));
  if v_mime !~ '^[a-z]+/[a-z0-9.+-]+$' then
    perform private.invalid('mime', 'format');
  end if;
  v_bytes := private.get_int(p, 'bytes', true, 1, 10485760);

  -- The entity must be the shop's. Each module answers for its own entities
  -- (private.attachment_entity_exists); until it exists, none is the shop's.
  if v_entity_id is not null and not private.attachment_entity_exists(ctx.shop_id, v_entity_type, v_entity_id) then
    perform private.raise('not_found', jsonb_build_object('entity', v_entity_type, 'id', v_entity_id));
  end if;
  -- A branch's document: the caller works in its branch (branch_not_allowed).
  if v_entity_id is not null then
    v_branch := private.attachment_entity_branch(ctx.shop_id, v_entity_type, v_entity_id);
  end if;
  if v_branch is not null then
    select * into v_member from app.memberships m where m.id = ctx.member_id and m.shop_id = ctx.shop_id;
    perform private.check_branch(ctx.shop_id, v_branch, v_member, true);
  end if;

  -- One row per stored file. Two saves of one path at once: the second
  -- waits for the first's row, then reads it.
  select * into a from app.attachments x where x.shop_id = ctx.shop_id and x.storage_path = v_path;
  if not found then
    insert into app.attachments (shop_id, branch_id, kind, entity_type, entity_id, storage_path, sha256, mime, bytes, created_by)
    values (ctx.shop_id, v_branch, v_kind, v_entity_type, v_entity_id, v_path, v_sha, v_mime, v_bytes, ctx.member_id)
    on conflict (shop_id, storage_path) do nothing
    returning id into v_id;
    if v_id is null then
      select * into a from app.attachments x where x.shop_id = ctx.shop_id and x.storage_path = v_path;
    end if;
  end if;
  if v_id is null then
    if a.entity_type <> v_entity_type or a.entity_id is distinct from v_entity_id or a.kind <> v_kind
       or a.sha256 <> v_sha
       or (a.created_by <> ctx.member_id and v_entity_type not in ('shop', 'product', 'unit')) then
      perform private.raise('attachment_path_taken', jsonb_build_object('field', 'storage_path'));
    end if;
    v_id := a.id;
  end if;

  return private.finish_command(
    ctx,
    jsonb_build_object('attachment_id', v_id),
    jsonb_build_object(
      'entity_type', 'attachment', 'entity_id', v_id, 'summary', 'create_attachment',
      'after', jsonb_build_object('kind', v_kind, 'entity_type', v_entity_type, 'entity_id', v_entity_id,
                                  'mime', v_mime, 'bytes', v_bytes, 'existing', a.id is not null))
  );
end
$$;
