import { describe, expect, it } from 'vitest';
import type { ApiName } from './api.generated';
import { PixaError } from './pixa-error';
import { actingAs, createPort, withShopScope, type Adapter, type Change, type Envelope } from './port';
import { RpcError, type Json } from './rpc-error';

const ENVELOPE: Envelope = { data: { ok: true }, meta: { server_time: '2026-12-07T09:00:00Z' } };
const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SCOPE = { shopId: 'shop-1', branchId: 'branch-1' };

/** An adapter that records its calls and answers the nth with `answer(n)`: an envelope, or an error it throws. */
function fakeAdapter(answer: (n: number) => Envelope | Error = () => ENVELOPE, extra: Partial<Adapter> = {}) {
  const calls: { name: string; params: Record<string, Json> }[] = [];
  const adapter: Adapter = {
    call(name, params) {
      calls.push({ name, params: params as Record<string, Json> });
      const result = answer(calls.length);
      return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
    },
    ...extra,
  };
  return { adapter, calls };
}

async function rejection(promise: Promise<unknown>): Promise<PixaError> {
  try {
    await promise;
  } catch (e) {
    expect(e).toBeInstanceOf(PixaError);
    return e as PixaError;
  }
  throw new Error('expected a rejection');
}

const conflict = () => new RpcError('retry_conflict', '40001', {}, true);

describe('createPort', () => {
  it('calls only the database’s api endpoints', async () => {
    const { adapter, calls } = fakeAdapter();
    const error = await rejection(createPort(adapter).rpc('drop_everything' as ApiName));
    expect(error).toMatchObject({ key: 'internal_error', code: 'PORT', details: { endpoint: 'drop_everything', reason: 'not_in_api' } });
    expect(calls).toEqual([]);
  });

  it('serves the demo’s tools only through the demo’s adapter', async () => {
    const plain = fakeAdapter();
    expect(await rejection(createPort(plain.adapter).rpc('demo_reset'))).toMatchObject({ details: { reason: 'not_in_api' } });
    expect(plain.calls).toEqual([]);

    const demo = fakeAdapter(undefined, { demo: true });
    await expect(createPort(demo.adapter).rpc('demo_reset')).resolves.toEqual(ENVELOPE);
    expect(demo.calls.map((c) => c.name)).toEqual(['demo_reset']);
  });

  it('gives a command a UUIDv7 idempotency key, keeps the caller’s, and gives a query none', async () => {
    const { adapter, calls } = fakeAdapter();
    const port = createPort(adapter);
    await port.rpc('create_role', { name: 'كاشير الفرع' });
    await port.rpc('create_role', { name: 'كاشير الفرع', idempotency_key: 'the-caller’s' });
    await port.rpc('get_shop');
    expect(calls[0]?.params).toEqual({ name: 'كاشير الفرع', idempotency_key: expect.stringMatching(UUID_V7) as string });
    expect(calls[1]?.params.idempotency_key).toBe('the-caller’s');
    expect(calls[2]?.params).toEqual({});
  });

  it('leaves out fields that are undefined', async () => {
    const { adapter, calls } = fakeAdapter();
    await createPort(adapter).rpc('get_shop', { shop_id: 's', branch_id: undefined });
    expect(calls[0]?.params).toEqual({ shop_id: 's' });
  });

  it('sends retry_conflict again three times, with the same key, waiting longer each time', async () => {
    const waits: number[] = [];
    const { adapter, calls } = fakeAdapter((n) => (n <= 3 ? conflict() : ENVELOPE));
    const port = createPort(adapter, { sleep: (ms) => (waits.push(ms), Promise.resolve()) });
    await expect(port.rpc('update_shop_profile', { version: 1 })).resolves.toEqual(ENVELOPE);
    expect(waits).toEqual([50, 100, 200]);
    expect(new Set(calls.map((c) => c.params.idempotency_key)).size).toBe(1);
  });

  it('gives up after the third retry', async () => {
    const { adapter, calls } = fakeAdapter(() => conflict());
    const error = await rejection(createPort(adapter, { sleep: () => Promise.resolve() }).rpc('update_shop_profile'));
    expect(error).toMatchObject({ key: 'retry_conflict', code: '40001', retryable: true });
    expect(calls).toHaveLength(4);
  });

  it('turns what the database raised into a PixaError, once', async () => {
    // As PGlite throws it: the catalog key, the SQLSTATE, and the details as JSON text.
    const raised = Object.assign(new Error('not_found'), { code: 'P0001', detail: '{"entity": "role", "id": "r"}' });
    const { adapter, calls } = fakeAdapter(() => raised);
    const error = await rejection(createPort(adapter).rpc('delete_role', { role_id: 'r' }));
    expect(error).toMatchObject({ key: 'not_found', code: 'P0001', details: { entity: 'role', id: 'r' }, retryable: false });
    expect(error.message).toBe('لم نجد الدور.');
    expect(error.cause).toBe(raised);
    expect(calls).toHaveLength(1);
  });

  it('tells its listeners about committed commands, its own and other tabs’', async () => {
    let fromOtherTabs: ((change: Change) => void) | undefined;
    const { adapter } = fakeAdapter((n) => (n === 3 ? new RpcError('version_conflict', 'P0001', {}, false) : ENVELOPE), {
      subscribe(listener) {
        fromOtherTabs = listener;
        return () => undefined;
      },
    });
    const port = createPort(adapter);
    const changes: Change[] = [];
    const stop = port.onChange((change) => changes.push(change));

    await port.rpc('create_role', { name: 'x' });
    await port.rpc('get_shop');
    await rejection(port.rpc('update_shop_profile'));
    fromOtherTabs?.({ name: 'update_shop_profile', local: true });
    stop();
    await port.rpc('delete_role');

    expect(changes).toEqual([
      { name: 'create_role', local: true },
      { name: 'update_shop_profile', local: false },
    ]);
  });

  it('knows each endpoint’s kind', () => {
    const port = createPort(fakeAdapter().adapter);
    expect(port.kind('get_shop')).toBe('query');
    expect(port.kind('create_shop')).toBe('command');
  });
});

