/**
 * PIXA's design tokens: the single source of truth.
 *
 * - `tokens.css` is generated from this file (`npm run tokens`).
 *   scripts/build-tokens.test.ts fails when the two disagree, so the CSS
 *   never drifts from what is tested.
 * - tokens.test.ts checks every pair in `contrastPairs`, in light and dark.
 * - The gallery (/v2/dev/ui) and `cn()`'s tailwind-merge config read it too.
 *
 * Light values are «الدرج» from docs/design/direction.md, unchanged. Dark uses
 * the same roles and is held to the same contrast floors.
 *
 * This module has no imports on purpose: `scripts/build-tokens.ts` runs it on
 * bare Node (type stripping), outside Vite.
 */

export const themes = ['light', 'dark'] as const;
export type Theme = (typeof themes)[number];

/** Every color role. Tailwind utilities are named after them: `bg-panel`, `text-ink-2`, `border-line-strong`. */
export const colorRoles = [
  'surface',
  'panel',
  'ink',
  'ink-2',
  'line',
  'line-strong',
  'navy',
  'navy-2',
  'navy-3',
  'on-navy',
  'on-navy-2',
  'on-navy-up',
  'act',
  'on-act',
  'ok',
  'ok-tint',
  'wait',
  'wait-tint',
  'bad',
  'bad-tint',
] as const;
export type ColorRole = (typeof colorRoles)[number];

export const palette: Record<Theme, Record<ColorRole, string>> = {
  light: {
    surface: '#F1F1F5',
    panel: '#FFFFFF',
    ink: '#17152B',
    'ink-2': '#66637A',
    line: '#E7E6ED',
    'line-strong': '#8C89A0',
    navy: '#1A1633',
    'navy-2': '#272249',
    'navy-3': '#3A3466',
    'on-navy': '#FBF8F5',
    'on-navy-2': '#ADA9C6',
    'on-navy-up': '#73D6A3',
    act: '#F04E1A',
    // direction.md writes the orange button's text in `ink`. Dark mode turns ink
    // light, which fails on orange (3.6), so the button text gets its own role.
    'on-act': '#17152B',
    ok: '#137049',
    'ok-tint': '#E4EDE7',
    wait: '#8F5700',
    'wait-tint': '#F2EAE2',
    bad: '#B3261E',
    'bad-tint': '#FAE8E5',
  },
  dark: {
    // A dim, slightly violet work surface; panels one step lighter, as white is in light.
    surface: '#141319',
    panel: '#1E1D26',
    ink: '#F1F0F6',
    'ink-2': '#A5A2B6',
    line: '#2D2B38',
    'line-strong': '#77748A',
    // Money stays navy and stays the darkest layer: a deep, saturated indigo
    // below the neutral surface, so the drawer still reads as «the navy».
    navy: '#0F0B2B',
    'navy-2': '#1E1945',
    'navy-3': '#332D63',
    'on-navy': '#FBF8F5',
    'on-navy-2': '#ADA9C6',
    'on-navy-up': '#73D6A3',
    // The brand orange and its dark text are the same in both themes.
    act: '#F04E1A',
    'on-act': '#17152B',
    ok: '#5CC896',
    'ok-tint': '#16302A',
    wait: '#E7A84F',
    'wait-tint': '#352819',
    bad: '#FF8A7F',
    'bad-tint': '#3E1F24',
  },
};

/**
 * Colors that are not roles of their own: the focus ring follows `ink` (and
 * `on-navy` inside a money surface, set in base.css); the scrim dims the page
 * behind dialogs and sheets.
 */
export const derivedColors = {
  focus: 'var(--color-ink)',
} as const;

export const scrim: Record<Theme, string> = {
  light: 'rgb(23 21 43 / 0.48)',
  dark: 'rgb(4 3 10 / 0.72)',
};

export type ContrastKind = 'text' | 'non-text';

