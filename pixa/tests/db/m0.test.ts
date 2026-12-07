// M0: the frame, access and add-ons (docs/contracts.md section 4, M0).
import { describe, expect, it } from 'vitest';
import { addMember, billingEvent, command, expectError, newShop, pendingInvoice, plus, query, setClock, uuid, type Shop } from './fixtures.ts';
import { ANON, asUser, setupTestDb } from './harness.ts';

const db = setupTestDb();

const address = {
  building_no: '7284',
  street: 'شارع العليا العام',
  district: 'العليا',
  city: 'الرياض',
  postal_code: '12214',
  additional_no: '3125',
  short_address: 'raab7284',
};

describe('create_shop', () => {
  it('creates the shop, its branch, units, drawer, counters, settings, roles, owner and trial', async () => {
    const shop = await newShop(db(), {
      trade_name: 'النخبة للجوالات',
      legal_name: 'مؤسسة النخبة',
      vat_registered: true,
      vat_number: '310123456700003',
      cr_number: '1010123456',
      phone: '055 123 4567',
      address,
      branch: { name: 'فرع العليا', code: 'b02', address },
    });
    const [s] = await db().sql<Record<string, unknown>>(
      `select s.vat_number, s.phone, s.address, s.created_by,
              (select count(*)::int from app.branches b where b.shop_id = s.id) as branches,
              (select string_agg(u.code || ':' || u.egs_status, ',' order by u.code) from app.issuing_units u where u.shop_id = s.id) as units,
              (select count(*)::int from app.registers r where r.shop_id = s.id) as registers,
              (select string_agg(c.prefix, ',' order by c.prefix) from app.doc_counters c where c.shop_id = s.id) as counters,
              (select string_agg(x.section, ',' order by x.section) from app.shop_settings x where x.shop_id = s.id) as sections,
              (select string_agg(r.key, ',' order by r.key) from app.roles r where r.shop_id = s.id) as roles,
              (select count(*)::int from app.role_permissions rp where rp.shop_id = s.id) as grants,
              (select count(*)::int from private.system_role_grants) as catalog_grants,
              (select string_agg(a.addon_key || ':' || a.status, ',' order by a.addon_key) from app.shop_addons a where a.shop_id = s.id) as addons,
              (select sum(l.delta)::int from app.message_credit_ledger l where l.shop_id = s.id) as credits,
              (select x.status from app.shop_subscription x where x.shop_id = s.id) as status,
              (select x.trial_ends_at - x.created_at from app.shop_subscription x where x.shop_id = s.id)::text as trial
         from app.shops s where s.id = $1`,
      [shop.shopId],
    );
    expect(s).toMatchObject({
      vat_number: '310123456700003',
      phone: '+966551234567',
      address: { ...address, short_address: 'RAAB7284' },
      created_by: shop.ownerUserId,
      branches: 1,
      units: 'B02:not_onboarded,WEB:not_onboarded',
      registers: 1,
      counters: 'PO,RT,ST,TR',
      sections: 'loyalty_display,receipt,repairs,returns,sales,shifts,warranty',
      roles: 'accountant,cashier,manager,owner,technician',
      status: 'trialing',
      trial: '14 days',
      addons: 'accounting:trialing,loyalty_marketing:trialing,online_store:trialing,repairs:trialing',
      credits: 50,
    });
    expect(s?.grants).toBe(s?.catalog_grants);

    const [m] = await db().sql<{ is_owner: boolean; all_branches: boolean; display_name: string; role: string }>(
      `select m.is_owner, m.all_branches, m.display_name, r.key as role
         from app.memberships m join app.roles r on r.id = m.role_id where m.id = $1`,
      [shop.ownerMemberId],
    );
    expect(m).toEqual({ is_owner: true, all_branches: true, display_name: 'صاحب المحل', role: 'owner' });
  });

  it('defaults the branch code to B01', async () => {
    const shop = await newShop(db());
    const [u] = await db().sql<{ code: string }>('select code from app.branches where id = $1', [shop.branchId]);
    expect(u?.code).toBe('B01');
  });

  it.each([
    [{ vat_registered: true }, 'validation_failed', { field: 'vat_number', rule: 'required' }],
    [{ vat_number: '300000000000000' }, 'vat_number_invalid', undefined],
    [{ vat_number: '31234' }, 'vat_number_invalid', undefined],
    [{ cr_number: '12345' }, 'cr_number_invalid', undefined],
    [{ phone: '0123' }, 'phone_invalid', undefined],
    [{ address: { ...address, postal_code: '1221' } }, 'national_address_invalid', { field: 'address.postal_code' }],
    [{ address: { ...address, building_no: undefined } }, 'national_address_invalid', { field: 'address.building_no' }],
    [{ branch: { name: 'x', code: 'WEB' } }, 'branch_code_taken', undefined],
    [{ branch: { name: 'x', code: '1AB' } }, 'validation_failed', { field: 'branch.code' }],
    [{ branch: undefined }, 'validation_failed', { field: 'branch', rule: 'required' }],
    [{ trade_name: '' }, 'validation_failed', { field: 'trade_name' }],
    [{ colour: 'red' }, 'validation_failed', { field: 'colour', rule: 'unknown_field' }],
    [{ shop_id: uuid() }, 'validation_failed', { field: 'shop_id', rule: 'unexpected' }],
  ])('rejects %j with %s', async (override, key, details) => {
    const params = JSON.parse(
      JSON.stringify({
        idempotency_key: uuid(),
        trade_name: 'محل',
        vat_registered: false,
        branch: { name: 'الرئيسي' },
        ...override,
      }),
    ) as Record<string, never>;
    await expectError(db().rpc('create_shop', params, asUser(uuid())), key, details);
  });

  it('needs a signed-in user', async () => {
    await expectError(
      db().rpc('create_shop', { idempotency_key: uuid(), trade_name: 'x', vat_registered: false, branch: { name: 'x' } }, { kind: 'anon' }),
      'permission_denied',
    );
  });

  it('a user owns at most 3 shops without a successful payment; trial credits go to the first only (D28)', async () => {
    const userId = uuid();
    const user = asUser(userId, 'مالك');
    const create = (n: number) =>
      db().rpc<{ shop_id: string }>(
        'create_shop',
        { idempotency_key: uuid(), trade_name: `محل ${n}`, vat_registered: false, branch: { name: 'الرئيسي' } },
        user,
      );
    const first = await create(1);
    await create(2);
    // Membership in someone else's shop does not count.
    const other = await newShop(db());
    await db().sql(
      `insert into app.memberships (shop_id, user_id, role_id, display_name, all_branches)
       select $1, $2, r.id, 'مالك', true from app.roles r where r.shop_id = $1 and r.key = 'manager'`,
      [other.shopId, userId],
    );
    await create(3);
    await expectError(create(4), 'quota_exceeded', { quota: 'unpaid_shops', limit: 3 });
    const credits = await db().sql<{ name: string; credits: number }>(
      `select s.trade_name as name, coalesce((select sum(l.delta)::int from app.message_credit_ledger l where l.shop_id = s.id), 0) as credits
         from app.shops s join app.memberships m on m.shop_id = s.id and m.is_owner
        where m.user_id = $1 order by s.trade_name`,
      [userId],
    );
    expect(credits).toEqual([
      { name: 'محل 1', credits: 50 },
      { name: 'محل 2', credits: 0 },
      { name: 'محل 3', credits: 0 },
    ]);
    // A paid invoice on one of them frees a place.
    const paidShop = { shopId: first.data.shop_id } as Shop;
    await billingEvent(db(), paidShop, 'payment_succeeded', await pendingInvoice(db(), paidShop));
    expect((await create(4)).data.shop_id).toBeTruthy();
    await expectError(create(5), 'quota_exceeded', { quota: 'unpaid_shops' });
  });
});

