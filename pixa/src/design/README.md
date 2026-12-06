# design

PIXA's design system (plan 2.4): the «الدرج» direction from
[`docs/design/direction.md`](../../../docs/design/direction.md) as tokens,
components and lint rules. See it all, in Arabic, light and dark, at
**`/v2/dev/ui`** (`src/app/dev/`).

```tsx
import { Button, Money, MoneySurface, StatGroup, StatTile } from '@/design';
```

The app wraps everything in `<DesignProvider strings={…}>` once
(`src/app/providers.tsx`). It sets the text direction for Base UI, Lucide's
defaults (20px, stroke 1.75), the tooltip delay, and the few words the
components need (`strings.ts`). Components hard-code no user-facing text.
Tests use `renderWithDesign` from `src/test/render.tsx`.

## Tokens

`tokens.ts` is the single source: colors per theme, the contrast pairs, type,
spacing, radii, the shadow, motion, breakpoints and containers.

- `npm run tokens` writes `tokens.css` from it. Never edit `tokens.css` by
  hand: `scripts/build-tokens.test.ts` fails when the two disagree.
- `tokens.css` starts with `--*: initial`, so Tailwind's defaults are gone:
  `bg-red-500`, `text-sm`, `rounded-lg` and `shadow-md` produce no CSS, and
  ESLint reports them as unknown classes.
- Utilities are named after roles and sizes: `bg-panel`, `text-ink-2`,
  `border-line-strong`, `text-15`, `rounded-18`, `shadow-float`,
  `max-w-dialog`. Spacing is Tailwind's scale on a 4px unit (`p-4` = 16px).
- `tokens.test.ts` checks every pair in `contrastPairs` in light and dark: 4.5
  for text, 3 for borders and shapes (WCAG 2.2 AA). A failure names the pair,
  the theme, both colors and the ratio. Drawing a new pair (text on a tint,
  say)? Add it to `contrastPairs` first.

| Token | Values |
|---|---|
| Type | 12, 13, 15 (body), 17, 20, 28, 40 (totals only); line height 1.6 text, 1.3 headings, 1.1 big numbers; weights 400, 500, 600 |
| Spacing | 0, 4, 8, 12, 16, 20, 24, 32, 40, 48px (`*-0` … `*-12`) |
| Radii | `rounded-8` tags, `rounded-12` buttons and fields, `rounded-18` panels, `rounded-22` money surfaces and sheets, `rounded-pixel` LifeLine squares |
| Shadow | `shadow-float` only, for menus, dialogs, sheets and tooltips |
| Motion | `transition` takes 150ms (state changes); add `duration-sheet` for 250ms (dialogs and sheets). Everything stops under «reduce motion», the spinner included |

### Light and dark

Dark uses the same roles with other values, held to the same contrast floors.
Navy stays the darkest layer, so money surfaces still read as «the navy».

- The theme follows the system until chosen. `setThemeChoice('dark')` sets
  `data-theme="dark"` on `<html>` and keeps it in localStorage
  (`pixa2:theme`); `'system'` removes both. `main.tsx` applies the stored
  choice before the first render.
- Components never need `dark:`: the tokens switch by themselves. The `dark:`
  variant exists (it follows `data-theme`, then the system) for the rare
  exception, like the two logo files on the home page.

## Rules

From direction.md, enforced where a machine can:

1. **Navy is for money only.** Put money in `<MoneySurface>` (one per screen).
   Inside it, Button, Tabs, StatTile, ImeiChip and the focus ring switch to
   their navy forms through the `money:` variant.
2. **One orange button per area:** `variant="primary"`, the next action.
3. **Status colors only for status, on their tint:** `<StatusBadge>`.
4. **Money is an integer number of halalas** everywhere. Only `<Money>` and
   `formatMoney` turn it into text: Latin digits of one width, the real minus
   sign (U+2212) on the digits' left, the Riyal sign after.
5. **Touch targets are 44px or more** (`h-11`; `h-13` for the large size).
   The gallery's Playwright test checks every control on a phone.
6. **Icons from Lucide only**, at the provider's 20px and 1.75 stroke.
7. **One focus ring:** 2px, 2px away, in ink (on-navy on a money surface).
   It comes from `base.css`; do not remove outlines.
8. **Start and end, never left and right**, so screens mirror between Arabic
   and English: `ms-2`, `ps-4`, `start-0`, `text-start`, `rounded-s-12`.

### check-design

`npm run check:design` (`scripts/check-design.mjs`, in CI after ESLint) reads
every `.ts`, `.tsx` and `.css` file under `src/` and fails on:

