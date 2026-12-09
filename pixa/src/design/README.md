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
defaults (20px, stroke 1.75), the tooltip delay, and the words and
formatters the components need (`strings.ts`), in the app's language:
`designStrings(t, format)` (`src/app/design-strings.ts`) builds them from the
catalog's `design.*` keys and `useFormat()` (`src/i18n/README.md`).
Components hard-code no user-facing text. Tests use `renderWithDesign` from
`src/test/render.tsx`, with the Arabic catalog. t() wraps a text value that
is not plain Arabic words («الفاتورة 1024», «iPhone 17») in a bidi isolate,
so match such text with `bare()` from the same file.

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
| Containers | A screen lays out by its own width, not the window's (the sidebar takes 240px from 1024px): `@container`, then `@dialog:` 448, `@prose:` 640, `@split:` 864 (a main column and a side panel side by side: 1180px and up with the sidebar), `@page:` 1200. The same steps are max widths: `max-w-dialog`, `max-w-prose`, `max-w-sheet` |

### Light and dark

Dark uses the same roles with other values, held to the same contrast floors.
Navy stays the darkest layer, so money surfaces still read as «the navy».

- The theme follows the system until chosen. `setThemeChoice('dark')` sets
  `data-theme="dark"` on `<html>` and keeps it in localStorage
  (`pixa2:theme`); `'system'` removes both. The browser's own surfaces turn
  with it: `color-scheme` (the canvas) and `theme-color` (the toolbar, in the
  page's `surface`).
- **Before the first paint**, index.html's one inline script applies a stored
  choice (and the language), so a dark choice on a light system never shows
  a light frame. It repeats `THEME_STORAGE_KEY` and `themeColors` from
  `theme.ts`; `scripts/boot-script.test.ts` fails when they disagree.
  `main.tsx` applies the choice again, in case the script did not run.
- **CSP:** a Content-Security-Policy without `'unsafe-inline'` blocks that
  script unless it lists its hash: `script-src 'self' 'sha256-…'`, the
  SHA-256 of the script's text exactly as served in `dist/v2/index.html`
  (`openssl dgst -sha256 -binary | openssl base64`). Any edit to the script
  changes the hash, so the policy must change with it. If it is blocked, the
  page still works: the theme and language apply when `main.tsx` runs, a
  frame late.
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
   It comes from `base.css`; do not remove outlines. The one exception: a
   DataTable cell draws its ring 2px inside, because cells touch and a ring
   outside would be cut by the next row.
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
| `MoneyInput`, `readAmount()`, `amountText()` | An amount typed in riyals in a form (a price, a cost), kept as typed: `readAmount` reads it into halalas when the form is sent (Latin or Arabic digits, up to two decimals, at most 100,000 riyals), `amountText` writes a saved amount back for editing. The till's amounts are `NumPad`'s |
| `Select` | A choice among a few known values, on the platform's own picker; looks like `Input` |
| `ChipInput` | A few short values typed one after another (colors, storages, TAC codes): Enter, a comma or «أضف» adds, a pasted list adds each, no value twice whatever its case; `suggestions` add with one press, `normalize` refuses what is not a value |
| `Panel` | A section of a record's page on a panel, named by its heading (`h2`, or `headingLevel={3}`), with its actions beside the heading |
| `Notice` | A message inside a page or a sheet on its tone's tint: `neutral` before acting, `wait` for what holds the page, `bad` for what failed (`alert` reads it out at once) |
| `Money` | An amount from halalas: `<Money halalas={634600} className="text-40 font-semibold" />` |
| `MoneySurface` | The navy surface for money: the drawer, the cart, a bill |
| `StatTile`, `StatGroup` | Figures with their labels, as one definition list |
| `StatusBadge` | Every status, in words and in the tone's color on its tint (`ok`, `wait`, `bad`, `neutral`) |
| `ImeiChip` | An IMEI in its printed groups, with a copy button that falls back to selecting the number |
| `LifeLine` | «سيرة الجهاز»: a track of logo squares, then the events as a list ending with the hollow next step. Past seven steps the track keeps the first, «+n» and the last ones; the list keeps every event |
| `PageHeader` | A page's h1, one line about it, and its actions. On a record's page, `back` links to its list above the title and `eyebrow` says what kind it is |
| `EmptyState`, `ErrorState` | What is missing and the way forward; what failed and how to fix it (`role="alert"`) |
| `Spinner` | The only loading indicator. On its own it is a status with a name |
| `ConfirmDialog` | The question before an action: the confirm button names the action, the text says what follows. See [Overlays](#overlays) |
| `Sheet` (`ui/`) | A panel from the bottom on phones, from the end side from md. See [Overlays](#overlays) |
| `useToast()` | A short note after an action: `toast.success('حُفظ')`, `toast.error(what, fix)`. See [Overlays](#overlays) |
| `Stepper` | Where a multi-step flow is: «الخطوة 2 من 4» on phones, the numbered row from md |
| `DataTable`, `FilterBar` | Lists of records, with the search, sort and filters in the URL. See [Lists](#lists) |
| `NumPad` | An amount on screen keys or the keyboard, in integer halalas, with quick amounts. See [Amounts and scans](#amounts-and-scans) |
| `ScanInput`, `useWedgeScanner` | A barcode scanner in a field, or anywhere on a screen: IMEI, EAN-13, UPC-A or text. See [Amounts and scans](#amounts-and-scans) |
| `AccessProvider`, `useAccess()`, `AddonGate`, `PermissionGate`, `ReadOnlyNotice` | What the member may do and the shop may use: offers, held actions, read-only mode. See [Access](#access) |
| `MonthlyPrice` | A price of PIXA's own (D13): before VAT, with the VAT-inclusive one beside it, both from the database. `per` for one sold by quantity («لكل فرع شهريًا»). The owner's only: the team gets no prices. See [Access](#access) |
| `Checkbox` (`ui/`) | Base UI's, a 24px box in a 44px target |
| `RadioGroup`, `RadioItem` (`ui/`) | One choice of a few, all in sight: a 24px circle in a 44px target that takes its words too; the arrows move between the choices |
| `Dialog`, `DropdownMenu`, `Tabs`, `Tooltip` (`ui/`) | shadcn/ui's, on Base UI, restyled with the tokens. `DropdownMenuRadioGroup`/`RadioItem` for a choice in a menu |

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

## Lists

```tsx
const t = useT();
const schema = useMemo<TableViewSchema>(() => ({   // changes only with the language
  sortable: ['number', 'customer', 'total'],
  defaultSort: { id: 'number', desc: true },
  filters: [
    { type: 'period', id: 'day', label: t('sales.day') },
    { type: 'options', id: 'status', label: t('sales.status'), options: [{ value: 'paid', label: t('sales.paid') }] },
  ],
}), [t]);

<FilterBar schema={schema} searchLabel={t('sales.search')} />
<DataTable label={t('screens.sales.title')} data={sales} columns={columns} schema={schema}
  getRowId={(sale) => sale.id} rowLabel={(sale) => t('sales.row', { number: sale.number })}
  phone={phone} onRowOpen={open} selection={{ actions: (rows, clear) => … }} />
```

(The keys are examples. The gallery writes its Arabic directly, as
`src/app/dev/` may.)

- **Columns say what they hold** (`kind`): `text`, `number`, `money`
  (halalas), `imei`, `status`, `date`. The kind sets the cell (`<Money>`,
  `<ImeiChip>`, `<StatusBadge>`), the sort, and the alignment: figures and
  money at the end of the cell in digits of one width, the rest at the start.
  `width` sets the column's grid track (`'minmax(12rem, 3fr)'`) when the
  kind's does not fit its header or its values. `from: 'lg'`, then
  `from: 'xl'`, marks a column the table can spare (see the grid below);
  `hidden` keeps a column for searching and filtering only. `filterValues`
  matches an options filter by several values of a row: a product's
  category and every one above it.
- **The view lives in the URL**, so a filtered list can be shared, reloaded
  and kept across Back: `?q=…&sort=-total&status=paid&status=returned&day=this_week`
  (`day=2026-12-01..2026-12-06` for a custom range; `prefix` when two tables
  share a page). Reading forgives (unknown values are dropped); writing is
  canonical. Changes replace the history entry, so Back leaves the page
  rather than undoing filters one by one. Selection clears when the filters
  change, so a bulk action never reaches rows the user cannot see.
- **The search** runs 250ms after typing stops, or on Enter. It reads Arabic
  as it is typed: hamza forms, ى/ي, ة/ه, diacritics and tatweel do not
  matter, nor do Arabic-Indic digits or the spaces and dashes in a number.
- **Periods** are the shop's business days (`YYYY-MM-DD` in
  `SHOP_TIME_ZONE`, Asia/Riyadh, from `businessDayOf` in `@/i18n`), and the
  week starts on Sunday, as CLDR has it for Saudi Arabia (`period.test.ts`
  checks). «اليوم» comes from the clock PIXA trusts, not the device's
  (contracts 1.8; the database's in the demo, D25): the `today` prop, else
  `<NowProvider now={…}>` above the page (the frame wires it to the backend's
  `useNow()`), else the device's clock when the table mounted.
  `useShopToday()` gives the same day to anything else that needs it.
  «مخصص» uses the browser's own date fields. Days and plain numbers in
  cells, chips and counts come from `useFormat()` (`strings.format`).
- **A grid from 45rem (720px) of the table's own width, below it a list of
  rows** (`layout.ts`, measured with `useElementWidth`). The table's width,
  not the window's: beside the 240px sidebar a 1024px window leaves the page
  720px, the room a 768px tablet gives it. The columns without `from` must
  fit their minimum widths, or the table is rows; then the `lg` columns join
  while they fit, then the `xl` ones, and the first that does not stops the
  rest, so nothing scrolls sideways. A phone gets rows of a primary line, a
  muted secondary line and a trailing value instead, and a sort menu for the
  headers it lacks.
- **The filters are one row of menus from 50rem (800px) of the bar's own
  width**, a laptop's or a landscape tablet's: under the search, a button per
  filter names it and its value («النوع: الكل», «المخزون في: فرع العليا»),
  in ink once it narrows the list, and opens a menu of its values: boxes to
  tick for a filter of several (`DropdownMenuCheckboxItem`, the menu stays
  open), one choice for a filter of one value or a period (it closes). A
  custom period's two days come under the row; «امسح الفلاتر» ends it when
  any is set, the search left as it is, and hands focus to the row's first
  button as it goes. Narrower, a 1024px tablet beside the
  sidebar included, they open as chips in a Sheet from «الفلاتر», which
  counts the active ones, and a summary under the search names them, with
  «مسح الكل». Either way the first rows are on the first screen: six of
  «الأصناف» on a landscape iPad (1180×820) under the demo's toolbar.
- **The grid** is an ARIA grid after the APG pattern: one Tab stop, the
  arrows move between cells (← towards the end, as Arabic reads), Home/End,
  Ctrl+Home/End, PageUp/Down, Space ticks the row, Ctrl+A ticks every row the
  filters leave, Escape unticks, Enter opens. The header is sticky.
- **Both are virtualized against the window** (TanStack Virtual), with fixed
  row heights (56px grid, 72px list), so the page scrolls as one and 2,000
  rows draw about thirty. Rows on screen are memoized: keep `columns`,
  `phone` and `onRowOpen` stable (`useMemo` on `t` when they hold words).
- **Client mode** searches, filters and sorts in the browser (TanStack
  Table). Measured on the gallery's 2,000 invoices (`lists-perf.spec.ts`,
  click to painted frame, median of three, on an M4 Mac): 9–12ms in
  Chromium, 26–38ms with the CPU slowed 4×, 11–19ms in WebKit; scrolling
  holds the frame rate (no frame over 50ms).
- **Server mode** (`server`, or `useCursorRows(key, schema, source)` on a
  `{ items, next_cursor }` source): the server searches, filters and sorts,
  the table shows the pages in its order and asks for the next one near the
  end, with a retry when a page fails. The pages are cached under the
  caller's key alone, so a backend list keys them with its scope and actor
  and passes the port's `networkMode` (src/backend/README.md, «The actor»).
  `useCursorRows` gives the first page's failure as `error`, for the screen
  to put in words (`useErrorText`) in the table's ErrorState.
- **An options filter of one value** (`single: { all: 'كل الفروع' }`), for
  what the server filters by one value at most (a branch): one choice led by
  the choice of none, in its menu or as radio chips; the URL keeps the first
  value only.
- **States**: `status="loading"` shows the one Spinner; `status="error"` an
  ErrorState with `onRetry`; no rows at all shows `empty` (the way to the
  first one); filters that leave nothing say so, with «مسح الكل».

## Overlays

- **Sheet** (`ui/sheet.tsx`, Base UI Drawer): from the bottom on phones, from
  the end side (the left, in Arabic) from md; `side` forces either. Radius
  22, 250ms, swipe to close, focus held inside and given back, Escape, and
  the home indicator's safe area. Its footer holds the actions.
- **ConfirmDialog** (Base UI AlertDialog): the button names the action
  («أقفل الوردية», never «موافق»), the text says what follows. An action that cannot be undone (`destructive`)
  gets the white secondary button, not orange and not red: orange marks the
  next step we push (rule 2) and red is a status color (rule 3); focus starts
  on «تراجع». Otherwise the action is the orange button and takes focus. When
  `onConfirm` returns a promise the dialog waits (busy, not dismissible),
  closes when it resolves, and stays open when it rejects.
- **Toast** (Base UI Toast, from `DesignProvider`): one at a time (a new one
  replaces the last), polite, never taking focus (F6 reaches it). Success
  uses the action's own word («احفظ» → «حُفظ») and leaves after four seconds;
  an error says what happened and how to fix it, with no apology, and stays
  until it is closed (WCAG 2.2.1). Above the tab bar on phones and tablets;
  bottom of the end side from lg.
- **Stepper**: numbered circles (squares are LifeLine's), the done ones
  ticked, the current one ringed, the rest muted, each state also in words
  for screen readers.

## Amounts and scans

- **NumPad** (`num-pad.tsx`; the maths in `num-pad-math.ts`, tested on its
  own) works in integer halalas only, never a float, and computes no money:
  change and VAT are the server's (contracts 1.7).
  - `halalas` (default): digits shift in from the right, as on a till: 1, 2,
    5, 0 is 12.50. `riyals`: whole riyals, for a counted drawer.
  - Keys 0–9, «00» and ⌫, 56px tall, and «صفّر». A key that would pass `max`
    (100,000 ر.س, contracts 1.7) does nothing.
  - `due` offers the exact amount first («بالضبط»), then the next round
    amounts above it (steps of 1, 5, 10, 50, 100 and 500 ر.س), four in all.
    After one is picked, the next digit starts a new amount.
  - The keyboard works wherever focus is in it: digits (Arabic-Indic and
    Persian too, and the digit row by its code on any layout), Backspace, and
    Delete to clear; a selected amount is replaced. Enter and Escape are left
    to the form or sheet around it.
  - The amount is a real field (`inputMode="none"`, so no keyboard opens on a
    phone): labelled, focusable, read with its currency. A tapped key leaves
    focus where it was, and the new amount is said politely. Paste takes an
    amount (`1,250.50`, `١٬٢٥٠٫٥٠`).
  - **The keypad is not mirrored.** It is `dir="ltr"` in Arabic: 1 2 3 on
    top, 1 on the left, as on a phone's dialer, a calculator and a card
    terminal. Material Design's bidirectionality guidance keeps keypads as
    they are, and Android's PIN pads and Firefox OS's dialer do the same. The
    amount sits at the start (the right, in Arabic), its Riyal sign at the end.
- **ScanInput** (`scan/scan-input.tsx`) is the field a scanner types into. A
  wedge scanner is a keyboard: it types its code fast, then Enter or Tab.
  - The burst is rebuilt from each key's `event.code` (`scan/key-code.ts`),
    not `event.key`: on an Arabic layout a scanner's `KeyA` types «ش» and its
    digit row Arabic-Indic digits; the codes give back what was scanned, in
    ASCII.
  - Then it is classified (`scan/classify.ts`): 15 digits with a valid Luhn
    check digit are an IMEI; 13 or 12 digits with a valid GS1 check digit
    are an EAN-13 or a UPC-A; anything else is text to search. Grouped
    digits (`35 209312 418225 3`) count as digits.
  - Fifteen digits that fail Luhn are not passed on: they stay in the field
    with what to check (`role="alert"`): compare with the box, or dial
    `*#06#` on the device.
  - Typing by hand works as in any field, ended by Enter (source
    `keyboard`). `clearOnScan` (true by default) empties it for the next scan.
  - `action` puts a button at the field's end. The camera reader goes there,
    and reports through the same `ScanEvent` with source `camera`.
- **useWedgeScanner** (`scan/use-wedge-scanner.ts`) hears the scanner
  anywhere on a screen, but in a field or a part that takes typed keys
  itself (`data-keyboard-entry`: the NumPad). It holds the scanner's Enter or
  Tab, in the capture phase, so no button is pressed and focus stays. It
  opens nothing: what a scan opens is the frame's to decide. `enabled: false`
  while a sheet with its own ScanInput is open.
- **The thresholds** (`scan/wedge.ts`, `WEDGE_DEFAULTS`): at least 6
  characters, 50ms or less between keys on average and no gap over 100ms,
  ended by Enter or Tab. People type 100–300ms apart; a scanner sends a key
  every few milliseconds. Each is an option, for a slow scanner.

## Access

The frame (plan 2.5) wraps the app in `<AccessProvider session={active}
addons={addons}>`, from `api.get_session`'s `active` and `api.list_addons`.
The rules are in `src/domain/access.ts`, without React; the components in
`access/`. The server decides every command (contracts 1.9): these only keep
the screens from offering what it would refuse.

- **`useAccess()`**: `can('pos.sell')`, `entitled('repairs')`,
  `everHad('repairs')`, `isOwner`, `mode`, `addon('repairs')` (its price, for
  the owner). The owner is whoever holds `billing.manage`, which only the
  owner can (contracts 2.3): no role's name is read.
- **`<AddonGate feature="repairs">`**, for content that needs a feature:
  - the shop has it: the content;
  - the owner, without it: the add-on's icon, name, one sentence
    (`addonPitches`), its price from `list_addons` before VAT and with it,
    in `<MonthlyPrice>` («49 ر.س شهريًا، قبل الضريبة», then «56.35 ر.س
    شاملة الضريبة», D13), and «أضف» to `/addons/<key>` (read as «أضف
    الصيانة»);
  - the team: «هذه الميزة غير مفعّلة في محلك», and to ask the owner. No
    prices: the server sends the team none;
  - an add-on that ended: its data stays readable, under a notice with the
    owner's «أضف»; only its wind-down commands run (a repaired device still
    goes back to its owner);
  - read-only mode, an add-on never had: the owner learns it is added after
    paying, with the way to pay (`add_addon` does not run in read-only
    mode); the team sees that it is not on.
- **`<PermissionGate permission="cost.view">`** hides what the member may
  not see, or shows `fallback`.
- **`<PermissionGate permission="pos.sell" command="complete_sale"
  feature="pos">{(held, grant) => …}</PermissionGate>`**, for an action:
  hidden without the permission; held when the shop cannot run the command
  now (`aria-disabled`, still focusable, a one-line reason in
  `aria-describedby`); `grant.approval` when it will ask for a manager. In
  the server's order (contracts 1.4): the mode, then the feature; a missing
  permission hides it in every state.
- **`<ReadOnlyNotice>`** says read-only mode once, at the top of the screen
  (the frame puts it there), with the owner's «ادفع الاشتراك». Held actions
  then say only «متوقف في وضع القراءة»; an action held for an add-on leaves
  «أضف» to the AddonGate above it, if there is one. The way out is said once
  a screen, not under every button.
- `READ_ONLY_ALLOWED` (D17) and `WIND_DOWN_COMMANDS` come from the database
  (`private.read_only_allowed()` and `private.wind_down_commands()`), through
  `src/backend/api.generated.ts`: `npm run demo-db` writes them, and CI fails
  when they are stale. A command of the caller's own (`create_shop`, the
  demo's tools) is never held by read-only mode, as in the database.

## Bundle

`package.json` marks only CSS as having side effects (`"sideEffects":
["**/*.css"]`), so importing one component from `@/design` does not pull the
rest into the main chunk. The gallery is a lazy route, one chunk per page.
The main entry is 174 KB gzipped (budget 250 KB), Base UI's Toast included
since `DesignProvider` renders it; TanStack Table and Virtual load with the
first page that lists something.

## Checking

| What | Where |
|---|---|
| Contrast, light and dark; direction.md's measured ratios | `tokens.test.ts` |
| tokens.css matches tokens.ts | `scripts/build-tokens.test.ts` |
| Money and IMEI formatting, StatusBadge tones, components, theme | `*.test.ts(x)` here, `src/lib/utils.test.ts` (`cn`) |
| The real font's ten Latin digits have one width (400, 500, 600) | `tests/e2e/font.spec.ts` |
| The URL view (parse, write, round trips), periods and the Saudi week, Arabic search, grid keys | `table/*.test.ts` |
| «اليوم» from the trusted clock in shop time, past midnight, and the device's clock only as the fallback | `clock.test.tsx`, `table/data-table.test.tsx` |
| The design words in Arabic and English: plurals, isolates, chips, ranges, «تراجع» | `src/app/design-strings.test.ts` |
| The language switch's toast when English cannot load | `src/app/language-switch.test.tsx` |
| DataTable and FilterBar: phone list, URL filters, sort, selection, grid keys | `table/data-table.test.tsx` |
| ConfirmDialog, Toast and Stepper | `overlays.test.tsx` |
| NumPad maths (shift-in, «00», the cap, paste, quick amounts), its keys, keyboard and quick amounts | `num-pad-math.test.ts`, `num-pad.test.tsx` |
| Scans: `event.code` rebuilding, Arabic-Indic and Persian digits, Luhn and GS1 check digits, the burst thresholds, ScanInput, the page scanner | `scan/*.test.ts(x)` |
| Access: the owner, read-only mode, ended add-ons, wind-down commands, approvals; the gates and the notice | `src/domain/access.test.ts`, `access/access.test.tsx` |
| axe (no serious or critical) on every gallery page in light and dark, theme switch, dialog and menu focus, 44px targets on every page | `tests/e2e/gallery.spec.ts` (Chromium and WebKit) |
| The grid's keyboard path to row 2,000, Enter and focus return, sort, URL through a reload, select all, the phone list and its filters sheet | `tests/e2e/lists.spec.ts` |
| Sort and filter under 100ms on 2,000 rows, scrolling at full frame rate | `tests/e2e/lists-perf.spec.ts` (prints the numbers, also with the CPU slowed 4×) |
| Sheet focus trap and return at 390 and 1440, confirms, toasts, stepper | `tests/e2e/overlays.spec.ts` |
| NumPad taps and keyboard, the unmirrored keys, scanner bursts on an Arabic layout in a field and on the page, the IMEI error, the gates as owner and cashier, an ended add-on, read-only mode, axe in each state | `tests/e2e/input-access.spec.ts` |
| Screenshots of every gallery page at 390, 834, 1180 and 1440, light and dark, and the opened states | `PIXA_SHOTS_DIR=/tmp/shots npm run shots` |