describe('update_shop_profile', () => {
  it('changes the profile, bumps the version and reports what is missing', async () => {
    const shop = await newShop(db());
    const res = await command<{ shop: Record<string, unknown>; version: number }>(db(), shop.owner, 'update_shop_profile', shop.shopId, {
      version: 1,
      legal_name: 'مؤسسة الاختبار',
      email: 'Shop@Example.com',
      address,
    });
    expect(res.data.version).toBe(2);
    expect(res.data.shop).toMatchObject({
      legal_name: 'مؤسسة الاختبار',
      email: 'shop@example.com',
      complete: false,
      missing: ['cr_number'],
      version: 2,
    });
    await expectError(
      command(db(), shop.owner, 'update_shop_profile', shop.shopId, { version: 1, trade_name: 'قديم' }),
      'version_conflict',
    );
  });

  it('a new VAT number sends the issuing units back to not_onboarded', async () => {
    const shop = await newShop(db());
    await db().sql(`update app.issuing_units set egs_status = 'active' where shop_id = $1`, [shop.shopId]);
    await command(db(), shop.owner, 'update_shop_profile', shop.shopId, {
      version: 1,
      vat_registered: true,
      vat_number: '311111111100003',
    });
    const rows = await db().sql<{ egs_status: string }>('select egs_status from app.issuing_units where shop_id = $1', [shop.shopId]);
    expect(rows.map((r) => r.egs_status)).toEqual(['not_onboarded', 'not_onboarded']);
  });

  it('takes a logo from the shop’s own attachments only', async () => {
    const shop = await newShop(db());
    const other = await newShop(db());
    const logo = await command<{ attachment_id: string }>(db(), other.owner, 'create_attachment', other.shopId, {
      kind: 'logo',
      entity_type: 'shop',
      storage_path: `${other.shopId}/logos/a.png`,
      sha256: 'a'.repeat(64),
      mime: 'image/png',
      bytes: 1000,
    });
    await expectError(
      command(db(), shop.owner, 'update_shop_profile', shop.shopId, { version: 1, logo_attachment_id: logo.data.attachment_id }),
      'not_found',
      { entity: 'attachment' },
    );
  });

  it('needs shop.settings', async () => {
    const shop = await newShop(db());
    const cashier = await addMember(db(), shop, 'cashier');
    await expectError(
      command(db(), cashier.caller, 'update_shop_profile', shop.shopId, { version: 1, trade_name: 'x' }),
      'permission_denied',
      { perm: 'shop.settings' },
    );
  });
});

