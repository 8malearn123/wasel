import { describe, expect, it } from 'vitest';
import { dataUrlOf, LOGO_MAX_BYTES, logoPath, logoProblem, sha256Hex } from './logo';

const SHOP = '00000000-0000-4000-8000-000000000001';

describe('logo', () => {
  it('takes a PNG, a JPG or a WebP, up to 1 MB', () => {
    expect(logoProblem({ type: 'image/png', size: 2048 })).toBeNull();
    expect(logoProblem({ type: 'image/jpeg', size: LOGO_MAX_BYTES })).toBeNull();
    expect(logoProblem({ type: 'image/webp', size: 1 })).toBeNull();
    expect(logoProblem({ type: 'image/png', size: LOGO_MAX_BYTES + 1 })).toBe('size');
    expect(logoProblem({ type: 'image/png', size: 0 })).toBe('size');
    expect(logoProblem({ type: 'image/svg+xml', size: 2048 })).toBe('type');
    expect(logoProblem({ type: 'application/pdf', size: 2048 })).toBe('type');
  });

  it('keeps it in the shop’s folder, by its SHA-256, in the shape create_attachment accepts', () => {
    const sha = 'a'.repeat(64);
    const path = logoPath(SHOP, sha, 'image/jpeg');
    expect(path).toBe(`${SHOP}/logo/${sha}.jpg`);
    // contracts, create_attachment: `<shop_id>/`, then segments of Latin letters, digits, `.`, `_` and `-`.
    expect(path).toMatch(new RegExp(`^${SHOP}(/[A-Za-z0-9][A-Za-z0-9._-]{0,127})+$`));
  });

  it('hashes the file’s bytes as lower-case hex', async () => {
    // SHA-256 of «abc» (FIPS 180-2).
    const sha = await sha256Hex(new Blob(['abc']));
    expect(sha).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('reads the picture as a data URL for its preview', async () => {
    expect(await dataUrlOf(new Blob(['abc'], { type: 'image/png' }))).toBe('data:image/png;base64,YWJj');
  });
});
