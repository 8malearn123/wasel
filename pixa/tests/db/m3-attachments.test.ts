// Attachments with M3 (contracts create_attachment, S3): one row per stored
// file. The same member saving the same file again (a retry with a new key)
// gets the same attachment; no one records another member's upload as
// theirs, nor one file for two documents (attachment_path_taken). The
// shop's own files (its logo, a product's or a device's photo) are shared.
// A return's files are taken in read-only mode, as the return is. The
// parallel save of one path is in concurrency.test.ts.
import { describe, expect, it } from 'vitest';
import type { Json } from '../../src/backend/rpc-error.ts';
import { addMember, command, expectError, newShop, plus, setClock, uuid, type Shop } from './fixtures.ts';
import { setupTestDb, type Caller } from './harness.ts';

const db = setupTestDb();

const count = async (sql: string, params: unknown[]) => (await db().sql<{ n: number }>(sql, params))[0]?.n;

/** create_attachment: a return's photo, unless the params say otherwise. */
const save = (shop: Shop, as: Caller, params: { [key: string]: Json } = {}) =>
  command<{ attachment_id: string }>(db(), as, 'create_attachment', shop.shopId, {
    kind: 'photo',
    entity_type: 'credit_note',
    storage_path: `${shop.shopId}/returns/${uuid()}.jpg`,
    sha256: 'b'.repeat(64),
    mime: 'image/jpeg',
    bytes: 1024,
    ...params,
  });

describe('create_attachment: one row per stored file', () => {
  it('the same member saving it again gets the same attachment; another member, attachment_path_taken', async () => {
    const shop = await newShop(db());
    const cashier = await addMember(db(), shop, 'cashier');
    const manager = await addMember(db(), shop, 'manager');
    const storage_path = `${shop.shopId}/returns/${uuid()}.jpg`;
    const first = await save(shop, cashier.caller, { storage_path });
    const again = await save(shop, cashier.caller, { storage_path });
    expect(again.data.attachment_id).toBe(first.data.attachment_id);
    expect(await count('select count(*)::int as n from app.attachments where storage_path = $1', [storage_path])).toBe(1);
    const audit = await db().sql<{ existing: boolean }>(
      `select (after ->> 'existing')::boolean as existing from app.audit_events
        where command = 'create_attachment' and entity_id = $1 order by at, id`,
      [first.data.attachment_id],
    );
    expect(audit.map((a) => a.existing).sort()).toEqual([false, true]);

    await expectError(save(shop, manager.caller, { storage_path }), 'attachment_path_taken', { field: 'storage_path' });
    // Nor for another kind, entity or content, whoever asks.
    await expectError(save(shop, cashier.caller, { storage_path, kind: 'evidence' }), 'attachment_path_taken');
    await expectError(save(shop, cashier.caller, { storage_path, sha256: 'c'.repeat(64) }), 'attachment_path_taken');
    await expectError(save(shop, cashier.caller, { storage_path, entity_type: 'trade_in' }), 'attachment_path_taken');
    // Another shop's file of the same name is in its own folder: another path.
    const other = await newShop(db());
    await save(other, other.owner, { storage_path: storage_path.replace(shop.shopId, other.shopId) });
  });

  it("the shop's own files are the shop's: its logo saved again by another member is the same logo", async () => {
    const shop = await newShop(db());
    const manager = await addMember(db(), shop, 'manager');
    const sha = 'd'.repeat(64);
    const logo = { kind: 'logo', entity_type: 'shop', storage_path: `${shop.shopId}/logos/${sha}.png`, sha256: sha, mime: 'image/png' };
    const first = await save(shop, shop.owner, logo);
    expect((await save(shop, manager.caller, logo)).data.attachment_id).toBe(first.data.attachment_id);
    await expectError(save(shop, manager.caller, { ...logo, sha256: 'e'.repeat(64) }), 'attachment_path_taken');
  });

  it("a return's files: photos, evidence or a signature; taken in read-only mode, as the return is", async () => {
    const shop = await newShop(db());
    const technician = await addMember(db(), shop, 'technician');
    await expectError(save(shop, shop.owner, { kind: 'document' }), 'validation_failed', { field: 'kind', rule: 'one_of' });
    await expectError(save(shop, technician.caller), 'permission_denied', { perm: 'returns.create' });
    await setClock(db(), { frozenAt: plus(shop.trialEndsAt, 1000) });
    await save(shop, shop.owner);
    await expectError(save(shop, shop.owner, { entity_type: 'trade_in' }), 'subscription_read_only', { command: 'create_attachment' });
  });
});
