// M2: drawers, shifts and their cash (contracts 3.4). The count is blind:
// what the drawer should hold comes out only after the count. Invariant 7
// (nothing lands on a shift after its count; a closed shift's cash is the
// float it kept) is checked after every test by private.invariant_violations().
import { describe, expect, it } from 'vitest';
import type { Json } from '../../src/backend/rpc-error.ts';
import { addBranch, addMember, command, expectError, newShop, plus, query, setClock, uuid, type Member, type Shop } from './fixtures.ts';
import { setupTestDb, type Caller } from './harness.ts';
import { item, receive } from './inventory-fixtures.ts';
import { openShift, register, sell, shiftCash, till, vatShop, type Till } from './sales-fixtures.ts';

const db = setupTestDb();

interface Team {
  shop: Shop;
  manager: Member;
  cashier: Member;
  charger: string;
}

/** A shop with a manager (PIN 2468), a cashier and 50 chargers at 100.00. */
async function team(shop?: Shop): Promise<Team> {
  const s = shop ?? (await newShop(db()));
  const charger = (await item(db(), s, { price: 10000 })).variantIds[0] ?? '';
  await receive(db(), s, [{ variant_id: charger, qty: 50, unit_cost: 4000 }]);
  return {
    shop: s,
    manager: await addMember(db(), s, 'manager', { pin: '2468' }),
    cashier: await addMember(db(), s, 'cashier'),
    charger,
  };
}

const own = (shop: Shop) => ({ branch_id: shop.branchId });

function count(shop: Shop, as: Caller, shiftId: string, counts: Json[], key?: string) {
  return command<{
    count_no: number;
    expected: { tender: string; amount: number }[] | null;
    variance: number | null;
    within_tolerance: boolean;
  }>(
    db(),
    as,
    'submit_shift_count',
    shop.shopId,
    { ...own(shop), shift_id: shiftId, counts, ...(key ? { idempotency_key: key } : {}) },
  );
}

function close(shop: Shop, as: Caller, shiftId: string, params: { [key: string]: Json } = {}) {
  return command<{ shift_id: string; closed_at: string; variance: number; journal_entry_id: string | null }>(
    db(),
    as,
    'close_shift',
    shop.shopId,
    { ...own(shop), shift_id: shiftId, float_kept: 0, ...params },
  );
}

function move(shop: Shop, as: Caller, shiftId: string, params: { [key: string]: Json }) {
  return command<{ movement_id: string; expected_cash: number | null }>(db(), as, 'record_cash_movement', shop.shopId, {
    ...own(shop),
    shift_id: shiftId,
    reason: 'مصروف',
    ...params,
  });
}

interface ShiftView {
  shift: { status: string; float_kept: number | null; variance: number | null; closed_by: string | null; recount_no: number };
  totals_by_tender: { tender: string; in: number | null; out: number | null; expected: number | null }[];
  movements: { type: string; direction: string; amount: number | null; at_close: boolean }[];
  counts: { count_no: number; variance: number | null; within_tolerance: boolean | null }[];
  documents: { type_code: number; count: number; amount: number | null }[];
}

const getShift = async (shop: Shop, as: Caller, shiftId: string) =>
  (await query<ShiftView>(db(), as, 'get_shift', shop.shopId, { shift_id: shiftId })).data;

describe('drawers (save_register)', () => {
  it("a drawer is its branch's, named once there; one in use stays active", async () => {
    const t = await team();
    const { shop } = t;
    const save = (params: { [key: string]: Json }, as: Caller = shop.owner) =>
      command<{ register_id: string }>(db(), as, 'save_register', shop.shopId, params);
    const front = (await save({ ...own(shop), name: 'درج الواجهة' })).data.register_id;
    await expectError(save({ ...own(shop), name: 'درج الواجهة' }), 'validation_failed', { field: 'name', rule: 'duplicate' });
    const b02 = await addBranch(db(), shop, 'B02');
    expect((await save({ branch_id: b02, name: 'درج الواجهة' })).data.register_id).toBeTruthy();
    await expectError(save({ name: 'بلا فرع' }), 'validation_failed', { field: 'branch_id', rule: 'required' });
    await expectError(save({ ...own(shop), name: 'درج الكاشير' }, t.cashier.caller), 'permission_denied', { perm: 'shop.settings' });
    await save({ register_id: front, name: 'درج المدخل' });
    const [row] = await db().sql<{ name: string; branch_id: string }>('select name, branch_id from app.registers where id = $1', [front]);
    expect(row).toEqual({ name: 'درج المدخل', branch_id: shop.branchId });

    const opened = await openShift(db(), shop, front, { as: t.cashier.caller });
    await expectError(save({ register_id: front, name: 'درج المدخل', active: false }), 'register_in_use', {
      register_id: front,
      shift_id: opened.shift_id,
    });
    await count(shop, t.cashier.caller, opened.shift_id, [{ tender: 'cash', counted: 0 }]);
    await close(shop, t.cashier.caller, opened.shift_id);
    await save({ register_id: front, name: 'درج المدخل', active: false });
    await expectError(openShift(db(), shop, front), 'state_conflict', { entity: 'register', state: 'inactive' });
  });
});