/** WCAG 2.2 AA floors (direction.md, D16). */
export const contrastFloor: Record<ContrastKind, number> = { text: 4.5, 'non-text': 3 };

export interface ContrastPair {
  fg: ColorRole;
  bg: ColorRole;
  kind: ContrastKind;
  /** Where the pair comes from: direction.md's measured table, or a component that needs it. */
  source: 'direction' | 'components';
}

/**
 * Every foreground/background pair the UI may draw. The first group is
 * direction.md's table; the second covers pairs that components add.
 */
export const contrastPairs: readonly ContrastPair[] = [
  { fg: 'ink', bg: 'surface', kind: 'text', source: 'direction' },
  { fg: 'ink', bg: 'panel', kind: 'text', source: 'direction' },
  { fg: 'ink-2', bg: 'surface', kind: 'text', source: 'direction' },
  { fg: 'ink-2', bg: 'panel', kind: 'text', source: 'direction' },
  { fg: 'on-navy', bg: 'navy', kind: 'text', source: 'direction' },
  { fg: 'on-navy-2', bg: 'navy', kind: 'text', source: 'direction' },
  { fg: 'on-navy-2', bg: 'navy-2', kind: 'text', source: 'direction' },
  { fg: 'on-navy-up', bg: 'navy', kind: 'text', source: 'direction' },
  { fg: 'on-act', bg: 'act', kind: 'text', source: 'direction' },
  { fg: 'ok', bg: 'ok-tint', kind: 'text', source: 'direction' },
  { fg: 'wait', bg: 'wait-tint', kind: 'text', source: 'direction' },
  { fg: 'bad', bg: 'bad-tint', kind: 'text', source: 'direction' },
  { fg: 'ok', bg: 'panel', kind: 'text', source: 'direction' },
  { fg: 'wait', bg: 'panel', kind: 'text', source: 'direction' },
  { fg: 'bad', bg: 'panel', kind: 'text', source: 'direction' },
  { fg: 'line-strong', bg: 'panel', kind: 'non-text', source: 'direction' },
  { fg: 'act', bg: 'panel', kind: 'non-text', source: 'direction' },
  { fg: 'act', bg: 'surface', kind: 'non-text', source: 'direction' },

  // Text on the navy elements inside a money surface (the customer card, the payment choice).
  { fg: 'on-navy', bg: 'navy-2', kind: 'text', source: 'components' },
  // Status text straight on the work surface («في المخزون»), and errors under fields.
  { fg: 'ok', bg: 'surface', kind: 'text', source: 'components' },
  { fg: 'wait', bg: 'surface', kind: 'text', source: 'components' },
  { fg: 'bad', bg: 'surface', kind: 'text', source: 'components' },
  // The selected tab and the tooltip: panel-colored text on ink.
  { fg: 'panel', bg: 'ink', kind: 'text', source: 'components' },
  // The selected payment choice on a money surface: navy text on on-navy.
  { fg: 'navy', bg: 'on-navy', kind: 'text', source: 'components' },
  // Field borders where a field sits on the surface rather than on a panel.
  { fg: 'line-strong', bg: 'surface', kind: 'non-text', source: 'components' },
  // Already covered by the text pairs above, at the stricter 4.5: the focus
  // ring (ink on surface and panel, on-navy on navy) and LifeLine's squares
  // (filled in ink, hollow outlined in ink-2, on a panel).
];

export const font = {
  family: 'Noto Kufi Arabic',
  fallback: 'system-ui, sans-serif',
  weights: { normal: 400, medium: 500, semibold: 600 },
} as const;

/** Line heights by use (direction.md): Arabic text, headings, big numbers. */
export const lineHeights = { text: 1.6, heading: 1.3, number: 1.1 } as const;

/**
 * The type scale in px (direction.md). Utilities are `text-12` … `text-40`.
 * 15 is body text, 13 secondary, 12 the smallest allowed, 40 only for the
 * total in the sale and the drawer.
 */
