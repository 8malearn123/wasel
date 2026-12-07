-- Shops and access: shops, branches, issuing units, registers, counters,
-- roles, memberships, approvals, the audit log, attachments and settings
-- (docs/contracts.md 1.5, 1.6, 1.10, 1.14 and 2.3).
--
-- Every shop-owned row carries shop_id, and children reference their parents
-- by (id, shop_id): a row can never point into another shop (invariant 13).

create table app.shops (
  id uuid primary key default gen_random_uuid(),
  trade_name text not null check (char_length(trade_name) between 1 and 120),
  legal_name text check (char_length(legal_name) between 1 and 120),
  vat_registered boolean not null default false,
  vat_number text check (vat_number ~ '^3[0-9]{13}3$'),
  cr_number text check (cr_number ~ '^[0-9]{10}$'),
  address jsonb check (address is null or jsonb_typeof(address) = 'object'),
  phone text check (phone ~ '^\+9665[0-9]{8}$'),
  email text check (char_length(email) <= 254),
  logo_attachment_id uuid,
  timezone text not null default 'Asia/Riyadh',
  created_by uuid not null,
  created_at timestamptz not null default private.clock_now(),
  updated_at timestamptz not null default private.clock_now(),
  version int not null default 1 check (version >= 1),
  check (not vat_registered or vat_number is not null)
);

create table app.branches (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references app.shops (id),
  name text not null check (char_length(name) between 1 and 120),
  code text not null check (code ~ '^[A-Z][A-Z0-9]{1,5}$'),
  ordinal int not null check (ordinal >= 1),
  active boolean not null default true,
  address jsonb check (address is null or jsonb_typeof(address) = 'object'),
  created_at timestamptz not null default private.clock_now(),
  updated_at timestamptz not null default private.clock_now(),
  version int not null default 1 check (version >= 1),
  unique (shop_id, code),
  unique (shop_id, ordinal),
  unique (id, shop_id)
);

-- One per branch and one for the online store ('WEB'). Gapless numbering for
-- every tax document of the unit comes from this row (contracts 1.10).
create table app.issuing_units (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references app.shops (id),
  branch_id uuid unique,
  code text not null check (code ~ '^[A-Z][A-Z0-9]{1,5}$'),
  next_document_no bigint not null default 1 check (next_document_no >= 1),
  next_icv bigint not null default 1 check (next_icv >= 1),
  egs_status text not null default 'not_onboarded'
    check (egs_status in ('not_onboarded', 'onboarding', 'active', 'revoked', 'simulated')),
  created_at timestamptz not null default private.clock_now(),
  unique (shop_id, code),
  unique (id, shop_id),
  foreign key (branch_id, shop_id) references app.branches (id, shop_id),
  check ((branch_id is null) = (code = 'WEB'))
);

create table app.registers (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references app.shops (id),
  branch_id uuid not null,
  name text not null check (char_length(name) between 1 and 120),
  active boolean not null default true,
  created_at timestamptz not null default private.clock_now(),
  unique (branch_id, name),
  unique (id, shop_id),
  foreign key (branch_id, shop_id) references app.branches (id, shop_id)
);

-- Per-shop numbering of documents that are not tax documents (contracts 1.10).
create table app.doc_counters (
  shop_id uuid not null references app.shops (id),
  kind text not null check (kind in ('purchase_order', 'transfer', 'repair_ticket', 'stocktake')),
  prefix text not null check (prefix ~ '^[A-Z]{2,4}$'),
  next_no bigint not null default 1 check (next_no >= 1),
  primary key (shop_id, kind)
);

-- ---------------------------------------------------------------------------
-- Roles. The built-in ones are copied into every shop (key not null) and are
-- read-only; custom ones have key null. The owner role has no permission rows:
-- the owner has every permission.
-- ---------------------------------------------------------------------------
create table app.roles (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references app.shops (id),
  key text references private.system_roles (key),
  name text not null check (char_length(name) between 1 and 120),
  is_system boolean generated always as (key is not null) stored,
  version int not null default 1 check (version >= 1),
  created_at timestamptz not null default private.clock_now(),
  updated_at timestamptz not null default private.clock_now(),
  unique (shop_id, key),
  unique (id, shop_id)
);
create unique index roles_shop_name_key on app.roles (shop_id, lower(name));