describe('update_settings', () => {
  it('merges the values, validates each field and bumps terms_version with the terms', async () => {
    const shop = await newShop(db());
    const res = await command<{ values: Record<string, unknown>; version: number }>(db(), shop.owner, 'update_settings', shop.shopId, {
      section: 'repairs',
      version: 1,
      values: { terms_text: 'الضمان 3 أشهر', abandon_notice_days: 45 },
    });
    expect(res.data.version).toBe(2);
    expect(res.data.values).toMatchObject({ terms_text: 'الضمان 3 أشهر', terms_version: 2, abandon_notice_days: 45 });
    expect((res.data.values.intake_checklist as string[]).length).toBeGreaterThan(0);

    const shifts = await command<{ values: Record<string, unknown> }>(db(), shop.owner, 'update_settings', shop.shopId, {
      section: 'shifts',
      version: 1,
      values: { float_policy: 'empty' },
    });
    expect(shifts.data.values).toEqual({ shift_variance_tolerance: 0, float_policy: 'empty' });
  });

  it.each([
    ['sales', { prices_include_vat: 'yes' }, { field: 'values.prices_include_vat' }],
    ['returns', { return_window_days: 400 }, { field: 'values.return_window_days', rule: 'max' }],
    ['receipt', { paper: 'a5' }, { field: 'values.paper' }],
    ['repairs', { terms_version: 9 }, { field: 'values.terms_version', rule: 'read_only' }],
    ['warranty', { lifetime: true }, { field: 'values.lifetime', rule: 'unknown_field' }],
  ])('%s rejects %j', async (section, values, details) => {
    const shop = await newShop(db());
    await expectError(
      command(db(), shop.owner, 'update_settings', shop.shopId, { section, version: 1, values }),
      'validation_failed',
      details,
    );
  });

  it('version_conflict on a stale version', async () => {
    const shop = await newShop(db());
    await command(db(), shop.owner, 'update_settings', shop.shopId, { section: 'sales', version: 1, values: {} });
    await expectError(
      command(db(), shop.owner, 'update_settings', shop.shopId, { section: 'sales', version: 1, values: {} }),
      'version_conflict',
    );
  });
});