describe('open_shift', () => {
  it('counts the opening float against what the last shift kept', async () => {
    const t = await team();
    const { shop } = t;
    const drawer = await register(db(), shop);
    const first = await openShift(db(), shop, drawer, { as: t.cashier.caller, float: 50000 });
    expect(first).toMatchObject({ shift_no: 'SH-000001', expected_opening: 0, opening_variance: 50000 });
    expect(await shiftCash(db(), first.shift_id)).toBe(50000);
    await expectError(openShift(db(), shop, drawer, { as: t.manager.caller }), 'shift_already_open', {
      shift_id: first.shift_id,
      status: 'open',
    });
    await count(shop, t.cashier.caller, first.shift_id, [{ tender: 'cash', counted: 50000 }]);
    await close(shop, t.cashier.caller, first.shift_id, { float_kept: 20000 });
    const second = await openShift(db(), shop, drawer, { as: t.cashier.caller, float: 19000 });
    expect(second).toMatchObject({ shift_no: 'SH-000002', expected_opening: 20000, opening_variance: -1000 });
    // An empty drawer has no opening movement.
    const empty = await openShift(db(), shop, await register(db(), shop));
    expect(await shiftCash(db(), empty.shift_id)).toBe(0);

    const b02 = await addBranch(db(), shop, 'B02');
    await expectError(openShift(db(), shop, drawer, { branch: b02 }), 'not_found', { entity: 'register' });
    await expectError(
      command(db(), shop.owner, 'open_shift', shop.shopId, { register_id: drawer, opening_counted: 0 }),
      'validation_failed',
      { field: 'branch_id', rule: 'required' },
    );
  });
});