create table app.role_permissions (
  role_id uuid not null,
  shop_id uuid not null,
  perm_key text not null references app.permissions (key),
  mode text not null check (mode in ('allow', 'approval')),
  limit_value bigint check (limit_value >= 0),
  primary key (role_id, perm_key),
  foreign key (role_id, shop_id) references app.roles (id, shop_id)
);

-- PIN: sha256(salt || pin) with a fresh 16-byte salt (contracts 1.6). The
-- hash and salt are not readable by any API role (column grants below).
create table app.memberships (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references app.shops (id),
  user_id uuid not null,
  role_id uuid not null,
  is_owner boolean not null default false,
  display_name text not null check (char_length(display_name) between 1 and 120),
  phone text check (phone ~ '^\+9665[0-9]{8}$'),
  all_branches boolean not null default false,
  active boolean not null default true,
  perm_version int not null default 1 check (perm_version >= 1),
  version int not null default 1 check (version >= 1),
  pin_hash bytea,
  pin_salt bytea,
  has_pin boolean generated always as (pin_hash is not null) stored,
  pin_failed_attempts int not null default 0 check (pin_failed_attempts >= 0),
  pin_locked_until timestamptz,
  last_active_at timestamptz,
  created_at timestamptz not null default private.clock_now(),
  updated_at timestamptz not null default private.clock_now(),
  unique (shop_id, user_id),
  unique (id, shop_id),
  foreign key (role_id, shop_id) references app.roles (id, shop_id),
  check ((pin_hash is null) = (pin_salt is null)),
  check (not is_owner or (active and all_branches))
);
-- One owner per shop (contracts 2.3).
create unique index memberships_one_owner on app.memberships (shop_id) where is_owner;
create index memberships_user on app.memberships (user_id);
create index memberships_role on app.memberships (role_id);
create index role_permissions_shop on app.role_permissions (shop_id);

create table app.membership_branches (
  membership_id uuid not null,
  shop_id uuid not null,
  branch_id uuid not null,
  primary key (membership_id, branch_id),
  foreign key (membership_id, shop_id) references app.memberships (id, shop_id),
  foreign key (branch_id, shop_id) references app.branches (id, shop_id)
);
create index membership_branches_shop on app.membership_branches (shop_id);

-- ---------------------------------------------------------------------------
-- Approvals and the audit log: append-only (contracts 1.14).
-- ---------------------------------------------------------------------------
create table app.approvals (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references app.shops (id),
  branch_id uuid,
  command text not null,
  perm_key text not null references app.permissions (key),
  requested_by uuid not null,
  approver_member_id uuid not null,
  requested_value bigint,
  limit_value bigint,
  reason text,
  before jsonb,
  after jsonb,
  entity_type text,
  entity_id uuid,
  idempotency_key uuid,
  created_at timestamptz not null default private.clock_now(),
  unique (id, shop_id),
  foreign key (requested_by, shop_id) references app.memberships (id, shop_id),
  foreign key (approver_member_id, shop_id) references app.memberships (id, shop_id),
  foreign key (branch_id, shop_id) references app.branches (id, shop_id)
);
create index approvals_shop on app.approvals (shop_id, created_at desc);

-- shop_id is null only for events outside any shop.
create table app.audit_events (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid references app.shops (id),
  branch_id uuid,
  actor_user_id uuid,
  actor_member_id uuid,
  command text not null,
  entity_type text,
  entity_id uuid,
  idempotency_key uuid,
  summary text,
  before jsonb,
  after jsonb,
  approval_ids uuid[] not null default '{}',
  at timestamptz not null default private.clock_now(),
  foreign key (branch_id, shop_id) references app.branches (id, shop_id),
  foreign key (actor_member_id, shop_id) references app.memberships (id, shop_id)
);
create index audit_events_shop_at on app.audit_events (shop_id, at desc);