describe('roles', () => {
  it('approval mode only on the keys a command asks an approval for (2.3)', async () => {
    const shop = await newShop(db());
    for (const key of ['pos.sell', 'reports.view', 'customers.manage']) {
      await expectError(
        command(db(), shop.owner, 'create_role', shop.shopId, { name: `دور ${key}`, permissions: [{ key, mode: 'approval' }] }),
        'validation_failed',
        { field: 'permissions[0].mode', rule: 'not_supported' },
      );
    }
    const ok = await command<{ role_id: string }>(db(), shop.owner, 'create_role', shop.shopId, {
      name: 'بموافقة',
      permissions: [
        { key: 'returns.create', mode: 'approval' },
        { key: 'pos.discount', mode: 'approval', limit: 0 },
      ],
    });
    expect(ok.data.role_id).toBeTruthy();
  });

  it('creates a role from a copy, overriding keys, and lists it with the built-in ones', async () => {
    const shop = await newShop(db());
    const [cashierRole] = await db().sql<{ id: string }>(`select id from app.roles where shop_id = $1 and key = 'cashier'`, [shop.shopId]);
    const created = await command<{ role_id: string }>(db(), shop.owner, 'create_role', shop.shopId, {
      name: 'مشرف مبيعات',
      copy_from_role_id: cashierRole?.id ?? null,
      permissions: [
        { key: 'pos.discount', mode: 'allow', limit: 1500 },
        { key: 'reports.view', mode: 'allow' },
      ],
    });
    const list = await query<{
      roles: { id: string; key: string | null; name: string; is_system: boolean; version: number; permissions: { key: string; mode: string; limit: number | null }[] }[];
    }>(db(), shop.owner, 'list_roles', shop.shopId);
    expect(list.data.roles.map((r) => r.name)).toEqual(['مدير', 'كاشير', 'فني', 'محاسب', 'مشرف مبيعات']);
    expect(list.data.roles.map((r) => r.key)).toEqual(['manager', 'cashier', 'technician', 'accountant', null]);
    const role = list.data.roles.find((r) => r.id === created.data.role_id);
    expect(role).toMatchObject({ is_system: false, version: 1 });
    expect(role?.permissions).toContainEqual({ key: 'pos.discount', mode: 'allow', limit: 1500 });
    expect(role?.permissions).toContainEqual({ key: 'reports.view', mode: 'allow', limit: null });
    expect(role?.permissions).toContainEqual({ key: 'inventory.receive', mode: 'approval', limit: null });
  });

  it.each([
    [{ name: 'كاشير', permissions: [] }, 'role_name_taken'],
    [{ name: 'جديد', permissions: [{ key: 'billing.manage', mode: 'allow' }] }, 'role_permission_forbidden'],
    [{ name: 'جديد', permissions: [{ key: 'pos.sell', mode: 'allow', limit: 5 }] }, 'validation_failed'],
    [{ name: 'جديد', permissions: [{ key: 'pos.fly', mode: 'allow' }] }, 'validation_failed'],
    [{ name: 'جديد', permissions: [{ key: 'pos.sell', mode: 'allow' }, { key: 'pos.sell', mode: 'approval' }] }, 'validation_failed'],
  ])('create_role rejects %j with %s', async (params, key) => {
    const shop = await newShop(db());
    await expectError(command(db(), shop.owner, 'create_role', shop.shopId, params), key);
  });

  it('update_role replaces the permissions and bumps perm_version of its members', async () => {
    const shop = await newShop(db());
    const created = await command<{ role_id: string }>(db(), shop.owner, 'create_role', shop.shopId, {
      name: 'مساعد',
      permissions: [{ key: 'pos.sell', mode: 'allow' }],
    });
    const roleId = created.data.role_id;
    const member = await addMember(db(), shop, 'cashier');
    await db().sql('update app.memberships set role_id = $1 where id = $2', [roleId, member.memberId]);
    const res = await command<{ version: number; affected_members: number }>(db(), shop.owner, 'update_role', shop.shopId, {
      role_id: roleId,
      version: 1,
      name: 'مساعد مبيعات',
      permissions: [{ key: 'customers.view', mode: 'allow' }],
    });
    expect(res.data).toEqual({ role_id: roleId, version: 2, affected_members: 1 });
    const [m] = await db().sql<{ perm_version: number }>('select perm_version from app.memberships where id = $1', [member.memberId]);
    expect(m?.perm_version).toBe(2);
    const perms = await db().sql<{ perm_key: string }>('select perm_key from app.role_permissions where role_id = $1', [roleId]);
    expect(perms).toEqual([{ perm_key: 'customers.view' }]);
    await expectError(command(db(), shop.owner, 'delete_role', shop.shopId, { role_id: roleId }), 'role_in_use', { count: 1 });
  });

  it('built-in roles are read-only', async () => {
    const shop = await newShop(db());
    const [role] = await db().sql<{ id: string }>(`select id from app.roles where shop_id = $1 and key = 'manager'`, [shop.shopId]);
    await expectError(
      command(db(), shop.owner, 'update_role', shop.shopId, { role_id: role?.id ?? null, version: 1, name: 'x' }),
      'system_role_readonly',
    );
    await expectError(command(db(), shop.owner, 'delete_role', shop.shopId, { role_id: role?.id ?? null }), 'system_role_readonly');
  });

  it('delete_role removes an unused custom role', async () => {
    const shop = await newShop(db());
    const created = await command<{ role_id: string }>(db(), shop.owner, 'create_role', shop.shopId, { name: 'مؤقت', permissions: [] });
    expect((await command(db(), shop.owner, 'delete_role', shop.shopId, { role_id: created.data.role_id })).data).toEqual({ deleted: true });
    expect(await db().sql('select 1 from app.roles where id = $1', [created.data.role_id])).toEqual([]);
  });

  it('roles.manage is the owner’s alone; the manager may list roles through team.manage only if granted', async () => {
    const shop = await newShop(db());
    const manager = await addMember(db(), shop, 'manager');
    await expectError(command(db(), manager.caller, 'create_role', shop.shopId, { name: 'x', permissions: [] }), 'permission_denied', {
      perm: 'roles.manage',
    });
    await expectError(query(db(), manager.caller, 'list_roles', shop.shopId), 'permission_denied');
  });
});