describe('cash movements', () => {
  it("in and out with a reason, within the cashier's limit or with a PIN, never more than the drawer holds", async () => {
    const t = await team();
    const { shop } = t;
    const drawer = await till(db(), shop, { as: t.cashier.caller, float: 100000 });
    const as = t.cashier.caller;
    await expectError(move(shop, as, drawer.shiftId, { type: 'paid_out', amount: 2000, reason: null }), 'reason_required', {
      field: 'reason',
    });
    const small = await move(shop, as, drawer.shiftId, { type: 'paid_out', amount: 2000, reason: 'مياه' });
    // A blind role does not learn what is left.
    expect(small.data.expected_cash).toBeNull();
    await expectError(move(shop, as, drawer.shiftId, { type: 'paid_out', amount: 60000 }), 'approval_required', {
      perm: 'shift.cash_move',
      limit: 50000,
      requested: 60000,
    });
    await move(shop, as, drawer.shiftId, {
      type: 'paid_out',
      amount: 60000,
      approval: { approver_member_id: t.manager.memberId, pin: '2468' },
    });
    // A refusal does not tell a blind counter what the drawer holds (3.4); shift.review reads it.
    const refused = await move(shop, as, drawer.shiftId, { type: 'paid_out', amount: 40000 }).catch((error: unknown) => error);
    expect(refused).toMatchObject({ name: 'RpcError', key: 'cash_exceeds_drawer' });
    expect((refused as { details: unknown }).details).toEqual({ amount: 40000 });
    await expectError(move(shop, shop.owner, drawer.shiftId, { type: 'paid_out', amount: 40000 }), 'cash_exceeds_drawer', {
      cash: 38000,
      amount: 40000,
    });
    const paidIn = await move(shop, shop.owner, drawer.shiftId, { type: 'paid_in', amount: 5000, reason: 'فكة' });
    expect(paidIn.data.expected_cash).toBe(43000);
    const dropped = await move(shop, shop.owner, drawer.shiftId, { type: 'drop_to_safe', amount: 10000 });
    expect(dropped.data.expected_cash).toBe(33000);
    expect(await shiftCash(db(), drawer.shiftId)).toBe(33000);

    // A receipt for the movement, filed once.
    const file = await command<{ attachment_id: string }>(db(), as, 'create_attachment', shop.shopId, {
      kind: 'evidence',
      entity_type: 'cash_movement',
      storage_path: `${shop.shopId}/evidence/${uuid()}.jpg`,
      sha256: 'c'.repeat(64),
      mime: 'image/jpeg',
      bytes: 2048,
    });
    const filed = await move(shop, as, drawer.shiftId, { type: 'paid_out', amount: 1500, attachment_ids: [file.data.attachment_id] });
    const [linked] = await db().sql<{ entity_id: string }>('select entity_id from app.attachments where id = $1', [file.data.attachment_id]);
    expect(linked?.entity_id).toBe(filed.data.movement_id);
    await expectError(
      move(shop, as, drawer.shiftId, { type: 'paid_out', amount: 1500, attachment_ids: [file.data.attachment_id] }),
      'not_found',
      { entity: 'attachment' },
    );

    const b02 = await addBranch(db(), shop, 'B02');
    await expectError(move(shop, shop.owner, drawer.shiftId, { type: 'paid_in', amount: 1, branch_id: b02 }), 'not_found', {
      entity: 'shift',
    });
    await count(shop, as, drawer.shiftId, [{ tender: 'cash', counted: 31500 }]);
    await expectError(move(shop, shop.owner, drawer.shiftId, { type: 'paid_in', amount: 1 }), 'shift_counted', {
      shift_id: drawer.shiftId,
    });
    await close(shop, as, drawer.shiftId);
    await expectError(move(shop, shop.owner, drawer.shiftId, { type: 'paid_in', amount: 1 }), 'shift_closed', {
      shift_id: drawer.shiftId,
    });
  });

  it("a paid-out's receipts are its branch's: attached there, filed by their uploader, read there (2.3)", async () => {
    const t = await team();
    const { shop, cashier } = t;
    const b02 = await addBranch(db(), shop, 'B02');
    const there = await addMember(db(), shop, 'cashier', { branches: [b02] });
    const mine = await till(db(), shop, { as: cashier.caller, float: 10000 });
    const theirs = await till(db(), shop, { as: there.caller, float: 10000, branch: b02 });
    const upload = async (as: Caller, extra: { [key: string]: Json } = {}) =>
      (
        await command<{ attachment_id: string }>(db(), as, 'create_attachment', shop.shopId, {
          kind: 'evidence',
          entity_type: 'cash_movement',
          storage_path: `${shop.shopId}/evidence/${uuid()}.jpg`,
          sha256: 'e'.repeat(64),
          mime: 'image/jpeg',
          bytes: 1024,
          ...extra,
        })
      ).data.attachment_id;
    const filed = await upload(there.caller);
    const out = await command<{ movement_id: string }>(db(), there.caller, 'record_cash_movement', shop.shopId, {
      branch_id: b02,
      shift_id: theirs.shiftId,
      type: 'paid_out',
      amount: 500,
      reason: 'مياه',
      attachment_ids: [filed],
    });
    // Branch 1's cashier attaches nothing to branch 2's paid-out...
    await expectError(upload(cashier.caller, { entity_id: out.data.movement_id }), 'branch_not_allowed', { branch_id: b02 });
    // ...and files no one else's upload under their own.
    const stray = await upload(there.caller);
    await expectError(move(shop, cashier.caller, mine.shiftId, { type: 'paid_out', amount: 500, attachment_ids: [stray] }), 'not_found', {
      entity: 'attachment',
      id: stray,
    });
    // Branch 2's cashier adds one more to their paid-out. Filed, a receipt carries the branch.
    const added = await upload(there.caller, { entity_id: out.data.movement_id });
    const rows = await db().sql<{ id: string; branch_id: string | null }>('select id, branch_id from app.attachments where id = any ($1::uuid[])', [
      [filed, added, stray],
    ]);
    expect(Object.fromEntries(rows.map((r) => [r.id, r.branch_id]))).toEqual({ [filed]: b02, [added]: b02, [stray]: null });
    const seen = async (as: Caller) =>
      (await db().sqlAs<{ n: number }>(as, 'select count(*)::int as n from app.attachments where id = any ($1::uuid[])', [[filed, added]]))[0]
        ?.n;
    expect({ here: await seen(cashier.caller), there: await seen(there.caller), owner: await seen(shop.owner) }).toEqual({
      here: 0,
      there: 2,
      owner: 2,
    });
  });
});