-- ---------------------------------------------------------------------------
-- Attachments. There is no 'id_document' kind: ID images are never stored
-- (invariant 15). A file of a branch's document (a stock adjustment, a cash
-- movement; later a repair, a trade-in, an expense) carries the document's
-- branch, and only its members read it (contracts 2.3); a file of the
-- shop's (a product, a device, the logo) carries none. A file uploaded
-- before its document carries none until the command that files it.
-- ---------------------------------------------------------------------------
create table app.attachments (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references app.shops (id),
  branch_id uuid,
  kind text not null check (kind in ('photo', 'evidence', 'signature', 'document', 'logo')),
  entity_type text not null
    check (entity_type in (
      'product', 'unit', 'repair_ticket', 'trade_in', 'stock_adjustment', 'cash_movement', 'expense', 'shop')),
  entity_id uuid,
  storage_path text not null,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  mime text not null check (mime ~ '^[a-z]+/[a-z0-9.+-]+$'),
  bytes int not null check (bytes between 1 and 10485760),
  created_by uuid not null,
  created_at timestamptz not null default private.clock_now(),
  unique (id, shop_id),
  foreign key (branch_id, shop_id) references app.branches (id, shop_id),
  foreign key (created_by, shop_id) references app.memberships (id, shop_id),
  check (branch_id is null or (entity_id is not null and entity_type not in ('product', 'unit', 'shop'))),
  -- Inside the shop's own folder, in the form create_attachment checks
  -- (contracts 1.9), whatever command adds the row: the path reaches members
  -- (logo_url) and the storage API as it is.
  constraint attachments_path check (
    char_length(storage_path) <= 300
    and left(storage_path, 37) = shop_id::text || '/'
    and storage_path ~ '^[0-9a-f-]{36}(/[A-Za-z0-9][A-Za-z0-9._-]{0,127})+$'
    and strpos(storage_path, '..') = 0)
);
create index attachments_shop on app.attachments (shop_id, entity_type, entity_id);

alter table app.shops
  add foreign key (logo_attachment_id, id) references app.attachments (id, shop_id);

-- One row per section (contracts M0, update_settings).
create table app.shop_settings (
  shop_id uuid not null references app.shops (id),
  section text not null
    check (section in ('sales', 'shifts', 'returns', 'warranty', 'receipt', 'repairs', 'loyalty_display')),
  config jsonb not null check (jsonb_typeof(config) = 'object'),
  version int not null default 1 check (version >= 1),
  updated_at timestamptz not null default private.clock_now(),
  primary key (shop_id, section)
);

select private.make_append_only('app.approvals');
select private.make_append_only('app.audit_events');

-- ---------------------------------------------------------------------------
-- Who is calling: the JWT's subject, nothing else. The demo has no sign-in;
-- its personas are users of their own, and the PGlite adapter sends the
-- active one's id as the subject (db/pglite/demo.sql), so no request ever
-- acts as someone its claims do not name.
-- ---------------------------------------------------------------------------
create function private.uid() returns uuid
language sql stable set search_path = ''
as $$ select private.auth_uid() $$;

-- Shops where the caller has an active membership. Row level security uses it.
create function private.my_shop_ids() returns uuid[]
language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(m.shop_id), '{}'::uuid[])
    from app.memberships m
   where m.user_id = private.uid() and m.active
$$;

-- The caller's active memberships, for rows that name a member.
create function private.my_member_ids() returns uuid[]
language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(m.id), '{}'::uuid[])
    from app.memberships m
   where m.user_id = private.uid() and m.active
$$;

-- The branches whose documents the caller reads (contracts 2.3), across
-- their shops: every branch of a shop for an all-branches membership, else
-- the ones listed for it. Row level security of each module's documents
-- (receipts, stocktakes, sales, shifts...) checks
--   branch_id = any ((select private.my_branch_ids())::uuid[])
-- so a query sent without branch_id returns the member's branches only.
-- Lookups (the catalog, stock levels, devices) stay the shop's.
create function private.my_branch_ids() returns uuid[]
language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(b.id), '{}'::uuid[])
    from app.memberships m
    join app.branches b on b.shop_id = m.shop_id
   where m.user_id = private.uid()
     and m.active
     and (m.all_branches or exists (
       select 1 from app.membership_branches mb where mb.membership_id = m.id and mb.branch_id = b.id))
$$;

