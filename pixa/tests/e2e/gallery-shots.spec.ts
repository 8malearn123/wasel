import path from 'node:path';
import { test } from '@playwright/test';

/**
 * Full-page screenshots of the gallery at the plan's widths (390, 834, 1180,
 * 1440), in light and dark, for review. Off unless PIXA_SHOTS_DIR says where
 * to write them:
 *
 *   PIXA_SHOTS_DIR=/tmp/shots npm run shots
 */
const shotsDir = process.env.PIXA_SHOTS_DIR;
const widths = [390, 834, 1180, 1440] as const;
const themes = ['light', 'dark'] as const;

test.describe('gallery screenshots', () => {
  test.skip(!shotsDir, 'Set PIXA_SHOTS_DIR to write the gallery screenshots (npm run shots).');

  for (const theme of themes) {
    for (const width of widths) {
      test(`${theme}, ${width}px`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/v2/dev/ui');
        await page.getByRole('heading', { level: 1, name: 'نظام التصميم' }).waitFor();
        await page.evaluate(async () => {
          await document.fonts.ready;
        });
        await page.screenshot({
          path: path.join(shotsDir ?? '.', `gallery-${width}-${theme}.png`),
          fullPage: true,
        });
      });
    }
  }
});
