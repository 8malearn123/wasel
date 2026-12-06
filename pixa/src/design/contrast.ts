/**
 * WCAG 2.2 contrast ratio (relative luminance, sRGB), for the tokens' contrast
 * test and the gallery. Colors are 6-digit hex (`#RRGGBB`), as in tokens.ts.
 */

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** Relative luminance of a `#RRGGBB` color, from 0 (black) to 1 (white). */
export function luminance(hex: string): number {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) throw new Error(`Not a #RRGGBB color: ${hex}`);
  const [r, g, b] = match.slice(1).map((part) => channel(Number.parseInt(part, 16))) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The contrast ratio between two colors, from 1 to 21. Order does not matter. */
export function contrastRatio(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

/**
 * Rounded to 2 decimals, as direction.md reports ratios. Pass or fail is always
 * decided on the unrounded ratio (see `meetsFloor`).
 */
export function formatRatio(ratio: number): string {
  return ratio.toFixed(2);
}

export function meetsFloor(ratio: number, floor: number): boolean {
  return ratio >= floor;
}