describe('create_attachment', () => {
  it.each(['id_document', 'national_id', 'IQAMA', 'passport'])('refuses the ID kind %s', async (kind) => {
    const shop = await newShop(db());
    await expectError(
      command(db(), shop.owner, 'create_attachment', shop.shopId, {
        kind,
        entity_type: 'shop',
        storage_path: `${shop.shopId}/y.png`,
        sha256: 'b'.repeat(64),
        mime: 'image/png',
        bytes: 10,
      }),
      'id_image_forbidden',
    );
  });

  it('checks the entity’s feature and permission, and the size', async () => {
    const shop = await newShop(db());
    const tech = await addMember(db(), shop, 'technician');
    const base = { storage_path: `${shop.shopId}/y.png`, sha256: 'c'.repeat(64), mime: 'image/png', bytes: 10 };
    await expectError(
      command(db(), tech.caller, 'create_attachment', shop.shopId, { ...base, kind: 'photo', entity_type: 'expense' }),
      'permission_denied',
    );
    await expectError(
      command(db(), shop.owner, 'create_attachment', shop.shopId, { ...base, kind: 'photo', entity_type: 'shop', bytes: 10485761 }),
      'validation_failed',
      { field: 'bytes', rule: 'max' },
    );
    await expectError(
      command(db(), shop.owner, 'create_attachment', shop.shopId, { ...base, kind: 'photo', entity_type: 'unit', entity_id: uuid() }),
      'not_found',
    );
  });

  it('the storage path is in the shop’s own folder, in plain segments', async () => {
    const shop = await newShop(db());
    const other = await newShop(db());
    const attach = (storage_path: string) =>
      command(db(), shop.owner, 'create_attachment', shop.shopId, {
        kind: 'logo',
        entity_type: 'shop',
        storage_path,
        sha256: 'e'.repeat(64),
        mime: 'image/png',
        bytes: 10,
      });
    const own = `${shop.shopId}/logos/2026_12-a.v2.png`;
    expect((await attach(own)).data).toMatchObject({ attachment_id: expect.any(String) as unknown });
    for (const bad of [
      `${other.shopId}/logo.png`,
      `logos/${shop.shopId}.png`,
      `${shop.shopId}`,
      `${shop.shopId}/`,
      `${shop.shopId}//logo.png`,
      `${shop.shopId}/../${other.shopId}/logo.png`,
      `${shop.shopId}/.hidden`,
      `${shop.shopId}/a..b.png`,
      `${shop.shopId}/a%2e%2e/logo.png`,
      `${shop.shopId}/a\\logo.png`,
      `${shop.shopId}/https:/evil/logo.png`,
      `${shop.shopId}/شعار.png`,
      `${shop.shopId.toUpperCase()}/logo.png`,
      `/${shop.shopId}/logo.png`,
      `${shop.shopId}/${'a'.repeat(128)}.png`,
      `${shop.shopId}/${'a/'.repeat(140)}b`,
    ]) {
      await expectError(attach(bad), 'validation_failed', { field: 'storage_path' });
    }

    // The table holds the same rule, for any later command that adds attachments.
    const insert = (path: string) =>
      db().sql(
        `insert into app.attachments (shop_id, kind, entity_type, storage_path, sha256, mime, bytes, created_by)
         values ($1, 'logo', 'shop', $2, $3, 'image/png', 10, $4)`,
        [shop.shopId, path, 'e'.repeat(64), shop.ownerMemberId],
      );
    for (const bad of [`${other.shopId}/logo.png`, `${shop.shopId}/a..b.png`, `${shop.shopId}//logo.png`]) {
      await expect(insert(bad), bad).rejects.toMatchObject({ code: '23514' });
    }
    await insert(`${shop.shopId}/logos/direct.png`);
  });

  it('in read-only mode only a repair handover signature (1.9, D17)', async () => {
    const shop = await newShop(db());
    await setClock(db(), { frozenAt: plus(shop.trialEndsAt, 1000) });
    const attach = (kind: string, entity_type: string) =>
      command(db(), shop.owner, 'create_attachment', shop.shopId, {
        kind,
        entity_type,
        storage_path: `${shop.shopId}/signatures/s.png`,
        sha256: 'f'.repeat(64),
        mime: 'image/png',
        bytes: 10,
      });
    expect((await attach('signature', 'repair_ticket')).data).toMatchObject({ attachment_id: expect.any(String) as unknown });
    for (const [kind, entity] of [
      ['photo', 'repair_ticket'],
      ['signature', 'shop'],
      ['logo', 'shop'],
      ['evidence', 'stock_adjustment'],
    ] as const) {
      await expectError(attach(kind, entity), 'subscription_read_only', { command: 'create_attachment' });
    }
  });
});

