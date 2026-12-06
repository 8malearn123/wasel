// The four invariants the spike must prove, with the SAME assertions on
// PGlite and on Postgres 17 (SPIKE_BACKEND=pglite|pg17).
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest'
import { randomUUID } from 'node:crypto'
import { openBackend, type Backend } from './harness.ts'
import { newShop, receive, rpcError, sellParams } from './fixtures.ts'

let b: Backend

beforeAll(async () => {
  b = await openBackend()
})
afterAll(async () => {
  await b?.close()
})
// Plan 3.6: after every test the invariant checker must come back empty.
afterEach(async () => {
  const v = await b.admin(`select invariant, detail from private.invariant_violations()`)
  expect(v.rows).toEqual([])
})

describe('shop isolation', () => {
  test('another shop cannot list, read or sell my units', async () => {
    const a = await newShop(b)
    const other = await newShop(b)
    const unit = await receive(b, a, 'RUH')

    // My own view.
    const mine = await b.rpc<unknown[]>('list_units', { shop_id: a.shopId }, a.owner)
    expect(mine).toHaveLength(1)

    // The other owner: RLS hides the rows (empty list, not an error)...
    const otherShops = await b.rpc<{ shop_id: string }[]>('my_shops', {}, other.owner)
    expect(otherShops.map((x) => x.shop_id)).toEqual([other.shopId])
    expect(await b.rpc('list_units', { shop_id: a.shopId }, other.owner)).toEqual([])
    expect(await b.rpc('list_invoices', { shop_id: a.shopId }, other.owner)).toEqual([])
    // ...the command refuses without saying whether the shop exists...
    const e = await rpcError(() => b.rpc('sell_unit', sellParams(a, 'RUH', unit), other.owner))
    expect(e.key).toBe('shop.not_member')
    // ...and raw SQL as `authenticated` sees nothing either.
    const raw = await b.asRole(other.owner, (q) =>
      q(`select count(*)::int as n from app.device_units where shop_id = $1`, [a.shopId]),
    )
    expect(raw.rows[0].n).toBe(0)
    const own = await b.asRole(a.owner, (q) =>
      q(`select count(*)::int as n from app.device_units where shop_id = $1`, [a.shopId]),
    )
    expect(own.rows[0].n).toBe(1)

    // A visitor cannot call commands at all (EXECUTE not granted to anon).
    const anon = await rpcError(() => b.rpc('list_units', { shop_id: a.shopId }, { claims: null }))
    expect(anon.key).toBe('db.42501')
    // ...but can call the one allow-listed function.
    const info = await b.rpc<{ server_version_num: number }>('public_info', {}, { claims: null })
    expect(info.server_version_num).toBe(b.serverVersionNum)
  })
})

describe('a unit sells once', () => {
  test('retrying with the same idempotency key replays, never double-sells', async () => {
    const s = await newShop(b)
    const unit = await receive(b, s, 'RUH', 420_000)
    const key = randomUUID()
    const params = sellParams(s, 'RUH', unit, key)

    const first = await b.rpc<Record<string, unknown>>('sell_unit', params, s.owner)
    expect(first).toMatchObject({ number: 1, code: 'RUH-000001', total_halalas: 420_000, replayed: false })

    // Same request again (lost response, retry after leader change...): same answer.
    const again = await b.rpc<Record<string, unknown>>('sell_unit', params, s.owner)
    expect(again).toMatchObject({ invoice_id: first.invoice_id, number: 1, replayed: true })

    // Key order/spacing does not matter: jsonb canonicalises before hashing.
    const reordered = JSON.parse(
      `{"idempotency_key":"${key}","unit_id":"${unit}","branch_id":"${s.branch.RUH}","shop_id":"${s.shopId}"}`,
    )
    const third = await b.rpc<Record<string, unknown>>('sell_unit', reordered, s.owner)
    expect(third.invoice_id).toBe(first.invoice_id)

    // A new key is a new sale: the unit is gone.
    const e1 = await rpcError(() => b.rpc('sell_unit', sellParams(s, 'RUH', unit), s.owner))
    expect(e1.key).toBe('unit.not_in_stock')

    // Same key, different request: refused, not silently replayed.
    const e2 = await rpcError(() =>
      b.rpc('sell_unit', { ...params, payments: [{ method: 'mada', amount_halalas: 420_000 }] }, s.owner),
    )
    expect(e2.key).toBe('idempotency.key_reused')

    const counts = await b.admin(
      `select (select count(*)::int from app.invoices where shop_id = $1) as invoices,
              (select count(*)::int from app.invoice_lines where unit_id = $2) as lines,
              (select status from app.device_units where id = $2) as status`,
      [s.shopId, unit],
    )
    expect(counts.rows[0]).toEqual({ invoices: 1, lines: 1, status: 'sold' })
  })
})

