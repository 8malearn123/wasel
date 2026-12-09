import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithDesign } from '@/test/render';
import { QrCode } from './qr-code';
import { preloadQrCode, qrCodeReady } from './qr-loader';
import { encodeQr } from './qr-encode';

describe('encodeQr', () => {
  it('draws the modules as one path, a run of a row in one square', () => {
    const code = encodeQr('AQ5QSVhBINmE2YTYrNmI2KfZhNin2Ko=');
    // A version's size: 17 and 4 per version.
    expect(code.size).toBeGreaterThanOrEqual(21);
    expect((code.size - 17) % 4).toBe(0);
    // The finder pattern's top row: seven dark modules from the corner, in one run.
    expect(code.path.startsWith('M0 0h7v1h-7z')).toBe(true);
  });
});

describe('QrCode', () => {
  it('holds its place until the encoder loads, then draws the code dark on light', async () => {
    renderWithDesign(<QrCode value="https://pixa.sa" label="رمز التحقق من الفاتورة" />);
    expect(screen.getByRole('img', { name: 'رمز التحقق من الفاتورة' }).hasAttribute('data-paper')).toBe(true);
    await waitFor(() => expect(screen.getByRole('img').tagName.toLowerCase()).toBe('svg'));
    expect(qrCodeReady()).toBe(true);
    expect(await preloadQrCode()).toBe(true);
    expect(screen.getByRole('img').querySelector('path')?.getAttribute('d')).toMatch(/^M\d+ \d+h\d+v1h-\d+z/);
  });
});