-- The caller holds the permission in the shop, in any mode (queries; commands
-- use private.require_perm). 'approval' is only on keys of commands that
-- take an approval (app.permissions.approvable), so seeing their rows in that
-- mode is intended: the command asks for the approval.
create function private.has_perm_in(p_shop uuid, p_perm text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
      from app.memberships m
     where m.shop_id = p_shop
       and m.user_id = private.uid()
       and m.active
       and (m.is_owner or exists (
         select 1 from app.role_permissions rp where rp.role_id = m.role_id and rp.perm_key = p_perm
       ))
  )
$$;

-- The shops where the caller holds the permission, computed once per query:
-- row level security writes `shop_id = any ((select private.shops_with_perm(…))::uuid[])`,
-- an init plan, instead of calling has_perm_in for every row.
create function private.shops_with_perm(p_perm text) returns uuid[]
language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(m.shop_id), '{}'::uuid[])
    from app.memberships m
   where m.user_id = private.uid()
     and m.active
     and (m.is_owner or exists (
       select 1 from app.role_permissions rp where rp.role_id = m.role_id and rp.perm_key = p_perm
     ))
$$;

-- A member's phone, for the member themselves and for team.manage (the
-- owner): the column is not readable by the API roles (contracts 1.14).
create function private.member_phone(p_member uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select m.phone
    from app.memberships m
   where m.id = p_member
     and (m.user_id = private.uid() or private.has_perm_in(m.shop_id, 'team.manage'))
$$;

-- ---------------------------------------------------------------------------
-- Row level security: a member reads the rows of the shops they belong to.
-- ---------------------------------------------------------------------------
alter table app.shops enable row level security;
alter table app.branches enable row level security;
alter table app.issuing_units enable row level security;
alter table app.registers enable row level security;
alter table app.doc_counters enable row level security;
alter table app.roles enable row level security;
alter table app.role_permissions enable row level security;
alter table app.memberships enable row level security;
alter table app.membership_branches enable row level security;
alter table app.approvals enable row level security;
alter table app.audit_events enable row level security;
alter table app.attachments enable row level security;
alter table app.shop_settings enable row level security;

create policy member_read on app.shops for select to authenticated
  using (id = any ((select private.my_shop_ids())::uuid[]));
create policy member_read on app.branches for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[]));
create policy member_read on app.issuing_units for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[]));
create policy member_read on app.registers for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[]));
create policy member_read on app.doc_counters for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[]));
create policy member_read on app.roles for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[]));
create policy member_read on app.role_permissions for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[]));
create policy member_read on app.memberships for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[]));
create policy member_read on app.membership_branches for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[]));
-- An approval: the two members it names, and those who may read the audit
-- log it belongs to.
create policy involved_read on app.approvals for select to authenticated
  using (
    shop_id = any ((select private.shops_with_perm('audit.view'))::uuid[])
    or requested_by = any ((select private.my_member_ids())::uuid[])
    or approver_member_id = any ((select private.my_member_ids())::uuid[])
  );
create policy member_read on app.attachments for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[])
         and (branch_id is null or branch_id = any ((select private.my_branch_ids())::uuid[])));
create policy member_read on app.shop_settings for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[]));
-- The audit log needs audit.view, and a branch's events are its members'
-- (2.3). Events of no branch (the shop's settings, its roles) are the shop's.
create policy auditor_read on app.audit_events for select to authenticated
  using (
    shop_id = any ((select private.shops_with_perm('audit.view'))::uuid[])
    and (branch_id is null or branch_id = any ((select private.my_branch_ids())::uuid[]))
  );

grant select on
  app.shops, app.branches, app.issuing_units, app.registers, app.doc_counters, app.roles,
  app.role_permissions, app.membership_branches, app.approvals, app.audit_events,
  app.attachments, app.shop_settings
to authenticated;
-- Not the PIN columns, and not phone: staff phones go through
-- private.member_phone.
grant select (
  id, shop_id, user_id, role_id, is_owner, display_name, all_branches, active,
  perm_version, version, has_pin, pin_locked_until, last_active_at, created_at, updated_at
) on app.memberships to authenticated;

grant execute on function
  private.uid(), private.my_shop_ids(), private.my_member_ids(), private.my_branch_ids(),
  private.has_perm_in(uuid, text), private.shops_with_perm(text), private.member_phone(uuid)
to authenticated;
