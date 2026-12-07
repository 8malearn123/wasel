-- private.invariant_violations() (docs/contracts.md 1.15): one row per broken
-- invariant. The test suite runs it after every test; it must return nothing.
-- Each module adds the checks for its own tables (1.15, the last column) as
-- private.invariants_<module>(), and this runs them all.

create function private.invariant_violations()
returns table (invariant text, detail jsonb)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_fn text;
begin
  for v_fn in
    select p.proname from pg_proc p
     where p.pronamespace = 'private'::regnamespace and p.proname ~ '^invariants_[a-z0-9]+$'
     order by p.proname
  loop
    return query execute format('select x.invariant, x.detail from private.%I() x', v_fn);
  end loop;
end
$$;

-- M0's own.
create function private.invariants_m0()
returns table (invariant text, detail jsonb)
language sql stable security definer set search_path = ''
as $$
  -- 4. An issued platform invoice still has the hash it was issued with.
  select 'I4 issued subscription invoice changed', jsonb_build_object('invoice_id', i.id, 'invoice_no', i.invoice_no)
    from app.subscription_invoices i
   where i.status in ('paid', 'refunded')
     and i.issued_hash is distinct from private.subscription_invoice_hash(i)

  -- 5. PIXA's invoice series: 1..n with no gap, and the counter right after.
  union all
  select 'I5 platform series gap or duplicate', jsonb_build_object(
           'series', s.code, 'count', x.n, 'max', x.max_no, 'next_no', s.next_no)
    from private.platform_series s
    cross join lateral (
      select count(*) as n, count(distinct i.series_no) as d, coalesce(max(i.series_no), 0) as max_no,
             coalesce(min(i.series_no), 1) as min_no
        from app.subscription_invoices i
       where i.series_no is not null
    ) x
   where s.code = 'subscription_invoice'
     and (x.n <> x.max_no or x.d <> x.n or x.min_no <> 1 or s.next_no <> x.max_no + 1)

  -- 5. Every issuing unit's counters start at 1 and only grow (the documents
  -- themselves arrive with M2).
  union all
  select 'I5 issuing unit counter', jsonb_build_object('issuing_unit_id', u.id)
    from app.issuing_units u
   where u.next_document_no < 1 or u.next_icv < u.next_document_no

  -- 11. No more active branches than the plan and the extra branches allow.
  -- Quantities cannot go below use (addon_quantity_below_usage), so this
  -- holds whatever the clock says.
  union all
  select 'I11 active branches over quota', jsonb_build_object('shop_id', b.shop_id, 'active', count(*))
    from app.branches b
   where b.active
   group by b.shop_id
  having count(*) > 1 + coalesce((
    select sum(sa.quantity) from app.shop_addons sa
     where sa.shop_id = b.shop_id and sa.addon_key = 'extra_branch'), 0)

  -- Every shop has one owner: active, all branches, the owner role.
  union all
  select 'shop owner', jsonb_build_object('shop_id', s.id, 'owners', o.n)
    from app.shops s
    cross join lateral (
      select count(*) as n,
             count(*) filter (where m.active and m.all_branches and r.key = 'owner') as ok
        from app.memberships m
        join app.roles r on r.id = m.role_id
       where m.shop_id = s.id and m.is_owner
    ) o
   where o.n <> 1 or o.ok <> 1
  union all
  select 'owner role held by a non-owner', jsonb_build_object('member_id', m.id)
    from app.memberships m
    join app.roles r on r.id = m.role_id
   where r.key = 'owner' and not m.is_owner

  -- Every shop has what create_shop gives it.
  union all
  select 'shop setup', jsonb_build_object('shop_id', s.id, 'missing', m.missing)
    from app.shops s
    cross join lateral (
      select array_remove(array[
        case when not exists (select 1 from app.shop_subscription x where x.shop_id = s.id) then 'subscription' end,
        case when (select count(*) from app.shop_settings x where x.shop_id = s.id) <> 7 then 'settings' end,
        case when (select count(*) from app.doc_counters x where x.shop_id = s.id
                     and x.kind in ('purchase_order', 'transfer', 'repair_ticket', 'stocktake')) <> 4
             then 'doc_counters' end,
        case when not exists (select 1 from app.issuing_units u where u.shop_id = s.id and u.branch_id is null)
             then 'web_issuing_unit' end,
        case when exists (select 1 from app.branches b where b.shop_id = s.id
                           and not exists (select 1 from app.issuing_units u where u.branch_id = b.id))
             then 'branch_issuing_unit' end,
        case when (select count(*) from app.roles r where r.shop_id = s.id and r.key is not null) <> 5
             then 'system_roles' end
      ], null) as missing
    ) m
   where cardinality(m.missing) > 0

  -- 11. Built-in roles keep their catalog permissions; nobody but the owner
  -- holds an owner-only permission.
  union all
  select 'system role permissions changed', jsonb_build_object('role_id', r.id, 'key', r.key)
    from app.roles r
   where r.key is not null and r.key <> 'owner'
     and exists (
       (select g.perm_key, g.mode, g.limit_value from private.system_role_grants g where g.role_key = r.key
        except
        select rp.perm_key, rp.mode, rp.limit_value from app.role_permissions rp where rp.role_id = r.id)
       union all
       (select rp.perm_key, rp.mode, rp.limit_value from app.role_permissions rp where rp.role_id = r.id
        except
        select g.perm_key, g.mode, g.limit_value from private.system_role_grants g where g.role_key = r.key)
     )
  union all
  select 'owner-only permission granted', jsonb_build_object('role_id', rp.role_id, 'perm', rp.perm_key)
    from app.role_permissions rp
    join app.permissions x on x.key = rp.perm_key
   where x.owner_only
  union all
  select 'owner role has permission rows', jsonb_build_object('role_id', rp.role_id)
    from app.role_permissions rp
    join app.roles r on r.id = rp.role_id
   where r.key = 'owner'

  -- Message credits never go below zero (1.9).
  union all
  select 'message credits below zero', jsonb_build_object('shop_id', l.shop_id, 'balance', sum(l.delta))
    from app.message_credit_ledger l
   group by l.shop_id
  having sum(l.delta) < 0

  -- A stored command has its response and its audit event (1.4, 1.5). A row
  -- without a response would be a key claimed by a command that committed
  -- without finishing.
  union all
  select 'idempotency row without response', jsonb_build_object('command', i.command, 'key', i.key)
    from private.idempotency i
   where i.response is null
  union all
  select 'command without audit event', jsonb_build_object('command', i.command, 'key', i.key)
    from private.idempotency i
   where not exists (select 1 from app.audit_events a where a.idempotency_key = i.key and a.command = i.command)

  -- PINs: hashed with a salt, locked at most 15 minutes, counter below 5 (1.6).
  union all
  select 'pin state', jsonb_build_object('member_id', m.id)
    from app.memberships m
   where m.pin_failed_attempts >= 5
      or (m.pin_locked_until is not null and m.pin_hash is null)

  -- An approval names an approver other than the requester.
  union all
  select 'self approval', jsonb_build_object('approval_id', a.id)
    from app.approvals a
   where a.approver_member_id = a.requested_by

  -- 15. No ID images (the kind does not exist; this guards the check).
  union all
  select 'I15 id image stored', jsonb_build_object('attachment_id', a.id)
    from app.attachments a
   where a.kind not in ('photo', 'evidence', 'signature', 'document', 'logo')

  -- 13. A file of the shop's, or one not yet filed, carries no branch (2.3).
  union all
  select 'I13 attachment with a branch it has no document in', jsonb_build_object('attachment_id', a.id)
    from app.attachments a
   where a.branch_id is not null and (a.entity_id is null or a.entity_type in ('product', 'unit', 'shop'))
$$;
