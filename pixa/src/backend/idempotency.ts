/**
 * Idempotency keys (contracts 1.4). One key per action of the user: made at
 * the first click, sent again with every retry and after a leader change, and
 * a new one only for a new action. UUIDv7, as 1.2 recommends: time-ordered,
 * so the database's unique index stays compact.
 */

const hex = (byte: number) => byte.toString(16).padStart(2, '0');

/** A UUIDv7 (RFC 9562): 48 bits of milliseconds, then randomness. */
export function newIdempotencyKey(now: number = Date.now()): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let ms = now;
  for (let i = 5; i >= 0; i--) {
    bytes[i] = ms % 256;
    ms = Math.floor(ms / 256);
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const h = [...bytes].map(hex).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * A value as JSON with its keys sorted: the same request, whatever the order
 * its fields were written in. Tells a retry from a new action.
 */
export function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item !== null && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : item,
  );
}
