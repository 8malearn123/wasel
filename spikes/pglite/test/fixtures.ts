// Test data built through the API itself, one fresh shop per test.
import { randomUUID } from 'node:crypto'
import type { Backend } from './harness.ts'
import { RpcError, type Json, type Session } from '../src/rpc.ts'

export interface ShopFixture {
  owner: Session & { userId: string }
  shopId: string
  branch: Record<string, string>
}

export async function newShop(b: Backend, codes = ['RUH', 'JED']): Promise<ShopFixture> {
  const owner = await b.newUser('owner')
  const out = await b.rpc<{ shop_id: string; branches: { id: string; code: string }[] }>(
    'create_shop',
    { name: `Shop ${randomUUID().slice(0, 6)}`, branches: codes.map((code) => ({ name: code, code })) },
    owner,
  )
  return {
    owner,
    shopId: out.shop_id,
    branch: Object.fromEntries(out.branches.map((x) => [x.code, x.id])),
  }
}

let imeiCounter = 0
export function nextImei(): string {
  imeiCounter += 1
  return `35${String(Date.now() % 1e9).padStart(9, '0')}${String(imeiCounter % 1e4).padStart(4, '0')}`
}

export async function receive(
  b: Backend,
  s: ShopFixture,
  code: string,
  price = 349_900,
  imei = nextImei(),
): Promise<string> {
  const r = await b.rpc<{ unit_id: string }>(
    'receive_unit',
    { shop_id: s.shopId, branch_id: s.branch[code], model: 'iPhone 17 256GB', imei, price_halalas: price },
    s.owner,
  )
  return r.unit_id
}

export function sellParams(s: ShopFixture, code: string, unitId: string, key = randomUUID()) {
  return { shop_id: s.shopId, branch_id: s.branch[code], unit_id: unitId, idempotency_key: key } satisfies Json
}

/** Run fn, expect an RpcError, return it. */
export async function rpcError(fn: () => Promise<unknown>): Promise<RpcError> {
  try {
    await fn()
  } catch (e) {
    if (e instanceof RpcError) return e
    throw new Error(`expected RpcError, got ${String(e)}`, { cause: e })
  }
  throw new Error('expected an RpcError, but the call succeeded')
}

/** Run fn, expect a raw driver error, return it. */
export async function rawError(fn: () => Promise<unknown>): Promise<Record<string, unknown>> {
  try {
    await fn()
  } catch (e) {
    return e as Record<string, unknown>
  }
  throw new Error('expected an error, but the statement succeeded')
}