describe('count and close (3.4)', () => {
  it('blind: the cashier counts before seeing; within tolerance closes their own shift', async () => {
    const t = await team();
    const { shop, cashier, manager } = t;
    const drawer = await till(db(), shop, { as: cashier.caller, float: 50000 });
    await sell(db(), shop, drawer, [{ variant_id: t.charger, qty: 1 }], { as: cashier.caller });
    await sell(db(), shop, drawer, [{ variant_id: t.charger, qty: 1 }], {
      as: cashier.caller,
      payments: [{ tender: 'card', amount: 10000, card_network: 'mada' }],
    });
    await move(shop, cashier.caller, drawer.shiftId, { type: 'paid_out', amount: 2000 });

    const blind = await getShift(shop, cashier.caller, drawer.shiftId);
    expect(blind.totals_by_tender).toEqual([
      { tender: 'cash', in: null, out: null, expected: null },
      { tender: 'card', in: null, out: null, expected: null },
    ]);
    // Nor the movements' amounts and the documents' totals: with the float, the cash
    // sale and the paid-out they would give the expected 580.00. The movements and
    // the documents' number stay.
    expect(blind.movements.map((m) => [m.type, m.direction, m.amount])).toEqual([
      ['opening_float', 'in', null],
      ['paid_out', 'out', null],
    ]);
    expect(blind.documents).toEqual([{ type_code: 388, count: 2, amount: null }]);
    const seen = await getShift(shop, manager.caller, drawer.shiftId);
    expect(seen.totals_by_tender).toEqual([
      { tender: 'cash', in: 60000, out: 2000, expected: 58000 },
      { tender: 'card', in: 10000, out: 0, expected: 10000 },
    ]);
    expect(seen.movements.map((m) => m.amount)).toEqual([50000, 2000]);
    expect(seen.documents).toEqual([{ type_code: 388, count: 2, amount: 20000 }]);
    const other = await addMember(db(), shop, 'cashier');
    await expectError(query(db(), other.caller, 'get_shift', shop.shopId, { shift_id: drawer.shiftId }), 'permission_denied', {
      perm: 'shift.review',
    });

    const counted = await count(shop, cashier.caller, drawer.shiftId, [
      { tender: 'cash', counted: 58000 },
      { tender: 'card', counted: 10000 },
    ]);
    // The answer says whether the count is within tolerance, and nothing the drawer should hold.
    expect(counted.data).toEqual({ count_no: 1, expected: null, variance: null, within_tolerance: true });
    // Blind until the close, or get_shift would give what the answer does not.
    const after = await getShift(shop, cashier.caller, drawer.shiftId);
    expect(after.totals_by_tender[0]).toEqual({ tender: 'cash', in: null, out: null, expected: null });
    expect(after.counts).toEqual([expect.objectContaining({ count_no: 1, variance: null, within_tolerance: true })]);
    expect((await getShift(shop, manager.caller, drawer.shiftId)).totals_by_tender[0]).toEqual({
      tender: 'cash',
      in: 60000,
      out: 2000,
      expected: 58000,
    });

    const closed = await close(shop, cashier.caller, drawer.shiftId, { float_kept: 20000, note: 'تسليم' });
    expect(closed.data).toMatchObject({ shift_id: drawer.shiftId, variance: 0, journal_entry_id: null });
    expect(await shiftCash(db(), drawer.shiftId)).toBe(20000);
    const z = await getShift(shop, cashier.caller, drawer.shiftId);
    expect(z.shift).toMatchObject({ status: 'closed', float_kept: 20000, variance: 0, closed_by: 'cashier' });
    expect(z.movements.filter((m) => m.at_close)).toEqual([
      expect.objectContaining({ type: 'drop_to_safe', direction: 'out', amount: 38000 }),
    ]);
    expect(z.documents).toEqual([{ type_code: 388, count: 2, amount: 20000 }]);
    const next = await openShift(db(), shop, drawer.registerId, { as: cashier.caller, float: 20000 });
    expect(next).toMatchObject({ expected_opening: 20000, opening_variance: 0 });
    await expectError(close(shop, cashier.caller, drawer.shiftId), 'shift_closed', { shift_id: drawer.shiftId });
  });

  it('a variance needs shift.review: a recount, or a close with it', async () => {
    const t = await team();
    const { shop, cashier, manager } = t;
    const drawer = await till(db(), shop, { as: cashier.caller, float: 10000 });
    await sell(db(), shop, drawer, [{ variant_id: t.charger, qty: 1 }], { as: cashier.caller });
    const short = await count(shop, cashier.caller, drawer.shiftId, [{ tender: 'cash', counted: 19000 }]);
    expect(short.data).toEqual({ count_no: 1, expected: null, variance: null, within_tolerance: false });
    // The refusal names no amount either.
    const refused = await close(shop, cashier.caller, drawer.shiftId).catch((error: unknown) => error);
    expect(refused).toMatchObject({ name: 'RpcError', key: 'variance_requires_review' });
    expect((refused as { details: unknown }).details).toEqual({ shift_id: drawer.shiftId });
    const today = await query<{ pending_approvals: number | null }>(db(), manager.caller, 'get_today', shop.shopId, own(shop));
    expect(today.data.pending_approvals).toBe(1);
    const recount = (as: Caller, reason: Json) =>
      command(db(), as, 'request_shift_recount', shop.shopId, { ...own(shop), shift_id: drawer.shiftId, reason });
    await expectError(recount(cashier.caller, 'خطأ'), 'permission_denied', { perm: 'shift.review' });
    await expectError(recount(manager.caller, null), 'reason_required');
    expect((await recount(manager.caller, 'عدّ الفكة مرة ثانية')).data).toEqual({ status: 'recount_requested', recount_no: 1 });
    await expectError(sell(db(), shop, drawer, [{ variant_id: t.charger, qty: 1 }], { as: cashier.caller }), 'shift_counted');
    await expectError(recount(manager.caller, 'مرة ثالثة'), 'state_conflict', { state: 'recount_requested' });
    // Blind again for the recount: the documents' totals too.
    expect((await getShift(shop, cashier.caller, drawer.shiftId)).documents).toEqual([{ type_code: 388, count: 1, amount: null }]);
    const again = await count(shop, cashier.caller, drawer.shiftId, [{ tender: 'cash', counted: 20000 }]);
    expect(again.data).toEqual({ count_no: 2, expected: null, variance: null, within_tolerance: true });
    // A recount that matches does not let the cashier close alone: the first count
    // stays, and the manager closes with both in view.
    await expectError(close(shop, cashier.caller, drawer.shiftId), 'variance_requires_review', { shift_id: drawer.shiftId });
    const pending = await query<{ pending_approvals: number | null }>(db(), manager.caller, 'get_today', shop.shopId, own(shop));
    expect(pending.data.pending_approvals).toBe(1);
    expect((await getShift(shop, cashier.caller, drawer.shiftId)).counts.map((c) => [c.count_no, c.variance, c.within_tolerance])).toEqual([
      [1, null, false],
      [2, null, true],
    ]);
    const view = await getShift(shop, manager.caller, drawer.shiftId);
    expect(view.counts.map((c) => [c.count_no, c.variance, c.within_tolerance])).toEqual([
      [1, -1000, false],
      [2, 0, true],
    ]);
    await close(shop, manager.caller, drawer.shiftId, { note: 'الفكة في الدرج الثاني' });
    const cleared = await query<{ pending_approvals: number | null }>(db(), manager.caller, 'get_today', shop.shopId, own(shop));
    expect(cleared.data.pending_approvals).toBe(0);

    // Closed with the variance by the manager: the difference leaves the drawer.
    const second = await till(db(), shop, { as: cashier.caller, float: 10000 });
    await count(shop, cashier.caller, second.shiftId, [{ tender: 'cash', counted: 9000 }]);
    const closed = await close(shop, manager.caller, second.shiftId, { note: 'نقص مثبت' });
    expect(closed.data.variance).toBe(-1000);
    const z = await getShift(shop, manager.caller, second.shiftId);
    expect(z.movements.filter((m) => m.at_close).map((m) => [m.type, m.direction, m.amount])).toEqual([
      ['count_variance', 'out', 1000],
      ['drop_to_safe', 'out', 9000],
    ]);
    const [day] = await db().sql<{ shifts_closed: number; shift_variance: number }>(
      'select sum(shifts_closed)::int as shifts_closed, sum(shift_variance)::int as shift_variance from app.daily_stats where shop_id = $1',
      [shop.shopId],
    );
    expect(day).toEqual({ shifts_closed: 2, shift_variance: -1000 });
  });

  it('every tender counted counts; the tolerance covers each difference taken whole', async () => {
    const t = await team();
    const { shop, cashier, manager } = t;
    await command(db(), shop.owner, 'update_settings', shop.shopId, {
      section: 'shifts',
      version: 1,
      values: { shift_variance_tolerance: 100 },
    });
    const drawer = await till(db(), shop, { as: cashier.caller });
    await sell(db(), shop, drawer, [{ variant_id: t.charger, qty: 1 }], { as: cashier.caller });
    await sell(db(), shop, drawer, [{ variant_id: t.charger, qty: 1 }], {
      as: cashier.caller,
      payments: [{ tender: 'card', amount: 10000, card_network: 'visa' }],
    });
    await expectError(count(shop, cashier.caller, drawer.shiftId, [{ tender: 'card', counted: 10000 }]), 'validation_failed', {
      field: 'counts',
      rule: 'required_tender',
    });
    await expectError(
      count(shop, cashier.caller, drawer.shiftId, [
        { tender: 'cash', counted: 1 },
        { tender: 'cash', counted: 2 },
      ]),
      'validation_failed',
      { field: 'counts[1].tender', rule: 'duplicate' },
    );
    // A shortage in cash is not hidden by an excess on card.
    const first = await count(shop, cashier.caller, drawer.shiftId, [
      { tender: 'cash', counted: 9900 },
      { tender: 'card', counted: 10100 },
    ]);
    expect(first.data).toMatchObject({ variance: null, within_tolerance: false });
    await command(db(), manager.caller, 'request_shift_recount', shop.shopId, { ...own(shop), shift_id: drawer.shiftId, reason: 'تحقق' });
    const second = await count(shop, cashier.caller, drawer.shiftId, [
      { tender: 'cash', counted: 10050 },
      { tender: 'card', counted: 10000 },
    ]);
    expect(second.data).toMatchObject({ count_no: 2, variance: null, within_tolerance: true });
    const view = await getShift(shop, manager.caller, drawer.shiftId);
    expect(view.counts.map((c) => [c.count_no, c.variance, c.within_tolerance])).toEqual([
      [1, 0, false],
      [2, 50, true],
    ]);
    await close(shop, manager.caller, drawer.shiftId);
  });

  it('every tender with money in it is counted: cash rung up as card shows as a shortage', async () => {
    const t = await team();
    const { shop, cashier, manager } = t;
    const drawer = await till(db(), shop, { as: cashier.caller });
    // The customer pays 100.00 in cash; the cashier rings it up as mada and keeps the cash.
    await sell(db(), shop, drawer, [{ variant_id: t.charger, qty: 1 }], {
      as: cashier.caller,
      payments: [{ tender: 'card', amount: 10000, card_network: 'mada' }],
    });
    await expectError(count(shop, cashier.caller, drawer.shiftId, [{ tender: 'cash', counted: 0 }]), 'validation_failed', {
      field: 'counts',
      rule: 'required_tender',
      expected: 'card',
    });
    // The terminal's batch has no such payment: the card is 100.00 short, outside tolerance.
    const counted = await count(shop, cashier.caller, drawer.shiftId, [
      { tender: 'cash', counted: 0 },
      { tender: 'card', counted: 0 },
    ]);
    expect(counted.data).toMatchObject({ within_tolerance: false });
    await expectError(close(shop, cashier.caller, drawer.shiftId), 'variance_requires_review', { shift_id: drawer.shiftId });
    const view = await getShift(shop, manager.caller, drawer.shiftId);
    expect(view.counts.map((c) => [c.count_no, c.variance, c.within_tolerance])).toEqual([[1, -10000, false]]);
  });

  it("the cashier counts and closes their own shift; another's needs shift.review", async () => {
    const t = await team();
    const { shop, cashier, manager } = t;
    const other = await addMember(db(), shop, 'cashier');
    const drawer = await till(db(), shop, { as: cashier.caller, float: 5000 });
    await expectError(close(shop, cashier.caller, drawer.shiftId), 'state_conflict', { state: 'open' });
    await expectError(
      command(db(), manager.caller, 'request_shift_recount', shop.shopId, { ...own(shop), shift_id: drawer.shiftId, reason: 'x' }),
      'state_conflict',
      { state: 'open' },
    );
    await expectError(count(shop, other.caller, drawer.shiftId, [{ tender: 'cash', counted: 5000 }]), 'permission_denied', {
      perm: 'shift.review',
    });
    const byManager = await count(shop, manager.caller, drawer.shiftId, [{ tender: 'cash', counted: 5000 }]);
    expect(byManager.data).toEqual({ count_no: 1, expected: [{ tender: 'cash', amount: 5000 }], variance: 0, within_tolerance: true });
    await expectError(count(shop, cashier.caller, drawer.shiftId, [{ tender: 'cash', counted: 5000 }]), 'state_conflict', {
      state: 'counted',
    });
    await expectError(close(shop, other.caller, drawer.shiftId), 'permission_denied', { perm: 'shift.review' });
    await close(shop, cashier.caller, drawer.shiftId, { float_kept: 5000 });
  });

  it('the close keeps a float the counted cash covers, and deposits the rest or drops it to the safe', async () => {
    const t = await team();
    const { shop, cashier } = t;
    const drawer = await till(db(), shop, { as: cashier.caller, float: 30000 });
    await count(shop, cashier.caller, drawer.shiftId, [{ tender: 'cash', counted: 30000 }]);
    await expectError(close(shop, cashier.caller, drawer.shiftId, { float_kept: 30001 }), 'validation_failed', {
      field: 'float_kept',
      rule: 'max',
      expected: 30000,
    });
    await expectError(close(shop, cashier.caller, drawer.shiftId, { float_kept: 10000, bank_deposit: 20001 }), 'validation_failed', {
      field: 'bank_deposit',
      rule: 'max',
      expected: 20000,
    });
    await close(shop, cashier.caller, drawer.shiftId, { float_kept: 10000, bank_deposit: 15000 });
    const z = await getShift(shop, cashier.caller, drawer.shiftId);
    expect(z.movements.filter((m) => m.at_close).map((m) => [m.type, m.amount])).toEqual([
      ['bank_deposit', 15000],
      ['drop_to_safe', 5000],
    ]);
    expect(z.shift).toMatchObject({ float_kept: 10000 });

    await command(db(), shop.owner, 'update_settings', shop.shopId, { section: 'shifts', version: 1, values: { float_policy: 'empty' } });
    const next = await openShift(db(), shop, drawer.registerId, { as: cashier.caller, float: 10000 });
    await count(shop, cashier.caller, next.shift_id, [{ tender: 'cash', counted: 10000 }]);
    await expectError(close(shop, cashier.caller, next.shift_id, { float_kept: 1 }), 'validation_failed', {
      field: 'float_kept',
      rule: 'max',
      expected: 0,
    });
    await close(shop, cashier.caller, next.shift_id);
    expect(await shiftCash(db(), next.shift_id)).toBe(0);
  });

  it('the count replays by its key and takes nothing after it', async () => {
    const t = await team();
    const { shop, cashier } = t;
    const drawer = await till(db(), shop, { as: cashier.caller });
    const key = uuid();
    const first = await count(shop, cashier.caller, drawer.shiftId, [{ tender: 'cash', counted: 0 }], key);
    const again = await count(shop, cashier.caller, drawer.shiftId, [{ tender: 'cash', counted: 0 }], key);
    expect(again.data).toEqual(first.data);
    expect(again.meta.replayed).toBe(true);
    // The ledger refuses what the commands refuse (invariant 7).
    await expect(
      db().sql(
        `insert into app.cash_movements (shop_id, branch_id, shift_id, type, direction, amount, reason)
         values ($1, $2, $3, 'paid_in', 'in', 100, 'x')`,
        [shop.shopId, shop.branchId, drawer.shiftId],
      ),
    ).rejects.toMatchObject({ message: 'shift_counted' });
    await close(shop, cashier.caller, drawer.shiftId);
    await expect(db().sql(`update app.shifts set float_kept = 5 where id = $1`, [drawer.shiftId])).rejects.toMatchObject({
      message: 'shift_closed',
    });
  });
});