describe('the actor', () => {
  it('is the adapter’s, or none', () => {
    let actor = 'owner:0';
    const port = createPort(fakeAdapter(undefined, { actor: () => actor }).adapter);
    expect(port.actor()).toBe('owner:0');
    actor = 'cashier:0';
    expect(port.actor()).toBe('cashier:0');
    expect(createPort(fakeAdapter().adapter).actor()).toBeNull();
  });

  it('sends a call with `as` only while the adapter acts as it', async () => {
    let actor = 'owner:0';
    const { adapter, calls } = fakeAdapter(undefined, { actor: () => actor });
    const port = createPort(adapter);
    await expect(port.rpc('get_shop', {}, { as: 'owner:0' })).resolves.toEqual(ENVELOPE);

    actor = 'cashier:0';
    const error = await rejection(port.rpc('get_shop', {}, { as: 'owner:0' }));
    expect(error).toMatchObject({ key: 'internal_error', code: 'PORT', details: { reason: 'acting_as_another' }, retryable: false });
    // Without `as`, or with null: as whoever it acts as.
    await port.rpc('get_shop');
    await port.rpc('get_shop', {}, { as: null });
    expect(calls).toHaveLength(3);
  });

  it('checks again before each retry, and stops once the adapter acts as another', async () => {
    let actor = 'owner:0';
    const { adapter, calls } = fakeAdapter((n) => (n === 1 ? conflict() : ENVELOPE), { actor: () => actor });
    // The demo switches persona while the first try waits to be sent again.
    const port = createPort(adapter, { sleep: () => ((actor = 'cashier:0'), Promise.resolve()) });
    const error = await rejection(port.rpc('update_shop_profile', { version: 1 }, { as: 'owner:0' }));
    expect(error.details).toMatchObject({ reason: 'acting_as_another' });
    expect(calls).toHaveLength(1);
  });

  it('binds a port to an actor, unless a call says otherwise', async () => {
    let actor = 'owner:0';
    const { adapter, calls } = fakeAdapter(undefined, { actor: () => actor });
    const port = actingAs(createPort(adapter), 'owner:0');
    await port.rpc('get_shop');
    actor = 'cashier:0';
    expect((await rejection(port.rpc('get_shop'))).details).toMatchObject({ reason: 'acting_as_another' });
    await port.rpc('get_shop', {}, { as: null });
    await port.rpc('get_shop', {}, { as: 'cashier:0' });
    expect(calls).toHaveLength(3);
    expect(port.actor()).toBe('cashier:0');
    expect(actingAs(port, null)).toBe(port);
  });
});

describe('withShopScope', () => {
  it('adds the shop and the active branch to a member endpoint', () => {
    expect(withShopScope('get_shop', {}, SCOPE)).toEqual({ shop_id: 'shop-1', branch_id: 'branch-1' });
    expect(withShopScope('get_shop', {}, { shopId: 'shop-1', branchId: null })).toEqual({ shop_id: 'shop-1' });
  });

  it('lets the caller’s fields win, and leaves out undefined ones', () => {
    expect(withShopScope('get_shop', { shop_id: 'shop-2', note: undefined, version: 3 }, SCOPE)).toEqual({
      shop_id: 'shop-2',
      branch_id: 'branch-1',
      version: 3,
    });
  });

  it('adds nothing to the caller’s own endpoints, or outside a shop', () => {
    const params = { trade_name: 'محل' };
    expect(withShopScope('create_shop', params, SCOPE)).toBe(params);
    expect(withShopScope('get_session', {}, SCOPE)).toEqual({});
    expect(withShopScope('demo_reset', {}, SCOPE)).toEqual({});
    expect(withShopScope('get_shop', params, null)).toBe(params);
  });
});