describe('get_session', () => {
  it('lists memberships and the active shop with permissions, features and branches', async () => {
    const shop = await newShop(db());
    const cashier = await addMember(db(), shop, 'cashier', { name: 'فهد' });
    const res = await db().rpc<{
      user: { id: string; name: string };
      memberships: { shop_id: string; role: string; branch_ids: string[] | 'all' }[];
      active: {
        shop_id: string;
        member_id: string;
        shop_mode: string;
        permissions: { key: string; mode: string; limit: number | null }[];
        features: { key: string; entitled: boolean; addon_key: string | null; state: string }[];
        branches: { id: string; code: string; operable: boolean }[];
      };
    }>('get_session', {}, cashier.caller);
    expect(res.data.user).toMatchObject({ id: cashier.userId, name: 'فهد' });
    expect(res.data.memberships).toEqual([{ shop_id: shop.shopId, shop_name: 'محل الاختبار', role: 'cashier', branch_ids: [shop.branchId] }]);
    expect(res.data.active).toMatchObject({ shop_id: shop.shopId, member_id: cashier.memberId, shop_mode: 'full' });
    expect(res.data.active.permissions).toContainEqual({ key: 'pos.discount', mode: 'allow', limit: 500 });
    expect(res.data.active.permissions.map((p) => p.key)).not.toContain('billing.manage');
    expect(res.data.active.features).toContainEqual({ key: 'repairs', entitled: true, addon_key: 'repairs', state: 'trialing' });
    expect(res.data.active.features).toContainEqual({ key: 'pos', entitled: true, addon_key: null, state: 'base' });
    expect(res.data.active.features).toContainEqual({ key: 'transfers', entitled: false, addon_key: 'extra_branch', state: 'none' });
    expect(res.data.active.branches).toEqual([{ id: shop.branchId, name: 'الفرع الرئيسي', code: 'B01', operable: true }]);
    expect(Object.keys(res.data).sort()).toEqual(['active', 'memberships', 'user']);
  });

  it('without a membership: the user and no active shop', async () => {
    const res = await db().rpc<{ memberships: unknown[]; active: unknown }>('get_session', {}, asUser(uuid()));
    expect(res.data.memberships).toEqual([]);
    expect(res.data.active).toBeNull();
  });

  it('refuses a shop the user is not a member of', async () => {
    const shop = await newShop(db());
    await expectError(db().rpc('get_session', { shop_id: shop.shopId }, asUser(uuid())), 'shop_not_member');
  });
});

