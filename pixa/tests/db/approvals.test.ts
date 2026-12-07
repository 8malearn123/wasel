// Manager approvals with a PIN, and the lockout after 5 wrong PINs
// (contracts 1.6, D26). M0 has no endpoint that asks for an approval, so the
// tests add probe commands in the frame every such command uses
// (approval-frame.ts). The parallel cases are in concurrency.test.ts.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Json } from '../../src/backend/rpc-error.ts';
import { probeSql } from './approval-frame.ts';
import { addMember, expectError, newShop, setClock, uuid, type Member, type Shop } from './fixtures.ts';
import { setupTestDb } from './harness.ts';

const db = setupTestDb();

beforeAll(async () => {
  await db().exec(probeSql('test_probe_approval') + probeSql('test_probe_unframed', 'unframed'));
  await db().refreshCatalog();
});

afterAll(async () => {
  // Postgres 17 shares one database between the files.
  await db().exec('drop function if exists api.test_probe_approval(jsonb); drop function if exists api.test_probe_unframed(jsonb);');
});

interface Team {
  shop: Shop;
  manager: Member;
  cashier: Member;
  technician: Member;
}

async function team(): Promise<Team> {
  const shop = await newShop(db());
  return {
    shop,
    manager: await addMember(db(), shop, 'manager', { pin: '2468' }),
    cashier: await addMember(db(), shop, 'cashier'),
    technician: await addMember(db(), shop, 'technician', { pin: '1357' }),
  };
}

function probe(t: Team, as: Member, body: { [key: string]: Json }, key = uuid()) {
  return db().rpc<{ ok: boolean }>(
    'test_probe_approval',
    { idempotency_key: key, shop_id: t.shop.shopId, perm: 'pos.discount', ...body },
    as.caller,
  );
}

async function pinState(member: Member) {
  const [row] = await db().sql<{ attempts: number; locked: boolean }>(
    `select pin_failed_attempts as attempts, coalesce(pin_locked_until > private.clock_now(), false) as locked
       from app.memberships where id = $1`,
    [member.memberId],
  );
  return row;
}

