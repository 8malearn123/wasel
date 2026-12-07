import { describe, expect, it } from 'vitest';
import { newIdempotencyKey, stableJson } from './idempotency';

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('newIdempotencyKey', () => {
  it('is a UUIDv7 that starts with the milliseconds (RFC 9562)', () => {
    const ms = Date.parse('2026-12-07T09:00:00.123Z');
    const key = newIdempotencyKey(ms);
    expect(key).toMatch(UUID_V7);
    expect(key.replace(/-/g, '').slice(0, 12)).toBe(ms.toString(16).padStart(12, '0'));
  });

  it('is new every time, and sorts by time', () => {
    const ms = Date.parse('2026-12-07T09:00:00Z');
    const same = new Set(Array.from({ length: 100 }, () => newIdempotencyKey(ms)));
    expect(same.size).toBe(100);
    const later = newIdempotencyKey(ms + 1);
    expect([...same].every((key) => key < later)).toBe(true);
  });
});

describe('stableJson', () => {
  it('is the same whatever order the fields were written in, at every depth', () => {
    const a = stableJson({ version: 2, shop_id: 's', lines: [{ qty: 1, sku: 'A' }], meta: { z: 1, a: null } });
    const b = stableJson({ meta: { a: null, z: 1 }, lines: [{ sku: 'A', qty: 1 }], shop_id: 's', version: 2 });
    expect(a).toBe(b);
    expect(a).toBe('{"lines":[{"qty":1,"sku":"A"}],"meta":{"a":null,"z":1},"shop_id":"s","version":2}');
  });

  it('keeps the order of arrays, and leaves out undefined fields', () => {
    expect(stableJson([3, 1, 2])).toBe('[3,1,2]');
    expect(stableJson({ a: 1, b: undefined })).toBe(stableJson({ a: 1 }));
    expect(stableJson({ a: [1, 2] })).not.toBe(stableJson({ a: [2, 1] }));
  });
});