describe('read-only mode (1.9)', () => {
  it('a lapsed shop sells nothing, but counts and closes its shifts', async () => {
    const t = await team();
    const { shop, cashier } = t;
    const drawer = await till(db(), shop, { as: cashier.caller, float: 5000 });
    await sell(db(), shop, drawer, [{ variant_id: t.charger, qty: 1 }], { as: cashier.caller });
    await setClock(db(), { frozenAt: plus(shop.trialEndsAt, 1000) });
    await expectError(
      sell(db(), shop, drawer, [{ variant_id: t.charger, qty: 1 }], { as: cashier.caller, payments: [{ tender: 'cash', amount: 10000 }] }),
      'subscription_read_only',
      { command: 'complete_sale' },
    );
    await expectError(move(shop, cashier.caller, drawer.shiftId, { type: 'paid_in', amount: 100 }), 'subscription_read_only');
    await expectError(openShift(db(), shop, drawer.registerId), 'subscription_read_only');
    await count(shop, cashier.caller, drawer.shiftId, [{ tender: 'cash', counted: 15000 }]);
    await close(shop, cashier.caller, drawer.shiftId, { float_kept: 5000 });
    expect((await getShift(shop, cashier.caller, drawer.shiftId)).shift.status).toBe('closed');
  });
});

