// Real concurrency. On Postgres 17 these calls run on separate connections
// and genuinely wait on row locks. On PGlite the same test passes too, but
// proves nothing: one connection runs one transaction at a time, so the
// calls are simply queued. This is the test plan's PG-only layer (plan 3.6).
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { randomUUID } from 'node:crypto'
import { openBackend, type Backend } from './harness.ts'
import { newShop, receive, sellParams } from './fixtures.ts'
import { RpcError } from '../src/rpc.ts'

let b: Backend
beforeAll(async () => {
  b = await openBackend()
})
afterAll(async () => {
  await b?.close()
})

const settle = (ps: Promise<unknown>[]) =>
  Promise.allSettled(ps).then((rs) =>
    rs.map((r) =>
      r.status === 'fulfilled' ? { ok: true, value: r.value } : { ok: false, key: (r.reason as RpcError).key },
    ),
  )

/** Hold a row lock in another transaction while `during` starts its calls. */
async function whileLocked<T>(unitId: string, during: () => Promise<T>[]): Promise<T[]> {
  let started!: Promise<T>[]
  await b.adminTx(async (q) => {
    await q(`select 1 from app.device_units where id = $1 for update`, [unitId])
    started = during()
    await new Promise((r) => setTimeout(r, 150)) // let them pile up on the lock
  })
  return (await settle(started)) as T[]
}

describe(`concurrency (meaningful on pg17 only)`, () => {
  test('two cashiers sell the same unit at once: exactly one wins', async () => {
    const s = await newShop(b)
    const unit = await receive(b, s, 'RUH')
    const out = (await whileLocked(unit, () => [
      b.rpc('sell_unit', sellParams(s, 'RUH', unit), s.owner),
      b.rpc('sell_unit', sellParams(s, 'RUH', unit), s.owner),
    ])) as unknown as { ok: boolean; key?: string }[]
    expect(out.filter((x) => x.ok)).toHaveLength(1)
    expect(out.filter((x) => !x.ok).map((x) => x.key)).toEqual(['unit.not_in_stock'])
  })

  test('the same request twice at once (double tap): one sale, one replay', async () => {
    const s = await newShop(b)
    const unit = await receive(b, s, 'RUH')
    const params = sellParams(s, 'RUH', unit, randomUUID())
    const out = (await whileLocked(unit, () => [
      b.rpc('sell_unit', params, s.owner),
      b.rpc('sell_unit', params, s.owner),
    ])) as unknown as { ok: boolean; value: { invoice_id: string; replayed: boolean } }[]
    expect(out.every((x) => x.ok)).toBe(true)
    expect(out[0].value.invoice_id).toBe(out[1].value.invoice_id)
    expect(out.map((x) => x.value.replayed).sort()).toEqual([false, true])
  })

  test('20 parallel sales in one branch get numbers 1..20, no gaps, no duplicates', async () => {
    const s = await newShop(b)
    const units = await Promise.all(Array.from({ length: 20 }, () => receive(b, s, 'RUH', 1000)))
    const out = await Promise.all(units.map((u) => b.rpc<{ number: number }>('sell_unit', sellParams(s, 'RUH', u), s.owner)))
    expect(out.map((x) => x.number).sort((x, y) => x - y)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1))
  })
})
