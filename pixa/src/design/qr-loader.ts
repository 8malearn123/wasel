import type { QrPath } from './qr-encode';

/** Draws a QR code: its modules as one SVG path (./qr-encode.ts, a chunk of its own). */
export type QrEncoder = (text: string) => QrPath;

let encoder: QrEncoder | null = null;
let loading: Promise<QrEncoder> | null = null;

/**
 * Fetches the encoder's chunk ahead of the first code. Selling calls it when
 * a sale completes, so the receipt's code draws at once and prints with it.
 * Resolves false when the chunk cannot load (offline on a first visit).
 */
export function preloadQrCode(): Promise<boolean> {
  loading ??= import('./qr-encode').then((module) => (encoder = module.encodeQr));
  return loading.then(
    () => true,
    () => {
      loading = null;
      return false;
    },
  );
}

/** Whether a code draws at once (its chunk is here). */
export function qrCodeReady(): boolean {
  return encoder !== null;
}

/** The encoder, once its chunk is here. */
export function qrEncoder(): QrEncoder | null {
  return encoder;
}