describe('get_clock (contracts 1.8)', () => {
  interface Clock {
    offset_ms: number;
    frozen_at: string | null;
  }

  it('is the device clock outside the demo: no offset, not frozen', async () => {
    const res = await db().rpc<Clock>('get_clock', {}, asUser(uuid()));
    expect(res.data).toEqual({ offset_ms: 0, frozen_at: null });
  });

  it('gives the offset the clock runs at', async () => {
    await setClock(db(), { offset: '2 days 3 hours' });
    const res = await db().rpc<Clock>('get_clock', {}, asUser(uuid()));
    expect(res.data).toEqual({ offset_ms: (2 * 24 + 3) * 3_600_000, frozen_at: null });
    // What the app computes is the database's now, give or take the call.
    expect(Math.abs(Date.now() + res.data.offset_ms - Date.parse(res.meta.server_time))).toBeLessThan(5_000);
  });

  it('gives the moment a frozen clock stands at, with its offset', async () => {
    await setClock(db(), { frozenAt: '2027-03-01T09:30:00Z' });
    const res = await db().rpc<Clock>('get_clock', {}, asUser(uuid()));
    expect(res.data.offset_ms).toBe(0);
    expect(Date.parse(res.data.frozen_at ?? '')).toBe(Date.parse('2027-03-01T09:30:00Z'));
    expect(res.data.frozen_at).toMatch(/[+-]\d\d:\d\d$|Z$/);
    expect(res.meta.server_time).toBe(res.data.frozen_at);
  });

  it('needs a session and takes no fields', async () => {
    // Not granted to anon: a visitor has no clock of its own to show.
    await expectError(db().rpc('get_clock', {}, ANON), 'permission_denied');
    await expectError(db().rpc('get_clock', { offset_ms: 5 }, asUser(uuid())), 'validation_failed', { field: 'offset_ms' });
  });
});