| Rule | Fails on | Use instead |
|---|---|---|
| `color-literal` | `#fff`, `rgb()`, `hsl()`, `oklch()`… outside `tokens.ts` and `tokens.css` | a role: `bg-panel`, `var(--color-ink)` |
| `arbitrary-value` | `w-[13px]`, `w-(--x)`, `[mask-type:luminance]`, `[&>svg]:size-4`, `data-[state=open]:…` | a token, a named variant (`data-open:`), or an `@utility` in `base.css` |
| `physical-direction` | `ml-2`, `pr-4`, `left-0`, `text-right`, `border-l`, `rounded-r-12`, `margin-left`, `style={{ left }}` | `ms-2`, `pe-4`, `start-0`, `text-end`, `border-s`, `rounded-e-12`, `margin-inline-start` |
| `icon-library` | `react-icons`, `@heroicons/*`, `phosphor-react`, … | `lucide-react` |
| `second-spinner` | `animate-spin`, Lucide's `Loader*` icons, spinner packages, a component named `*Spinner`, `@keyframes spin` | `<Spinner>` |
| `spacing-grid` | `p-1.5`, `gap-7`, `mt-16`, `px-px` | a step of the 4px grid above |
| `font-size` | `text-sm`, `text-14`, `font-size: 14px`, `style={{ fontSize }}` | `text-12` … `text-40`, `var(--text-15)` |

It reads string literals (where classes live), imports, declarations, inline
styles and CSS declarations; comments, JSX text and test files are skipped.
`scripts/check-design.test.ts` has a failing and a passing fixture for each
rule. A `#` followed by three to eight hex digits in a string reads as a
color, so write «فاتورة 1024» rather than «#1024».

ESLint (`eslint-plugin-better-tailwindcss`, reading `src/index.css`) adds
`no-unknown-classes` (a typo, or a default the reset removed, does nothing
silently), conflicting, duplicate and deprecated classes. It reads `className`,
`cn()` and variables named `…Classes`.

## Components

| Component | For |
|---|---|
| `Button`, `IconButton`, `buttonClasses()` | Actions. `primary` (orange, one per area), `secondary`, `quiet`; `md` 44px, `lg` 52px; `loading` keeps the label and focus and ignores clicks. `buttonClasses()` styles a link or a Base UI trigger as a button |
| `Field`, `Input` | A label, a control, a hint and an error, wired with `aria-describedby` and `aria-invalid`. Errors say how to fix it |
| `Money` | An amount from halalas: `<Money halalas={634600} className="text-40 font-semibold" />` |
| `MoneySurface` | The navy surface for money: the drawer, the cart, a bill |
| `StatTile`, `StatGroup` | Figures with their labels, as one definition list |
| `StatusBadge` | Every status, in words and in the tone's color on its tint (`ok`, `wait`, `bad`, `neutral`) |
| `ImeiChip` | An IMEI in its printed groups, with a copy button that falls back to selecting the number |
| `LifeLine` | «سيرة الجهاز»: a track of logo squares, then the events as a list ending with the hollow next step |
| `PageHeader` | A page's h1, one line about it, and its actions |
| `EmptyState`, `ErrorState` | What is missing and the way forward; what failed and how to fix it (`role="alert"`) |
| `Spinner` | The only loading indicator. On its own it is a status with a name |
| `Dialog`, `DropdownMenu`, `Tabs`, `Tooltip` (`ui/`) | shadcn/ui's, on Base UI, restyled with the tokens |

### Base UI

`ui/` follows shadcn/ui's Base UI flavor (`components.json` style
`base-vega`), not Radix:

- Base UI is shadcn/ui's default since July 2026, and stable since v1.0
  (December 2025). Radix is still supported, but new work targets Base UI.
- One pinned package (`@base-ui/react`) instead of one per primitive.
- State comes out as data attributes (`data-open`, `data-starting-style`,
  `data-ending-style`, `data-highlighted`, `data-active`), which Tailwind 4
  matches with named variants, so the components need no arbitrary values.
  Opening and closing are CSS transitions, so there is no animation library.
- `render={<IconButton … />}` replaces `asChild`; `DirectionProvider` gives
  menus and tabs right-to-left arrow keys.

Adding a shadcn/ui component: `npx shadcn add <name>`, then restyle it like
the four in `ui/`: tokens instead of colors and sizes, no arbitrary values,
start and end instead of left and right, `className` as a plain string, a
`data-slot` on each part, and an entry in the gallery.

## Bundle

`package.json` marks only CSS as having side effects (`"sideEffects":
["**/*.css"]`), so importing one component from `@/design` does not pull the
rest into the main chunk. The gallery is a lazy route and ships in its own
chunk.

## Checking

| What | Where |
|---|---|
| Contrast, light and dark; direction.md's measured ratios | `tokens.test.ts` |
| tokens.css matches tokens.ts | `scripts/build-tokens.test.ts` |
| Money and IMEI formatting, StatusBadge tones, components, theme | `*.test.ts(x)` here, `src/lib/utils.test.ts` (`cn`) |
| The real font's ten Latin digits have one width (400, 500, 600) | `tests/e2e/font.spec.ts` |
| axe (no serious or critical) in light and dark, theme switch, dialog and menu focus, 44px targets | `tests/e2e/gallery.spec.ts` (Chromium and WebKit) |
| Screenshots of the gallery at 390, 834, 1180 and 1440, light and dark | `PIXA_SHOTS_DIR=/tmp/shots npm run shots` |
