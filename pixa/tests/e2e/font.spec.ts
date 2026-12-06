import { expect, test } from '@playwright/test';

/**
 * D15: Noto Kufi Arabic's Latin digits all have the same advance width, with
 * no font feature switched on, so amounts line up and a changing total does
 * not shake. Checked with the real self-hosted font, in each weight PIXA uses.
 */
const FAMILY = 'Noto Kufi Arabic';
const DIGITS = '0123456789';
const WEIGHTS = [400, 500, 600] as const;

test('the self-hosted Noto Kufi Arabic gives the ten Latin digits one advance width', async ({ page, baseURL }) => {
  const fontUrls: string[] = [];
  page.on('requestfinished', (request) => {
    if (request.resourceType() === 'font') fontUrls.push(request.url());
  });
  await page.goto('/v2/');

  const weights = await page.evaluate(
    async ({ family, digits, weights }) => {
      const canvas = document.createElement('canvas').getContext('2d');
      if (!canvas) throw new Error('no 2D canvas');
      const results = [];
      for (const weight of weights) {
        const font = `${weight} 40px "${family}"`;
        // Loads the faces whose unicode-range covers the digits: the Latin subset.
        const faces = await document.fonts.load(font, digits);
        canvas.font = font;
        results.push({
          weight,
          loaded: faces.length > 0 && faces.every((face) => face.status === 'loaded'),
          // Ten of each digit, so a difference of a hundredth of a pixel per glyph still shows.
          widths: [...digits].map((digit) => canvas.measureText(digit.repeat(10)).width),
        });
      }
      return results;
    },
    { family: FAMILY, digits: DIGITS, weights: [...WEIGHTS] },
  );

  for (const { weight, loaded, widths } of weights) {
    expect(loaded, `${FAMILY} ${weight} did not load`).toBe(true);
    const [first = 0] = widths;
    expect(first).toBeGreaterThan(0);
    for (const [digit, width] of widths.entries()) {
      expect(width, `in ${FAMILY} ${weight}, ten «${digit}» measure ${width}px, ten «0» ${first}px`).toBeCloseTo(first, 2);
    }
  }

  // Self-hosted: every font file comes from PIXA's own build, none from a font CDN.
  expect(fontUrls.length).toBeGreaterThan(0);
  for (const url of fontUrls) {
    expect(url.startsWith(`${baseURL ?? ''}/v2/assets/`), url).toBe(true);
    expect(url).toMatch(/noto-kufi-arabic-(arabic|latin)-(400|500|600)-normal-[\w-]+\.woff2$/);
  }
});
