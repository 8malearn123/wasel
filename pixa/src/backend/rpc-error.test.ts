import { describe, expect, it } from 'vitest';
import { errorFromBody, keyForSqlState, RpcError, toRpcError } from './rpc-error';

describe('keyForSqlState (contracts 1.3)', () => {
  it.each([
    ['P0001', 'imei_duplicate', 'imei_duplicate', false],
    ['PXA01', 'approval_invalid', 'approval_invalid', false],
    ['40001', 'could not serialize access', 'retry_conflict', true],
    ['40P01', 'deadlock detected', 'retry_conflict', true],
    ['42501', 'permission denied for table shops', 'permission_denied', false],
    ['57014', 'canceling statement due to statement timeout', 'timeout', false],
    ['23505', 'duplicate key value violates unique constraint', 'internal_error', false],
    ['XX000', 'internal error', 'internal_error', false],
  ])('%s is %s → %s', (code, message, key, retryable) => {
    expect(keyForSqlState(code, message)).toEqual({ key, retryable });
  });
});

describe('errorFromBody', () => {
  const body = (code: string, message: string, details: string | null) => ({ code, message, details, hint: null });

  it('reads a raised error’s details as JSON', () => {
    expect(errorFromBody(body('P0001', 'imei_duplicate', '{"imei": "356938035643809"}'))).toMatchObject({
      key: 'imei_duplicate',
      code: 'P0001',
      details: { imei: '356938035643809' },
      retryable: false,
    });
  });

  it('keeps details that are not JSON as text, and none as {}', () => {
    expect(errorFromBody(body('P0001', 'internal_error', 'not json')).details).toEqual({ text: 'not json' });
    expect(errorFromBody(body('P0001', 'internal_error', null)).details).toEqual({});
    expect(errorFromBody(body('P0001', 'internal_error', '')).details).toEqual({});
  });

  it('keeps Postgres’s own message for any other SQLSTATE, never its details', () => {
    const error = errorFromBody(body('23505', 'duplicate key value', 'Key (imei)=(1) already exists.'));
    expect(error).toMatchObject({ key: 'internal_error', code: '23505', details: { message: 'duplicate key value' } });
  });
});

describe('toRpcError', () => {
  it('passes an RpcError through', () => {
    const error = new RpcError('timeout', '57014', {}, false);
    expect(toRpcError(error)).toBe(error);
  });

  it('reads a driver’s error (PGlite, pg) by its SQLSTATE', () => {
    const thrown = Object.assign(new Error('approval_invalid'), { code: 'PXA01', detail: '{"attempts_left": 4}' });
    const error = toRpcError(thrown);
    expect(error).toMatchObject({ key: 'approval_invalid', code: 'PXA01', details: { attempts_left: 4 } });
    expect(error.cause).toBe(thrown);
  });

  it('makes anything else internal_error, keeping its message', () => {
    expect(toRpcError(Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }))).toMatchObject({
      key: 'internal_error',
      code: 'PORT',
      details: { message: 'socket hang up' },
    });
    expect(toRpcError('boom')).toMatchObject({ key: 'internal_error', code: 'PORT', details: { message: 'boom' } });
    expect(toRpcError(null)).toMatchObject({ key: 'internal_error', details: { message: 'null' } });
  });
});