export const typeScale = [
  { size: 12, lineHeight: lineHeights.text },
  { size: 13, lineHeight: lineHeights.text },
  { size: 15, lineHeight: lineHeights.text },
  { size: 17, lineHeight: lineHeights.text },
  { size: 20, lineHeight: lineHeights.heading },
  { size: 28, lineHeight: lineHeights.heading },
  { size: 40, lineHeight: lineHeights.number },
] as const;
export type TextSize = (typeof typeScale)[number]['size'];

/** Letter spacing for digit runs that are read one by one (IMEI). */
export const tracking = { digits: '0.03em' } as const;

/** Tailwind's spacing unit: `p-1` is 4px, `p-4` 16px. */
export const spacingUnitPx = 4;
/** The spacing grid in px (direction.md). check-design keeps padding, margin and gap on it. */
export const spacingScale = [4, 8, 12, 16, 20, 24, 32, 40, 48] as const;

/**
 * Corner radii by level (direction.md), as `rounded-8` … `rounded-22`:
 * 8 tags and counters; 12 buttons, fields and menu items; 18 panels;
 * 22 money surfaces and popup sheets. `rounded-pixel` is the logo square's
 * corner, for LifeLine's squares only.
 */
export const radii = { 8: '8px', 12: '12px', 18: '18px', 22: '22px', pixel: '20%' } as const;

/**
 * The one shadow, for floating layers only (menus, sheets, dialogs, tooltips).
 * The hairline in `line` keeps a floating panel apart from a panel under it,
 * which matters most in dark, where shadows barely show.
 */
export const shadowFloat = '0 0 0 1px var(--color-line), 0 12px 32px -8px var(--float-shade)';
export const floatShade: Record<Theme, string> = {
  light: 'rgb(23 21 43 / 0.22)',
  dark: 'rgb(0 0 0 / 0.56)',
};

/** Motion (direction.md): state changes and opening sheets. Both stop under «reduce motion». */
export const motion = {
  stateMs: 150,
  sheetMs: 250,
  easing: 'cubic-bezier(0.2, 0, 0, 1)',
} as const;

/** Breakpoints in px. lg is ia.md's navigation step: the tab bar below 1024, the sidebar from it. */
export const breakpoints = { sm: 640, md: 768, lg: 1024, xl: 1280 } as const;

/**
 * Max widths: dialogs, a readable text measure, a page, and a side sheet.
 * Also the container-query steps a screen lays out by (`@container`, then
 * `@prose:` or `@split:`), since the sidebar takes 240px from 1024px on:
 * `split` is where a main column and a side panel (a bill, a summary) fit
 * side by side, 1180px and up with the sidebar (its screens are 876px wide
 * there, inside the frame's padding).
 */
export const containers = { dialog: 448, prose: 640, split: 864, page: 1200, sheet: 448 } as const;

/**
 * The frame's fixed parts (ia.md, plan 2.5). Below lg the frame has a bottom
 * tab bar; toasts and the table's bulk bar sit above it on phones and tablets
 * (`bottom-above-tab-bar` in base.css), the iPhone home indicator included.
 */
export const frame = { tabBarPx: 64 } as const;

const rem = (px: number) => `${px / 16}rem`;

function colorBlock(theme: Theme, indent: string): string {
  return colorRoles.map((role) => `${indent}--color-${role}: ${palette[theme][role]};`).join('\n');
}

function darkBlock(indent: string): string {
  return [
    `${indent}color-scheme: dark;`,
    colorBlock('dark', indent),
    `${indent}--color-scrim: ${scrim.dark};`,
    `${indent}--float-shade: ${floatShade.dark};`,
  ].join('\n');
}

/**
 * Paper (data-paper): a receipt or an invoice, and a QR code, are dark on
 * light whatever the theme, on screen as when printed. The focus ring is set
 * again, so it follows the paper's ink rather than the page's.
 */
