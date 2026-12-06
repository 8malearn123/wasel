import { describe, expect, it } from 'vitest';
import { contrastRatio, formatRatio, luminance, meetsFloor } from './contrast';
import {
  colorRoles,
  contrastFloor,
  contrastPairs,
  palette,
  themes,
  type ColorRole,
  type ContrastPair,
  type Theme,
} from './tokens';

describe('contrast (WCAG 2.2 AA)', () => {
  const cases = themes.flatMap((theme) => contrastPairs.map((pair) => ({ theme, pair })));

  it.each(cases)('$pair.fg on $pair.bg in $theme meets its floor', ({ theme, pair }: { theme: Theme; pair: ContrastPair }) => {
    const ratio = contrastRatio(palette[theme][pair.fg], palette[theme][pair.bg]);
    const floor = contrastFloor[pair.kind];
    expect(
      meetsFloor(ratio, floor),
      `${pair.fg} (${palette[theme][pair.fg]}) on ${pair.bg} (${palette[theme][pair.bg]}) in ${theme}: ` +
        `${formatRatio(ratio)}:1 is under the ${pair.kind} floor of ${floor}:1`,
    ).toBe(true);
  });

  it('decides on the unrounded ratio: 4.497 fails 4.5 even though it shows as 4.50', () => {
    expect(formatRatio(4.497)).toBe('4.50');
    expect(meetsFloor(4.497, 4.5)).toBe(false);
  });

  it('matches the WCAG formula at the extremes', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 10);
    expect(contrastRatio('#FFFFFF', '#000000')).toBeCloseTo(21, 10);
    expect(contrastRatio('#777777', '#777777')).toBe(1);
    expect(() => luminance('#FFF')).toThrow('#RRGGBB');
  });
});

describe('light palette', () => {
  // direction.md, «التباين المقيس»: light is «الدرج» unchanged, so the ratios are too.
  const measured: [ColorRole, ColorRole, string][] = [
    ['ink', 'surface', '15.82'],
    ['ink', 'panel', '17.82'],
    ['ink-2', 'surface', '5.13'],
    ['ink-2', 'panel', '5.78'],
    ['on-navy', 'navy', '16.45'],
    ['on-navy-2', 'navy', '7.68'],
    ['on-navy-2', 'navy-2', '6.57'],
    ['on-navy-up', 'navy', '9.84'],
    ['on-act', 'act', '4.93'],
    ['ok', 'ok-tint', '5.10'],
    ['wait', 'wait-tint', '5.00'],
    ['bad', 'bad-tint', '5.52'],
    ['ok', 'panel', '6.10'],
    ['wait', 'panel', '5.95'],
    ['bad', 'panel', '6.54'],
    ['line-strong', 'panel', '3.39'],
    ['act', 'panel', '3.61'],
    ['act', 'surface', '3.21'],
  ];

  it.each(measured)('%s on %s is %s:1, as direction.md measured', (fg, bg, ratio) => {
    expect(formatRatio(contrastRatio(palette.light[fg], palette.light[bg]))).toBe(ratio);
  });

  it('keeps the orange button’s text in the same ink as direction.md', () => {
    expect(palette.light['on-act']).toBe(palette.light.ink);
  });
});

describe('dark palette', () => {
  it('keeps money surfaces the darkest layer', () => {
    const navy = luminance(palette.dark.navy);
    for (const role of colorRoles.filter((name) => name !== 'navy')) {
      expect(navy, `navy must be darker than ${role} in dark`).toBeLessThan(luminance(palette.dark[role]));
    }
  });

  it('keeps the brand orange', () => {
    expect(palette.dark.act).toBe(palette.light.act);
  });

  it('turns the surfaces dark and the text light', () => {
    for (const role of ['surface', 'panel'] as const) {
      expect(luminance(palette.dark[role]), `${role} must be darker in dark than in light`).toBeLessThan(
        luminance(palette.light[role]),
      );
    }
    for (const role of ['ink', 'ink-2'] as const) {
      expect(luminance(palette.dark[role]), `${role} must be lighter in dark than in light`).toBeGreaterThan(
        luminance(palette.light[role]),
      );
    }
  });
});