describe('the read endpoints', () => {
  it('get_shop returns the profile, settings, branches and issuing units', async () => {
    const shop = await newShop(db());
    const res = await query<{
      profile: { complete: boolean; missing: string[] };
      settings: Record<string, { values: unknown; version: number }>;
      branches: unknown[];
      issuing_units: { code: string; branch_id: string | null }[];
    }>(db(), shop.owner, 'get_shop', shop.shopId);
    expect(res.data.profile.missing).toEqual(['legal_name', 'cr_number', 'address']);
    expect(Object.keys(res.data.settings).sort()).toEqual(['loyalty_display', 'receipt', 'repairs', 'returns', 'sales', 'shifts', 'warranty']);
    expect(res.data.settings.sales).toEqual({ values: { prices_include_vat: true, require_customer_for_standard: true }, version: 1 });
    expect(res.data.issuing_units.map((u) => u.code)).toEqual(['B01', 'WEB']);
  });

  it('get_permission_catalog lists the 60 permissions in order', async () => {
    const shop = await newShop(db());
    const res = await query<{ permissions: { key: string; owner_only: boolean; supports_limit: boolean; supports_approval: boolean }[] }>(
      db(),
      shop.owner,
      'get_permission_catalog',
      shop.shopId,
    );
    expect(res.data.permissions).toHaveLength(60);
    expect(res.data.permissions.filter((p) => p.supports_approval).map((p) => p.key)).toEqual([
      'inventory.receive',
      'pos.discount',
      'pos.price_override',
      'shift.cash_move',
      'returns.create',
      'trade_in.accept',
    ]);
    expect(res.data.permissions.filter((p) => p.supports_limit && !p.supports_approval)).toEqual([]);
    expect(res.data.permissions[0]).toMatchObject({ key: 'shop.settings' });
    expect(res.data.permissions.filter((p) => p.owner_only).map((p) => p.key).sort()).toEqual([
      'billing.manage',
      'branches.manage',
      'roles.manage',
      'team.manage',
    ]);
  });

  type Addons = {
    addons: {
      key: string;
      price_monthly: number | null;
      price_monthly_with_vat: number | null;
      effective_status: string | null;
      quantity: number;
    }[];
  };

  it('list_addons shows prices, before VAT and with it, to billing.manage only', async () => {
    const shop = await newShop(db());
    const manager = await addMember(db(), shop, 'manager');
    const owner = await query<Addons>(db(), shop.owner, 'list_addons', shop.shopId);
    const staff = await query<Addons>(db(), manager.caller, 'list_addons', shop.shopId);
    expect(owner.data.addons.map((a) => [a.key, a.price_monthly, a.price_monthly_with_vat, a.effective_status])).toEqual([
      ['extra_branch', 9900, 11385, null],
      ['repairs', 4900, 5635, 'trialing'],
      ['online_store', 7900, 9085, 'trialing'],
      ['loyalty_marketing', 3900, 4485, 'trialing'],
      ['accounting', 4900, 5635, 'trialing'],
      ['message_credits', null, null, null],
    ]);
    expect(staff.data.addons.every((a) => a.price_monthly === null && a.price_monthly_with_vat === null)).toBe(true);
  });

  it('list_addons rounds the VAT as a subscription invoice does (D13)', async () => {
    const shop = await newShop(db());
    // 999 halalas: the VAT is 149.85, rounded half up to 150. The catalog is
    // shared on Postgres 17, so the price goes back after the check.
    await db().sql(`update app.addons set price_monthly = 999 where key = 'repairs'`);
    try {
      const res = await query<Addons>(db(), shop.owner, 'list_addons', shop.shopId);
      const repairs = res.data.addons.find((a) => a.key === 'repairs');
      expect(repairs).toMatchObject({ price_monthly: 999, price_monthly_with_vat: 1149 });
      const [created] = await db().sql<{ id: string }>(
        `select private.create_subscription_invoice($1, 'addon', 'monthly', $2::timestamptz, $2::timestamptz + interval '1 month',
                                                    '[{"key": "repairs", "quantity": 1, "unit_price": 999}]') as id`,
        [shop.shopId, shop.trialEndsAt],
      );
      const [invoice] = await db().sql<{ total: number }>('select total::int as total from app.subscription_invoices where id = $1', [
        created?.id,
      ]);
      expect(invoice?.total).toBe(1149);
    } finally {
      await db().sql(`update app.addons set price_monthly = 4900 where key = 'repairs'`);
    }
  });

  it('get_monthly_bill adds the plan and the add-ons with VAT', async () => {
    const shop = await newShop(db());
    const res = await query<{ cycle: string; lines: { key: string; amount: number }[]; subtotal: number; vat: number; total: number; next_charge_at: string; message_credits: number }>(
      db(),
      shop.owner,
      'get_monthly_bill',
      shop.shopId,
    );
    expect(res.data).toMatchObject({ cycle: 'monthly', subtotal: 36500, vat: 5475, total: 41975, message_credits: 50 });
    expect(res.data.lines.map((l) => l.key)).toEqual(['base', 'repairs', 'online_store', 'loyalty_marketing', 'accounting']);
    expect(new Date(res.data.next_charge_at).getTime()).toBe(new Date(shop.trialEndsAt).getTime());
    const manager = await addMember(db(), shop, 'manager');
    await expectError(query(db(), manager.caller, 'get_monthly_bill', shop.shopId), 'permission_denied');
  });

  it('search_global validates the query; nothing is searchable before M1', async () => {
    const shop = await newShop(db());
    expect((await query(db(), shop.owner, 'search_global', shop.shopId, { q: '3567' })).data).toEqual({ results: [] });
    await expectError(query(db(), shop.owner, 'search_global', shop.shopId, { q: 'x' }), 'validation_failed', { field: 'q' });
    await expectError(query(db(), shop.owner, 'search_global', shop.shopId, { q: 'xx', types: ['planet'] }), 'validation_failed');
  });

  it('queries refuse an idempotency key and run read-only', async () => {
    const shop = await newShop(db());
    await expectError(query(db(), shop.owner, 'get_shop', shop.shopId, { idempotency_key: uuid() }), 'validation_failed', {
      field: 'idempotency_key',
    });
  });
});