describe('approvals', () => {
  it('within the limit no approval is asked; above it, approval_required', async () => {
    const t = await team();
    expect((await probe(t, t.cashier, { requested: 400 })).data).toEqual({ ok: true });
    await expectError(probe(t, t.cashier, { requested: 600 }), 'approval_required', {
      perm: 'pos.discount',
      limit: 500,
      requested: 600,
    });
  });

  it("a manager's PIN approves: the approval and its audit link are written", async () => {
    const t = await team();
    const key = uuid();
    await probe(t, t.cashier, { requested: 900, approval: { approver_member_id: t.manager.memberId, pin: '2468' } }, key);
    const rows = await db().sql<{ perm_key: string; requested_by: string; requested_value: number; limit_value: number; linked: boolean }>(
      `select a.perm_key, a.requested_by, a.requested_value::int, a.limit_value::int,
              exists (select 1 from app.audit_events e where e.idempotency_key = $1 and a.id = any (e.approval_ids)) as linked
         from app.approvals a where a.idempotency_key = $1`,
      [key],
    );
    expect(rows).toEqual([
      { perm_key: 'pos.discount', requested_by: t.cashier.memberId, requested_value: 900, limit_value: 500, linked: true },
    ]);
  });

  it('an approval-mode permission always asks', async () => {
    const t = await team();
    await expectError(probe(t, t.cashier, { perm: 'returns.create' }), 'approval_required', { perm: 'returns.create' });
    expect(
      (await probe(t, t.cashier, { perm: 'returns.create', approval: { approver_member_id: t.manager.memberId, pin: '2468' } })).data,
    ).toEqual({ ok: true });
  });

  it('a wrong PIN is counted and committed; the command is not', async () => {
    const t = await team();
    const key = uuid();
    const body = { requested: 900, approval: { approver_member_id: t.manager.memberId, pin: '9999' } };
    await expectError(probe(t, t.cashier, body, key), 'approval_invalid', { attempts_left: 4 });
    expect(await pinState(t.manager)).toEqual({ attempts: 1, locked: false });
    expect(await db().sql('select 1 from private.idempotency where key = $1', [key])).toEqual([]);
    expect(await db().sql('select 1 from app.audit_events where idempotency_key = $1', [key])).toEqual([]);

    // The same key with the right PIN runs, and clears the count.
    await probe(t, t.cashier, { ...body, approval: { ...body.approval, pin: '2468' } }, key);
    expect(await pinState(t.manager)).toEqual({ attempts: 0, locked: false });
  });

  it('the 5th wrong PIN locks for 15 minutes, even with the right PIN', async () => {
    const t = await team();
    const wrong = { requested: 900, approval: { approver_member_id: t.manager.memberId, pin: '1111' } };
    for (let left = 4; left >= 1; left--) {
      await expectError(probe(t, t.cashier, wrong), 'approval_invalid', { attempts_left: left });
    }
    await expectError(probe(t, t.cashier, wrong), 'approval_locked', { approver_member_id: t.manager.memberId });
    expect((await pinState(t.manager))?.locked).toBe(true);
    const right = { requested: 900, approval: { approver_member_id: t.manager.memberId, pin: '2468' } };
    await expectError(probe(t, t.cashier, right), 'approval_locked');

    await setClock(db(), { offset: '14 minutes' });
    await expectError(probe(t, t.cashier, right), 'approval_locked');
    await setClock(db(), { offset: '15 minutes 1 second' });
    expect((await probe(t, t.cashier, right)).data).toEqual({ ok: true });
  });

  it('who may approve: not yourself, not without the permission, not without a PIN', async () => {
    const t = await team();
    const noPin = await addMember(db(), t.shop, 'manager');
    const other = await newShop(db());
    const outsider = await addMember(db(), other, 'manager', { pin: '2468' });
    const ask = (approver: string, pin = '2468') => probe(t, t.cashier, { requested: 900, approval: { approver_member_id: approver, pin } });
    await expectError(ask(t.technician.memberId, '1357'), 'approver_not_permitted', { perm: 'pos.discount' });
    await expectError(ask(t.cashier.memberId), 'approver_not_permitted');
    await expectError(ask(outsider.memberId), 'approver_not_permitted');
    await expectError(ask(noPin.memberId), 'approval_invalid', { reason: 'no_pin' });
    await expectError(ask(t.manager.memberId, '12a4'), 'validation_failed', { field: 'approval.pin' });
    // The owner approves without holding a role.
    await db().sql('select private.set_pin($1, $2)', [t.shop.ownerMemberId, '8642']);
    expect((await ask(t.shop.ownerMemberId, '8642')).data).toEqual({ ok: true });
  });

  it('permission_denied without the permission; the owner needs no approval', async () => {
    const t = await team();
    await expectError(probe(t, t.technician, { requested: 100 }), 'permission_denied', { perm: 'pos.discount' });
    const owner: Member = { memberId: t.shop.ownerMemberId, userId: t.shop.ownerUserId, caller: t.shop.owner };
    expect((await probe(t, owner, { requested: 10_000 })).data).toEqual({ ok: true });
  });

  it('a command without the frame cannot check an approval (internal_error), and counts nothing', async () => {
    const t = await team();
    const unframed = (body: { [key: string]: Json }) =>
      db().rpc('test_probe_unframed', { idempotency_key: uuid(), shop_id: t.shop.shopId, perm: 'pos.discount', ...body }, t.cashier.caller);
    // No approval to check: it runs.
    expect((await unframed({ requested: 400 })).data).toEqual({ ok: true });
    for (const pin of ['2468', '9999']) {
      await expect(unframed({ requested: 900, approval: { approver_member_id: t.manager.memberId, pin } })).rejects.toMatchObject({
        key: 'internal_error',
        details: { message: expect.stringContaining('lock_approver') as unknown },
      });
    }
    expect(await pinState(t.manager)).toEqual({ attempts: 0, locked: false });
  });

  it('a malformed approval is the command\'s validation error, not the frame\'s', async () => {
    const t = await team();
    await expectError(probe(t, t.cashier, { requested: 900, approval: { approver_member_id: 'x', pin: '2468' } }), 'validation_failed', {
      field: 'approval.approver_member_id',
    });
    await expectError(probe(t, t.cashier, { requested: 900, approval: 'yes' }), 'validation_failed');
  });

  it('weak PINs are refused', async () => {
    const t = await team();
    for (const pin of ['1234', '0000', '9876', '12', '123456789', 'abcd']) {
      await expect(db().sql('select private.set_pin($1, $2)', [t.manager.memberId, pin]), pin).rejects.toMatchObject({
        message: 'pin_invalid',
      });
    }
  });
});
