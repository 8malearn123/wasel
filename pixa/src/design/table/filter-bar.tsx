import { Check, Search, SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Button } from '../button';
import { buttonClasses } from '../button-classes';
import { Field } from '../field';
import { Input } from '../input';
import { useDesignStrings, type DesignStrings } from '../strings';
import { Sheet, SheetBody, SheetClose, SheetContent, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from '../ui/sheet';
import { useBreakpoint } from '../use-media-query';
import { remInPx, useElementWidth } from '../use-element-width';
import { periodPresets, type PeriodPreset } from './period';
import { useTableView, type TableViewActions } from './use-table-view';
import {
  activeFilterCount,
  isNarrowed,
  periodIsActive,
  type OptionsFilter,
  type PeriodFilter,
  type PeriodValue,
  type TableView,
  type TableViewSchema,
} from './view';

/** How long typing pauses before the search runs. */
export const SEARCH_DEBOUNCE_MS = 250;

/**
 * The bar's width, in rem, from which the filters sit in it: a laptop's, or a
 * tablet's beside nothing wider. Narrower (a 1024px tablet beside the
 * sidebar has 45rem), three groups of chips took most of the screen before
 * the first row.
 */
export const INLINE_FILTERS_FROM_REM = 50;

export interface FilterBarProps {
  /** The schema the DataTable under it uses (the same object). */
  schema: TableViewSchema;
  /** The search field's name: «ابحث في الفواتير». */
  searchLabel: string;
  /** What can be searched: «رقم الفاتورة، أو العميل، أو IMEI». */
  searchPlaceholder?: string;
  className?: string;
}

/**
 * Above a DataTable: a search (it runs 250ms after typing stops, or on
 * Enter), the filters as chips, and a summary of what narrows the list with
 * «مسح الكل». Everything is in the URL, shared with the table.
 *
 * From 50rem of its own width the filters sit in the bar; narrower, on a
 * phone or a tablet, they open in a Sheet from a «الفلاتر» button that
 * counts the active ones. Either way a change applies at once.
 */
export function FilterBar({ schema, searchLabel, searchPlaceholder, className }: FilterBarProps) {
  const strings = useDesignStrings();
  const rootRef = useRef<HTMLDivElement>(null);
  const width = useElementWidth(rootRef);
  const md = useBreakpoint('md');
  // Unmeasured (jsdom), by the window's breakpoint.
  const wide = width === null ? md : width >= INLINE_FILTERS_FROM_REM * remInPx();
  const [view, actions] = useTableView(schema);
  const count = activeFilterCount(view);

  return (
    <div ref={rootRef} data-slot="filter-bar" className={cn('flex flex-col gap-3', className)}>
      <div className="flex items-center gap-2">
        <SearchField label={searchLabel} placeholder={searchPlaceholder} query={view.q} onSearch={actions.setQuery} />
        {!wide && schema.filters.length > 0 ? (
          <Sheet>
            {/* Its name says how many are on; the badge shows it. */}
            <SheetTrigger className={buttonClasses()} aria-label={strings.filters.button(count)}>
              <SlidersHorizontal />
              {strings.filters.filters}
              {count > 0 ? (
                <span aria-hidden className="flex h-6 min-w-6 items-center justify-center rounded-8 bg-ink px-1 text-12 text-panel tabular-nums">
                  {strings.format.number(count)}
                </span>
              ) : null}
            </SheetTrigger>
            <SheetContent>
              <SheetHeader>
                <SheetTitle>{strings.filters.filters}</SheetTitle>
              </SheetHeader>
              <SheetBody>
                <FilterGroups schema={schema} view={view} actions={actions} />
              </SheetBody>
              <SheetFooter>
                <Button onClick={actions.clearAll}>{strings.filters.clearAll}</Button>
                <SheetClose className={buttonClasses({ variant: 'primary' })}>{strings.filters.showResults}</SheetClose>
              </SheetFooter>
            </SheetContent>
          </Sheet>
        ) : null}
      </div>
      {wide && schema.filters.length > 0 ? <FilterGroups schema={schema} view={view} actions={actions} inline /> : null}
      {isNarrowed(view) ? <ActiveFilters schema={schema} view={view} actions={actions} /> : null}
    </div>
  );
}

function SearchField({
  label,
  placeholder,
  query,
  onSearch,
}: {
  label: string;
  placeholder?: string;
  query: string;
  onSearch: (q: string) => void;
}) {
  const [text, setText] = useState(query);
  const [synced, setSynced] = useState(query);
  // The URL changed elsewhere («مسح الكل», Back): show its search.
  if (query !== synced) {
    setSynced(query);
    if (query !== text.trim()) setText(query);
  }

  useEffect(() => {
    if (text.trim() === query) return undefined;
    const timer = window.setTimeout(() => onSearch(text), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [text, query, onSearch]);

  return (
    <div role="search" className="relative min-w-0 flex-1">
      <span className="pointer-events-none absolute start-3 top-1/2 flex -translate-y-1/2 text-ink-2">
        <Search />
      </span>
      <Input
        type="search"
        aria-label={label}
        placeholder={placeholder}
        value={text}
        autoComplete="off"
        enterKeyHint="search"
        className="ps-10"
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') onSearch(text);
        }}
      />
    </div>
  );
}

const chipClasses =
  'inline-flex h-11 cursor-pointer items-center gap-2 rounded-12 border border-line bg-panel px-4 text-15 font-medium text-ink-2 transition-colors select-none hover:border-line-strong peer-checked:border-transparent peer-checked:bg-ink peer-checked:text-panel peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus';

function FilterGroups({
  schema,
  view,
  actions,
  inline = false,
}: {
  schema: TableViewSchema;
  view: TableView;
  actions: TableViewActions;
  inline?: boolean;
}) {
  return (
    <div className={cn('flex', inline ? 'flex-wrap gap-x-8 gap-y-4' : 'flex-col gap-6')}>
      {schema.filters.map((filter) =>
        filter.type === 'options' ? (
          <OptionsGroup key={filter.id} filter={filter} picked={view.options[filter.id] ?? []} actions={actions} />
        ) : (
          <PeriodGroup
            key={filter.id}
            filter={filter}
            value={view.periods[filter.id]}
            prefix={schema.prefix ?? ''}
            actions={actions}
          />
        ),
      )}
    </div>
  );
}

function OptionsGroup({ filter, picked, actions }: { filter: OptionsFilter; picked: readonly string[]; actions: TableViewActions }) {
  if (filter.single) return <SingleOptionGroup filter={filter} all={filter.single.all} picked={picked[0] ?? null} actions={actions} />;
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-2 text-13 font-semibold text-ink-2">{filter.label}</legend>
      <div className="flex flex-wrap gap-2">
        {filter.options.map((option) => {
          const checked = picked.includes(option.value);
          return (
            <label key={option.value} className="relative">
              <input
                type="checkbox"
                checked={checked}
                onChange={() => actions.toggleOption(filter.id, option.value)}
                className="peer sr-only"
              />
              <span className={chipClasses}>
                {checked ? <Check size={16} strokeWidth={2.5} aria-hidden /> : null}
                {option.label}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** A filter of one value or none: radio chips, «none» first. */
function SingleOptionGroup({
  filter,
  all,
  picked,
  actions,
}: {
  filter: OptionsFilter;
  all: string;
  picked: string | null;
  actions: TableViewActions;
}) {
  const groupId = useId();
  const choices = [{ value: null, label: all }, ...filter.options];
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-2 text-13 font-semibold text-ink-2">{filter.label}</legend>
      <div className="flex flex-wrap gap-2">
        {choices.map((choice) => (
          <label key={choice.value ?? ''} className="relative">
            <input
              type="radio"
              name={`${filter.id}-${groupId}`}
              checked={picked === choice.value}
              onChange={() => actions.pickOption(filter.id, choice.value)}
              className="peer sr-only"
            />
            <span className={chipClasses}>{choice.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function PeriodGroup({
  filter,
  value,
  prefix,
  actions,
}: {
  filter: PeriodFilter;
  value: PeriodValue | undefined;
  prefix: string;
  actions: TableViewActions;
}) {
  const strings = useDesignStrings();
  const groupId = useId();
  const name = `${prefix}${filter.id}-${groupId}`;
  const current: PeriodPreset | 'all' = value?.preset ?? 'all';
  const choices: readonly (PeriodPreset | 'all')[] = ['all', ...periodPresets];

  function choose(choice: PeriodPreset | 'all') {
    if (choice === 'all') actions.setPeriod(filter.id, null);
    else if (choice === 'custom') actions.setPeriod(filter.id, { preset: 'custom', from: value?.from, to: value?.to });
    else actions.setPeriod(filter.id, { preset: choice });
  }

  function setEnd(end: 'from' | 'to', day: string) {
    const next: PeriodValue = { preset: 'custom', from: value?.from, to: value?.to, [end]: day || undefined };
    actions.setPeriod(filter.id, next);
  }

  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-2 text-13 font-semibold text-ink-2">{filter.label}</legend>
      <div className="flex flex-wrap gap-2">
        {choices.map((choice) => (
          <label key={choice} className="relative">
            <input
              type="radio"
              name={name}
              value={choice}
              checked={current === choice}
              onChange={() => choose(choice)}
              className="peer sr-only"
            />
            <span className={chipClasses}>{strings.filters.period[choice]}</span>
          </label>
        ))}
      </div>
      {current === 'custom' ? (
        <div className="mt-2 flex flex-wrap gap-3">
          <Field label={strings.filters.period.from} className="min-w-40 flex-1">
            <Input type="date" dir="ltr" value={value?.from ?? ''} max={value?.to} onChange={(event) => setEnd('from', event.target.value)} />
          </Field>
          <Field label={strings.filters.period.to} className="min-w-40 flex-1">
            <Input type="date" dir="ltr" value={value?.to ?? ''} min={value?.from} onChange={(event) => setEnd('to', event.target.value)} />
          </Field>
        </div>
      ) : null}
    </fieldset>
  );
}

/** A period as words: «هذا الأسبوع», «1 ديسمبر 2026 – 6 ديسمبر 2026», «من 1 ديسمبر 2026». */
function describePeriod(value: PeriodValue, strings: DesignStrings): string {
  return value.preset === 'custom' ? strings.filters.range(value.from, value.to) : strings.filters.period[value.preset];
}

function ActiveFilters({ schema, view, actions }: { schema: TableViewSchema; view: TableView; actions: TableViewActions }) {
  const strings = useDesignStrings();
  const chips: { key: string; text: string; remove: () => void }[] = [];
  if (view.q) chips.push({ key: 'q', text: strings.filters.searchChip(view.q), remove: () => actions.setQuery('') });
  for (const filter of schema.filters) {
    if (filter.type === 'options') {
      const picked = view.options[filter.id];
      if (!picked?.length) continue;
      const labels = filter.options.filter((option) => picked.includes(option.value)).map((option) => option.label);
      chips.push({ key: filter.id, text: strings.filters.chip(filter.label, labels), remove: () => actions.clearFilter(filter.id) });
    } else {
      const period = view.periods[filter.id];
      if (!periodIsActive(period) || !period) continue;
      chips.push({
        key: filter.id,
        text: strings.filters.chip(filter.label, [describePeriod(period, strings)]),
        remove: () => actions.clearFilter(filter.id),
      });
    }
  }
  return (
    <section aria-label={strings.filters.active} className="flex flex-wrap items-center gap-2">
      {chips.map((chip) => (
        <SummaryChip key={chip.key} label={strings.filters.remove(chip.text)} onClick={chip.remove}>
          {chip.text}
        </SummaryChip>
      ))}
      <Button variant="quiet" onClick={actions.clearAll}>
        {strings.filters.clearAll}
      </Button>
    </section>
  );
}

function SummaryChip({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="inline-flex h-11 max-w-full cursor-pointer items-center gap-2 rounded-12 bg-panel ps-3 pe-2 text-13 font-medium text-ink transition-colors hover:bg-ink/5"
    >
      <span className="truncate">{children}</span>
      <X size={16} aria-hidden className="shrink-0 text-ink-2" />
    </button>
  );
}
