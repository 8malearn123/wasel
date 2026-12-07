import { describe, expect, it } from 'vitest';
import { createPort } from '../../port';
import { RpcError, type Json } from '../../rpc-error';
import { createSupabaseAdapter, supabaseError, type SupabaseError, type SupabaseRpcClient } from './adapter';

type Answer = { data: unknown; error: SupabaseError | null; status?: number } | Error;

/** supabase-js's client, as far as the adapter uses it: records each call, answers from a list. */
function fakeClient(...answers: Answer[]) {
  const calls: { schema: string; fn: string; args: { p: Json } }[] = [];
  const client: SupabaseRpcClient = {
    schema: (schema) => ({
      rpc: (fn, args) => {
        calls.push({ schema, fn, args });
        const answer = answers.shift() ?? new Error('no answer left');
        return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
      },
    }),
  };
  return { client, calls };
}

async function rejection(promise: Promise<unknown>): Promise<RpcError> {
  try {
    await promise;
  } catch (e) {
    expect(e).toBeInstanceOf(RpcError);
    return e as RpcError;
  }
  throw new Error('expected a rejection');
}

const ENVELOPE = { data: { name: 'النخبة' }, meta: { server_time: '2026-12-07T09:00:00Z' } };

describe('createSupabaseAdapter', () => {
  it('calls api.<name> with the input as p, and answers with the envelope', async () => {
    const { client, calls } = fakeClient({ data: ENVELOPE, error: null, status: 200 });
    await expect(createSupabaseAdapter(client).call('get_shop', { shop_id: 's' })).resolves.toEqual(ENVELOPE);
    expect(calls).toEqual([{ schema: 'api', fn: 'get_shop', args: { p: { shop_id: 's' } } }]);
  });

  it('reads a raised error, and one the function committed (a wrong PIN, D26), the same way', async () => {
    const { client } = fakeClient(
      { data: null, error: { code: 'P0001', message: 'version_conflict', details: '{"entity": "shop"}', hint: null }, status: 400 },
      { data: null, error: { code: 'PXA01', message: 'approval_invalid', details: '{"attempts_left": 4}', hint: null }, status: 403 },
    );
    const adapter = createSupabaseAdapter(client);
    expect(await rejection(adapter.call('update_shop_profile', {}))).toMatchObject({
      key: 'version_conflict',
      code: 'P0001',
      details: { entity: 'shop' },
    });
    expect(await rejection(adapter.call('update_shop_profile', {}))).toMatchObject({
      key: 'approval_invalid',
      details: { attempts_left: 4 },
    });
  });

  it('is network_unavailable when the request never reached the server', async () => {
    const offline = new TypeError('Failed to fetch');
    const { client } = fakeClient(offline);
    const error = await rejection(createSupabaseAdapter(client).call('get_shop', {}));
    expect(error).toMatchObject({ key: 'network_unavailable', code: 'PORT', details: { message: 'Failed to fetch' } });
    expect(error.cause).toBe(offline);
  });

  it('hands retry_conflict to the port, which sends it again with the same key', async () => {
    const conflict = { code: '40001', message: 'could not serialize access', details: null, hint: null };
    const { client, calls } = fakeClient({ data: null, error: conflict, status: 409 }, { data: ENVELOPE, error: null, status: 200 });
    const port = createPort(createSupabaseAdapter(client), { sleep: () => Promise.resolve() });
    await expect(port.rpc('create_role', { name: 'x' })).resolves.toEqual(ENVELOPE);
    const keys = calls.map((c) => (c.args.p as { idempotency_key?: string }).idempotency_key);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });
});

describe('supabaseError', () => {
  it('is network_unavailable for a failed fetch: no code, status 0 or none', () => {
    expect(supabaseError({ message: 'TypeError: Failed to fetch' }, 0)).toMatchObject({ key: 'network_unavailable' });
    expect(supabaseError({ message: 'TypeError: Failed to fetch' }, undefined)).toMatchObject({ key: 'network_unavailable' });
  });

  it('is internal_error for an answer without a code, keeping the status', () => {
    expect(supabaseError({ message: 'Bad Gateway' }, 502)).toMatchObject({
      key: 'internal_error',
      code: 'PORT',
      details: { message: 'Bad Gateway', status: 502 },
    });
  });

  it('maps the SQLSTATE as contracts 1.3 says', () => {
    expect(supabaseError({ code: '42501', message: 'permission denied for function x' }, 403)).toMatchObject({
      key: 'permission_denied',
      retryable: false,
    });
    expect(supabaseError({ code: '40P01', message: 'deadlock detected' }, 409)).toMatchObject({
      key: 'retry_conflict',
      retryable: true,
    });
  });
});
