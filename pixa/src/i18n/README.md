# i18n

PIXA's languages (plan 2.6). Arabic is the source of every word; English has
exactly the same keys. Import from `@/i18n`.

```tsx
import { useFormat, useT } from '@/i18n';

function Found({ count, at }: { count: number; at: string }) {
  const t = useT();
  const format = useFormat();
  return (
    <p>
      {t('counts.devices', { count })} · {format.relative(at)}
    </p>
  );
}
```

- `<I18nProvider>` wraps the app once (`src/app/providers.tsx`). Under it,
  `<DesignProvider>` takes its direction and its words (`design.*`, «أغلق»)
  from the catalog.
- The language lives in `store.ts`: Arabic until someone picks English.
  `setLanguage('en')` loads English, then switches `<html lang dir>`, every
  `useI18n()`, and `localStorage` (`pixa2:lang`). index.html reads that key
  before the first paint, and main.tsx waits for `restoreLanguage()` before
  the first render, so nothing flashes. Other tabs follow.
- Arabic is in the main bundle; English is its own chunk, fetched only when
  someone picks it. If it cannot load (offline), the language stays, and
  `<LanguageSwitch>` says so in a toast, with how to fix it.

## Add a key

1. Add it to `catalogs/ar.ts`, in its group. A screen or section name is
   already in `nav` or `screens`: use that key, do not write the name again
   (`docs/design/ia.md`: one name everywhere).
2. Add the same key to `catalogs/en.ts`, in natural English. `tsc` fails
   until you do, and on an extra key, a lost `{placeholder}`, or a counted
   phrase written as plain text.
3. Show it: `t('group.key')`, or `t('group.key', { name })` when it has
   placeholders. TypeScript checks the key and the params.

Keys are camelCase English, except where the database already has a key:
`roles.*` and `addons.*` use the contract's keys, so ``t(`addons.${key}`)``
works.

Write as `docs/design/brief.md` says: a button is a verb («احفظ»), and its
success message keeps the verb («حُفظ», in `actions`). Error messages do not
live here: they come from the database's `private.error_catalog`
(contracts 1.3 and 2.4).

## Placeholders

`{name}` in the text; t() asks for each one. A number is written with Latin
digits and separators («1,250»). A text value is wrapped in a bidi isolate
when it could move: anything but plain Arabic words in Arabic («iPhone 15
(256GB)», a phone number), and anything Arabic in English.

Put the whole sentence in the catalog. Never build one from pieces: the
words come in another order in the other language.

## Plurals

A counted phrase is a `pluralAr` with all six forms, and a `pluralEn` with
`one` and `other` (and `zero` if 0 reads better in words). The form comes
from `Intl.PluralRules`:

| count | Arabic form | example |
|---|---|---|
| 0 | zero | لا أجهزة |
| 1 | one | جهاز واحد |
| 2 | two | جهازان |
| 3–10, 103–110 | few: plural | 3 أجهزة |
| 11–99, 111–199 | many: singular, with tanween | 11 جهازًا |
| 100–102, 200, 1000 | other: singular | 100 جهاز |

few, many and other write `{count}`; zero, one and two say it in words.
`t('counts.devices', { count })`.

## Formatting

`useFormat()` gives the formatters of the app's language:

| | Arabic | English |
|---|---|---|
| `number(-1234.5)` | −1,234.5 | −1,234.5 |
| `percent(0.15)` | 15% | 15% |
| `quantity(1250)` | 1,250 | 1,250 |
| `date(ts)` | 7 ديسمبر 2026 | 7 Dec 2026 |
| `date(ts, { weekday: true })` | الاثنين، 7 ديسمبر 2026 | Monday, 7 Dec 2026 |
| `time(ts)` | 9:05 م | 9:05 PM |
| `dateTime(ts)` | 7 ديسمبر 2026، 9:05 م | 7 Dec 2026, 9:05 PM |
| `weekday(ts)` | الاثنين | Monday |
| `relative(ts, now)` | منذ 5 دقائق، أمس | 5 minutes ago, yesterday |

- **Locales** (`locale.ts`): `ar-SA-u-ca-gregory-nu-latn` and
  `en-SA-u-ca-gregory-nu-latn`. Gregorian always (Safari defaults ar-SA to
  Hijri), Latin digits always. Intl gives the words; the catalog's `format.*`
  gives the order, so every browser writes the same thing.
- **Time zone:** the shop's (`shops.timezone`, Asia/Riyadh by default), never
  the device's. `<I18nProvider timeZone>` sets it.
- **Input:** a `ts` with its offset, or a Date. A business day
  (`YYYY-MM-DD`) is shown as it is. A time without an offset throws.
  `businessDayOf(ts)` is the shop's day for a moment (contracts 1.8).
- **Relative time:** pass the server's `now` when you have it; the demo
  moves its clock. From a week away it shows the date.
- **Signs:** a negative takes U+2212 and, like a percentage, comes wrapped in
  a left-to-right isolate, as `<Money>` does. A zero never has a sign. A
  rate in basis points: `percent(bp / 10_000)`.
- **Money** is not here: `<Money>` and `formatMoney` from `@/design`.

## Don't

- Write Arabic in code. ESLint (`scripts/arabic-text.mjs`) fails on an
  Arabic letter in a string, JSX text or template literal under `src/`,
  except in the catalogs, the gallery (`src/app/dev/`) and tests. Comments
  may be Arabic.
- Replace text in the page after it renders, as v1's autoTranslate did.
  Every word goes through t().
- Format with `toLocaleString()`, a `new Intl.*` of your own, or date-fns:
  the locale, calendar and time zone would be wrong. Use `useFormat()`.
- Use left and right. For the rare layout that cannot use start and end,
  `useI18n().direction` says which way the page runs.
