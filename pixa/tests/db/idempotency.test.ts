// Invariant 7: a command runs once per idempotency key (contracts 1.4).
import { describe, expect, it } from 'vitest';
import { addBranch, addMember, expectError, newShop, setClock, uuid } from './fixtures.ts';
import { asUser, setupTestDb } from './harness.ts';

const db = setupTestDb();

async function auditCount(key: string): Promise<number> {
  const [row] = await db().sql<{ n: number }>('select count(*)::int as n from app.audit_events where idempotency_key = $1', [key]);
  return row?.n ?? 0;
}

describe('idempotency', () => {
  it('the same key and body replays the stored response, without running again', async () => {
    const shop = await newShop(db());
    const key = uuid();
    const params = { idempotency_key: key, shop_id: shop.shopId, name: 'مساعد', permissions: [{ key: 'pos.sell', mode: 'allow' }] };
    const first = await db().rpc<{ role_id: string }>('create_role', params, shop.owner);
    const again = await db().rpc<{ role_id: string }>('create_role', params, shop.owner);
    expect(again.data).toEqual(first.data);
    expect(again.meta).toEqual({ ...first.meta, replayed: true });
    expect(first.meta.replayed).toBeUndefined();
    const roles = await db().sql('select 1 from app.roles where shop_id = $1 and name = $2', [shop.shopId, 'مساعد']);
    expect(roles).toHaveLength(1);
    expect(await auditCount(key)).toBe(1);
  });

  it('key order in the body does not matter', async () => {
    const shop = await newShop(db());
    const key = uuid();
    const first = await db().rpc(
      'update_settings',
      { idempotency_key: key, shop_id: shop.shopId, section: 'sales', version: 1, values: { prices_include_vat: false } },
      shop.owner,
    );
    const again = await db().rpc(
      'update_settings',
      { values: { prices_include_vat: false }, version: 1, section: 'sales', shop_id: shop.shopId, idempotency_key: key },
      shop.owner,
    );
    expect(again.data).toEqual(first.data);
    expect(again.meta.replayed).toBe(true);
  });

  it('the replay holds after the state moved on, even in read-only mode', async () => {
    const shop = await newShop(db());
    const created = await db().rpc<{ role_id: string }>(
      'create_role',
      { idempotency_key: uuid(), shop_id: shop.shopId, name: 'مؤقت', permissions: [] },
      shop.owner,
    );
    const key = uuid();
    const params = { idempotency_key: key, shop_id: shop.shopId, role_id: created.data.role_id };
    const first = await db().rpc('delete_role', params, shop.owner);
    await setClock(db(), { offset: '15 days' });
    const again = await db().rpc('delete_role', params, shop.owner);
    expect(again.data).toEqual(first.data);
    expect(again.meta.replayed).toBe(true);
    await expectError(db().rpc('delete_role', { ...params, idempotency_key: uuid() }, shop.owner), 'subscription_read_only');
  });

  it('a different body, command or caller with a used key: idempotency_conflict', async () => {
    const shop = await newShop(db());
    const manager = await addMember(db(), shop, 'manager');
    const key = uuid();
    await db().rpc('update_settings', { idempotency_key: key, shop_id: shop.shopId, section: 'sales', version: 1, values: {} }, shop.owner);
    await expectError(
      db().rpc('update_settings', { idempotency_key: key, shop_id: shop.shopId, section: 'sales', version: 2, values: {} }, shop.owner),
      'idempotency_conflict',
    );
    await expectError(
      db().rpc('create_role', { idempotency_key: key, shop_id: shop.shopId, name: 'x', permissions: [] }, shop.owner),
      'idempotency_conflict',
    );
    await expectError(
      db().rpc('update_settings', { idempotency_key: key, shop_id: shop.shopId, section: 'sales', version: 1, values: {} }, manager.caller),
      'idempotency_conflict',
    );
  });

  it('a failed command stores nothing: the same key runs once the cause is gone', async () => {
    const shop = await newShop(db());
    const blocker = await db().rpc<{ role_id: string }>(
      'create_role',
      { idempotency_key: uuid(), shop_id: shop.shopId, name: 'مساعد', permissions: [] },
      shop.owner,
    );
    const key = uuid();
    const params = { idempotency_key: key, shop_id: shop.shopId, name: 'مساعد', permissions: [] };
    await expectError(db().rpc('create_role', params, shop.owner), 'role_name_taken');
    expect(await db().sql('select 1 from private.idempotency where key = $1', [key])).toEqual([]);
    await db().rpc('delete_role', { idempotency_key: uuid(), shop_id: shop.shopId, role_id: blocker.data.role_id }, shop.owner);
    const retried = await db().rpc<{ role_id: string }>('create_role', params, shop.owner);
    expect(retried.meta.replayed).toBeUndefined();
    expect(await auditCount(key)).toBe(1);
  });

  it('keys belong to a shop: the same key runs in another shop', async () => {
    const one = await newShop(db());
    const two = await newShop(db());
    const key = uuid();
    const body = { idempotency_key: key, section: 'sales', version: 1, values: {} };
    expect((await db().rpc('update_settings', { ...body, shop_id: one.shopId }, one.owner)).meta.replayed).toBeUndefined();
    expect((await db().rpc('update_settings', { ...body, shop_id: two.shopId }, two.owner)).meta.replayed).toBeUndefined();
  });

  it('create_shop replays too: one shop per key', async () => {
    const user = asUser(uuid());
    const params = { idempotency_key: uuid(), trade_name: 'محل واحد', vat_registered: false, branch: { name: 'الرئيسي' } };
    const first = await db().rpc<{ shop_id: string }>('create_shop', params, user);
    const again = await db().rpc<{ shop_id: string }>('create_shop', params, user);
    expect(again.data.shop_id).toBe(first.data.shop_id);
    expect(again.meta.replayed).toBe(true);
    expect(await db().sql(`select 1 from app.shops where trade_name = 'محل واحد' and created_by = $1`, [
      user.kind === 'user' ? user.userId : null,
    ])).toHaveLength(1);
  });

  it('a replay holds after its branch left the quota or closed; a new key is refused (1.5)', async () => {
    const shop = await newShop(db());
    const branch = await addBranch(db(), shop, 'B02');
    const params = { idempotency_key: uuid(), shop_id: shop.shopId, section: 'sales', version: 1, values: {}, branch_id: branch };
    const first = await db().rpc('update_settings', params, shop.owner);
    const fresh = { ...params, idempotency_key: uuid(), version: 2 };

    await db().sql(`update app.shop_addons set status = 'canceled' where shop_id = $1 and addon_key = 'extra_branch'`, [shop.shopId]);
    const afterLapse = await db().rpc('update_settings', params, shop.owner);
    expect(afterLapse.meta.replayed).toBe(true);
    expect(afterLapse.data).toEqual(first.data);
    await expectError(db().rpc('update_settings', fresh, shop.owner), 'quota_exceeded', { quota: 'branches' });

    await db().sql('update app.branches set active = false where id = $1', [branch]);
    expect((await db().rpc('update_settings', params, shop.owner)).meta.replayed).toBe(true);
    await expectError(db().rpc('update_settings', fresh, shop.owner), 'branch_inactive');

    // Whether the branch is the shop's is checked before the key.
    const other = await newShop(db());
    await expectError(db().rpc('update_settings', { ...params, branch_id: other.branchId }, shop.owner), 'branch_not_allowed');
  });

  it.each([
    [{}, 'idempotency_key_required'],
    [{ idempotency_key: 42 }, 'idempotency_key_required'],
    [{ idempotency_key: null }, 'idempotency_key_required'],
    [{ idempotency_key: 'not-a-uuid' }, 'validation_failed'],
  ])('a command with %j: %s', async (envelope, key) => {
    const shop = await newShop(db());
    await expectError(
      db().rpc('update_settings', { shop_id: shop.shopId, section: 'sales', version: 1, values: {}, ...envelope }, shop.owner),
      key,
    );
  });
});