describe('reports', () => {
  it('list_shifts: newest first, with their invoices and variance', async () => {
    const t = await team();
    const { shop, cashier, manager } = t;
    const a = await till(db(), shop, { as: cashier.caller });
    await sell(db(), shop, a, [{ variant_id: t.charger, qty: 2 }], { as: cashier.caller });
    await count(shop, cashier.caller, a.shiftId, [{ tender: 'cash', counted: 19500 }]);
    await close(shop, manager.caller, a.shiftId);
    const b: Till = await till(db(), shop, { as: cashier.caller });
    await sell(db(), shop, b, [{ variant_id: t.charger, qty: 1 }], { as: cashier.caller });
    type Row = { id: string; status: string; sales: number; variance: number | null; opened_by: string };
    const list = async (params: { [key: string]: Json } = {}) =>
      (await query<{ items: Row[] }>(db(), manager.caller, 'list_shifts', shop.shopId, params)).data.items;
    expect((await list()).map((s) => [s.id, s.status, s.sales, s.variance])).toEqual([
      [b.shiftId, 'open', 10000, null],
      [a.shiftId, 'closed', 20000, -500],
    ]);
    expect((await list({ status: 'closed' })).map((s) => s.id)).toEqual([a.shiftId]);
    expect((await list({ register_id: b.registerId })).map((s) => s.id)).toEqual([b.shiftId]);
    await expectError(query(db(), cashier.caller, 'list_shifts', shop.shopId), 'permission_denied');
  });

  it('get_today: each section answers to its permission', async () => {
    const t = await team(await vatShop(db()));
    const { shop, cashier, manager } = t;
    const drawer = await till(db(), shop, { as: cashier.caller });
    await sell(db(), shop, drawer, [{ variant_id: t.charger, qty: 3, discount: { kind: 'amount', value: 1500 } }], { as: cashier.caller });
    type Today = {
      sales: { count: number; amount: number; net: number; vat: number; avg_ticket: number } | null;
      by_tender: Json[] | null;
      profit: number | null;
      open_shifts: { id: string; register: string; opened_by: string }[];
      pending_approvals: number | null;
      einvoicing: { unreported_over_12h: number; rejected: number } | null;
      repairs: null;
    };
    const today = async (as: Caller) => (await query<Today>(db(), as, 'get_today', shop.shopId, own(shop))).data;
    const seen = await today(manager.caller);
    // 285.00 with VAT inside: net 247.83, VAT 37.17; the cost 3 × 40.00.
    expect(seen.sales).toEqual({ count: 1, amount: 28500, net: 24783, vat: 3717, avg_ticket: 28500 });
    expect(seen.profit).toBe(24783 - 12000);
    expect(seen.open_shifts).toEqual([expect.objectContaining({ id: drawer.shiftId, opened_by: 'cashier' })]);
    expect(seen.pending_approvals).toBe(0);
    expect(seen.repairs).toBeNull();
    const blind = await today(cashier.caller);
    expect(blind).toMatchObject({ sales: null, by_tender: null, profit: null, pending_approvals: null, einvoicing: null });
    expect(blind.open_shifts).toHaveLength(1);
    expect((await today(shop.owner)).einvoicing).toEqual({ unreported_over_12h: 0, rejected: 0 });
  });
});