function paperBlock(indent: string): string {
  return [
    `${indent}color-scheme: light;`,
    colorBlock('light', indent),
    `${indent}--color-focus: ${derivedColors.focus};`,
    `${indent}--color-scrim: ${scrim.light};`,
    `${indent}--float-shade: ${floatShade.light};`,
  ].join('\n');
}

/** tokens.css, as written by `npm run tokens`. */
export function renderTokensCss(): string {
  const i = '  ';
  return `/*
 * Generated from tokens.ts by \`npm run tokens\`. Do not edit by hand: change
 * tokens.ts and run it again. scripts/build-tokens.test.ts fails when the two
 * disagree.
 *
 * Only PIXA's tokens exist: \`--*: initial\` removes Tailwind's defaults, so
 * bg-red-500, text-sm, rounded-lg or shadow-md produce no CSS at all.
 * \`static\` emits every variable, used by a utility or not, so the gallery and
 * inline styles can read any of them.
 */

@theme static {
${i}--*: initial;

${i}/* Colors (light; dark overrides them below) */
${colorBlock('light', i)}
${i}--color-focus: ${derivedColors.focus};
${i}--color-scrim: ${scrim.light};

${i}/* Type */
${i}--font-sans: "${font.family}", ${font.fallback};
${i}--default-font-family: var(--font-sans);
${i}--font-weight-normal: ${font.weights.normal};
${i}--font-weight-medium: ${font.weights.medium};
${i}--font-weight-semibold: ${font.weights.semibold};
${typeScale.map(({ size, lineHeight }) => `${i}--text-${size}: ${rem(size)};\n${i}--text-${size}--line-height: ${lineHeight};`).join('\n')}
${Object.entries(lineHeights).map(([name, value]) => `${i}--leading-${name}: ${value};`).join('\n')}
${i}--tracking-digits: ${tracking.digits};

${i}/* Spacing: a ${spacingUnitPx}px grid */
${i}--spacing: ${rem(spacingUnitPx)};

${i}/* Radii by level */
${Object.entries(radii).map(([name, value]) => `${i}--radius-${name}: ${value};`).join('\n')}

${i}/* The one shadow, for floating layers */
${i}--shadow-float: ${shadowFloat};

${i}/* Motion: \`transition\` takes the state duration; \`duration-sheet\` (base.css) the sheet's */
${i}--default-transition-duration: ${motion.stateMs}ms;
${i}--default-transition-timing-function: ${motion.easing};
${i}--duration-sheet: ${motion.sheetMs}ms;
${i}--ease-standard: ${motion.easing};
${i}--animate-spin: spin 1s linear infinite;

${i}@keyframes spin {
${i}${i}to {
${i}${i}${i}transform: rotate(360deg);
${i}${i}}
${i}}

${i}/* Layout */
${Object.entries(breakpoints).map(([name, px]) => `${i}--breakpoint-${name}: ${rem(px)};`).join('\n')}
${Object.entries(containers).map(([name, px]) => `${i}--container-${name}: ${rem(px)};`).join('\n')}
${i}--frame-tab-bar: ${rem(frame.tabBarPx)};
}

@layer theme {
${i}:root {
${i}${i}color-scheme: light;
${i}${i}--float-shade: ${floatShade.light};
${i}}

${i}/* Dark: chosen with data-theme="dark" on <html>, or by the system unless data-theme="light". */
${i}:root[data-theme="dark"] {
${darkBlock(i + i)}
${i}}

${i}@media (prefers-color-scheme: dark) {
${i}${i}:root:not([data-theme="light"]) {
${darkBlock(i + i + i)}
${i}${i}}
${i}}

${i}/* Paper: receipts, invoices and QR codes stay dark on light in either theme. */
${i}[data-paper] {
${paperBlock(i + i)}
${i}}
}
`;
}
