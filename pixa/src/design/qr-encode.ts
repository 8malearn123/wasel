import { correction, generate } from 'lean-qr';

/** A QR code as one SVG path: a unit square per dark module, runs on a row merged. */
export interface QrPath {
  /** Modules on a side, without the quiet zone. */
  size: number;
  /** For `<path d>` in a `0 0 size size` box. */
  path: string;
}

/**
 * Encodes `text` (an e-invoice's TLV in base64, a link) at correction level
 * M or better. lean-qr is small (about 7 KB) and loads with this module, a
 * chunk of its own (./qr-code.tsx): no screen pays for it until a code shows.
 */
export function encodeQr(text: string): QrPath {
  const code = generate(text, { minCorrectionLevel: correction.M });
  const parts: string[] = [];
  for (let y = 0; y < code.size; y += 1) {
    let x = 0;
    while (x < code.size) {
      if (!code.get(x, y)) {
        x += 1;
        continue;
      }
      const start = x;
      while (x < code.size && code.get(x, y)) x += 1;
      parts.push(`M${start} ${y}h${x - start}v1h${start - x}z`);
    }
  }
  return { size: code.size, path: parts.join('') };
}