describe('gapless numbering', () => {
  test('per-branch numbers have no gaps, even when sales fail midway', async () => {
    const s = await newShop(b)
    const ruh = await Promise.all([1, 2, 3].map(() => receive(b, s, 'RUH', 100_000)))
    const jed = await Promise.all([1, 2].map(() => receive(b, s, 'JED', 50_000)))

    await b.rpc('sell_unit', sellParams(s, 'RUH', ruh[0]), s.owner)
    // Fails AFTER the series row was locked and bumped (payments do not add up):
    // the whole transaction rolls back, so the number is not consumed.
    const bad = await rpcError(() =>
      b.rpc(
        'sell_unit',
        { ...sellParams(s, 'RUH', ruh[1]), payments: [{ method: 'cash', amount_halalas: 1 }] },
        s.owner,
      ),
    )
    expect(bad.key).toBe('sale.payment_mismatch')
    expect(bad.detail).toEqual({ total: 100_000, paid: 1 })
    await b.rpc('sell_unit', sellParams(s, 'JED', jed[0]), s.owner)
    await b.rpc('sell_unit', sellParams(s, 'RUH', ruh[1]), s.owner)
    await rpcError(() => b.rpc('sell_unit', sellParams(s, 'RUH', ruh[0]), s.owner)) // already sold
    await b.rpc('sell_unit', sellParams(s, 'RUH', ruh[2]), s.owner)
    await b.rpc('sell_unit', sellParams(s, 'JED', jed[1]), s.owner)

    const list = await b.rpc<{ code: string; branch_id: string; number: number }[]>(
      'list_invoices',
      { shop_id: s.shopId },
      s.owner,
    )
    const by = (id: string) => list.filter((i) => i.branch_id === id).map((i) => i.code)
    expect(by(s.branch.RUH)).toEqual(['RUH-000001', 'RUH-000002', 'RUH-000003'])
    expect(by(s.branch.JED)).toEqual(['JED-000001', 'JED-000002'])
  })
})

describe('error keys', () => {
  test('P0001 errors surface as RpcError { key, code, detail }', async () => {
    const s = await newShop(b)
    const unit = await receive(b, s, 'RUH')

    const invalid = await rpcError(() =>
      b.rpc('sell_unit', { ...sellParams(s, 'RUH', unit), unit_id: 'not-a-uuid' }, s.owner),
    )
    expect(invalid).toMatchObject({ key: 'input.invalid', code: 'P0001', detail: { field: 'unit_id' }, retryable: false })

    const imei = (await b.admin(`select imei from app.device_units where id = $1`, [unit])).rows[0].imei
    const dup = await rpcError(() => receive(b, s, 'JED', 1000, String(imei)))
    expect(dup).toMatchObject({ key: 'unit.imei_taken', detail: { imei } })

    const tech = await b.newUser('tech')
    await b.rpc('add_member', { shop_id: s.shopId, user_id: tech.userId, role: 'technician' }, s.owner)
    const forbidden = await rpcError(() => b.rpc('sell_unit', sellParams(s, 'RUH', unit), tech))
    expect(forbidden).toMatchObject({ key: 'auth.forbidden', detail: { role: 'technician', allowed: ['owner', 'cashier'] } })

    const noSub = await rpcError(() =>
      b.rpc('create_shop', { name: 'x' }, { claims: { role: 'authenticated' } as never }),
    )
    expect(noSub.key).toBe('auth.required')

    const unknown = await rpcError(() => b.rpc('drop_everything', {}, s.owner))
    expect(unknown.key).toBe('rpc.unknown_function')

    // The original driver error is kept as `cause` for logging.
    const cause = invalid.cause as { code: string; message: string; detail: string }
    expect(cause.code).toBe('P0001')
    expect(cause.message).toBe('input.invalid')
    expect(JSON.parse(cause.detail)).toEqual({ field: 'unit_id' })
  })
})
