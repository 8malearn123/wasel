import { describe, expect, it } from 'vitest';
import { RpcError } from '../../rpc-error.ts';
import { catalogFromRows, planCall, settle } from './rpc.ts';

const row = (name: string, volatility: 'i' | 's' | 'v') => ({
  name,
  volatility,
  anon: false,
  authenticated: true,
  service_role: false,
});

describe('catalogFromRows', () => {
  it('runs STABLE and IMMUTABLE functions read-only, as PostgREST does, whatever their security', () => {
    const catalog = catalogFromRows([row('get_shop', 's'), row('public_store', 's'), row('pure', 'i'), row('create_shop', 'v')]);
    expect(catalog.get('get_shop')?.kind).toBe('query');
    expect(catalog.get('public_store')?.kind).toBe('query');
    expect(catalog.get('pure')?.kind).toBe('query');
    expect(catalog.get('create_shop')).toEqual({ kind: 'command', roles: ['authenticated'] });
    const plan = planCall(catalog, 'public_store', {}, { claims: null });
    expect(plan.setupSql).toContain('transaction_read_only');
    expect(planCall(catalog, 'create_shop', {}, { claims: { sub: 'u' } }).setupSql).not.toContain('transaction_read_only');
  });
});

describe('settle', () => {
  const envelope = { data: { ok: true }, meta: { server_time: '2026-12-07T00:00:00Z' } };

  it('returns the envelope', () => {
    expect(settle('command', JSON.stringify(envelope), null)).toEqual(envelope);
  });

  it('throws the committed error the body carries', () => {
    const body = { code: 'P0001', message: 'approval_invalid', details: '{"attempts_left": 4}', hint: null };
    expect(() => settle('command', JSON.stringify(body), '403')).toThrow(
      expect.objectContaining({ name: 'RpcError', key: 'approval_invalid', details: { attempts_left: 4 } }) as Error,
    );
  });

  it.each([null, 'null', '"text"', '{"data": 1}'])('an error status without an error body (%s) is internal_error', (text) => {
    let thrown: unknown;
    try {
      settle('command', text, '500');
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(RpcError);
    expect(thrown).toMatchObject({ key: 'internal_error', code: 'PORT' });
  });

  it('a result that is not an envelope is internal_error', () => {
    expect(() => settle('query', null, null)).toThrow(expect.objectContaining({ key: 'internal_error' }) as Error);
  });
});
