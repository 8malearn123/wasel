import { ChevronDown } from 'lucide-react';
import { Fragment, useRef, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Button } from '../button';
import { Field } from '../field';
import { Input } from '../input';
import { useDesignStrings } from '../strings';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { describePeriod, periodPresets, type PeriodPreset } from './period';
import type { TableViewActions } from './use-table-view';
import {
  activeFilterCount,
  periodIsActive,
  type FilterOption,
  type OptionsFilter,
  type PeriodFilter,
  type PeriodValue,
  type TableView,
  type TableViewSchema,
} from './view';

/** «None» in a filter of one value, as its radio group's value: no option's, since a URL drops an empty value. */
const NONE = '';

type PeriodChoice = PeriodPreset | 'all';
const periodChoices: readonly PeriodChoice[] = ['all', ...periodPresets];
const isPeriodChoice = (value: unknown): value is PeriodChoice => periodChoices.some((choice) => choice === value);

/**
 * A FilterBar's filters from 50rem: a row of buttons under the search, one
 * per filter, each naming it and what it is set to («النوع: الكل»،
 * «المخزون في: فرع العليا»). Each opens a menu of its values: boxes to tick
 * for a filter of several values, which stays open; one choice for a filter
 * of one value or a period, which closes it. A filter that narrows the list
 * is drawn in ink, and «امسح الفلاتر» follows the row. A custom period's two
 * days come under it.
 */
export function FilterMenus({ schema, view, actions }: { schema: TableViewSchema; view: TableView; actions: TableViewActions }) {
  const strings = useDesignStrings();
  const rowRef = useRef<HTMLDivElement>(null);
  const ranges = schema.filters.filter(
    (filter): filter is PeriodFilter => filter.type === 'period' && view.periods[filter.id]?.preset === 'custom',
  );

  function clearFilters() {
    actions.clearFilters();
    // «امسح الفلاتر» goes with the filters: focus stays in the row, on its first button.
    rowRef.current?.querySelector('button')?.focus();
  }

  return (
    <>
      <div ref={rowRef} role="group" aria-label={strings.filters.filters} className="flex flex-wrap items-center gap-2">
        {schema.filters.map((filter) => {
          if (filter.type === 'period') return <PeriodMenu key={filter.id} filter={filter} value={view.periods[filter.id]} actions={actions} />;
          const picked = view.options[filter.id] ?? [];
          return filter.single ? (
            <SingleMenu key={filter.id} filter={filter} all={filter.single.all} picked={picked[0] ?? null} actions={actions} />
          ) : (
            <OptionsMenu key={filter.id} filter={filter} picked={picked} actions={actions} />
          );
        })}
        {activeFilterCount(view) > 0 ? (
          <Button variant="quiet" onClick={clearFilters}>
            {strings.filters.clearFilters}
          </Button>
        ) : null}
      </div>
      {ranges.map((filter) => (
        <CustomRange key={filter.id} filter={filter} value={view.periods[filter.id]} actions={actions} />
      ))}
    </>
  );
}

/**
 * A filter's button: its name, muted, then its value. Set, it is ink with
 * light text, as a ticked chip; its name reads as it shows («النوع: الكل»).
 */
function MenuButton({ label, set, children }: { label: string; set: boolean; children: ReactNode }) {
  const strings = useDesignStrings();
  return (
    <DropdownMenuTrigger
      data-slot="filter-menu-trigger"
      data-set={set ? '' : undefined}
      className={cn(
        'inline-flex h-11 max-w-full min-w-0 cursor-pointer items-center gap-2 rounded-12 border px-4 text-15 font-medium whitespace-nowrap transition-colors select-none',
        set ? 'border-transparent bg-ink text-panel' : 'border-line bg-panel text-ink hover:border-line-strong data-popup-open:border-line-strong',
      )}
    >
      <span className="max-w-80 min-w-0 truncate">
        {/* The catalog's «{filter}: {values}» with no values: the name and its punctuation, in the language's order.
            The space after it stands between the spans: a name computed span by span drops one that ends a span. */}
        <span className={set ? 'text-panel/75' : 'text-ink-2'}>{strings.filters.chip(label, []).trimEnd()}</span>{' '}
        <span className="font-semibold">{children}</span>
      </span>
      <ChevronDown aria-hidden className="size-4 shrink-0" />
    </DropdownMenuTrigger>
  );
}

/** The values picked, each isolated in its own direction, in the page's order. */
function Values({ options }: { options: readonly FilterOption[] }) {
  const strings = useDesignStrings();
  return options.map((option, index) => (
    <Fragment key={option.value}>
      {index > 0 ? strings.filters.separator : null}
      <bdi>{option.label}</bdi>
    </Fragment>
  ));
}

/** A filter of several values: a box to tick for each, the menu staying open. */
function OptionsMenu({ filter, picked, actions }: { filter: OptionsFilter; picked: readonly string[]; actions: TableViewActions }) {
  const strings = useDesignStrings();
  const chosen = filter.options.filter((option) => picked.includes(option.value));
  return (
    <DropdownMenu>
      <MenuButton label={filter.label} set={chosen.length > 0}>
        {chosen.length > 0 ? <Values options={chosen} /> : strings.filters.all}
      </MenuButton>
      <DropdownMenuContent>
        {filter.options.map((option) => (
          <DropdownMenuCheckboxItem
            key={option.value}
            checked={picked.includes(option.value)}
            onCheckedChange={() => actions.toggleOption(filter.id, option.value)}
          >
            {option.label}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A filter of one value or none: one choice, «none» first, which closes the menu. */
function SingleMenu({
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
  const chosen = filter.options.find((option) => option.value === picked);
  return (
    <DropdownMenu>
      <MenuButton label={filter.label} set={chosen !== undefined}>
        <bdi>{chosen?.label ?? all}</bdi>
      </MenuButton>
      <DropdownMenuContent>
        <DropdownMenuRadioGroup
          value={chosen?.value ?? NONE}
          onValueChange={(value: unknown) => actions.pickOption(filter.id, typeof value === 'string' && value !== NONE ? value : null)}
        >
          <DropdownMenuRadioItem value={NONE} closeOnClick>
            {all}
          </DropdownMenuRadioItem>
          {filter.options.map((option) => (
            <DropdownMenuRadioItem key={option.value} value={option.value} closeOnClick>
              {option.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A period: all days, a preset, or a custom range whose two days come under the row. */
function PeriodMenu({ filter, value, actions }: { filter: PeriodFilter; value: PeriodValue | undefined; actions: TableViewActions }) {
  const strings = useDesignStrings();

  function choose(choice: PeriodChoice) {
    if (choice === 'all') actions.setPeriod(filter.id, null);
    else if (choice === 'custom') actions.setPeriod(filter.id, { preset: 'custom', from: value?.from, to: value?.to });
    else actions.setPeriod(filter.id, { preset: choice });
  }

  return (
    <DropdownMenu>
      <MenuButton label={filter.label} set={periodIsActive(value)}>
        <bdi>{value ? describePeriod(value, strings) : strings.filters.period.all}</bdi>
      </MenuButton>
      <DropdownMenuContent>
        <DropdownMenuRadioGroup
          value={value?.preset ?? 'all'}
          onValueChange={(choice: unknown) => {
            if (isPeriodChoice(choice)) choose(choice);
          }}
        >
          {periodChoices.map((choice) => (
            <DropdownMenuRadioItem key={choice} value={choice} closeOnClick>
              {strings.filters.period[choice]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A custom period's first and last days, under the row, named by their filter. */
function CustomRange({ filter, value, actions }: { filter: PeriodFilter; value: PeriodValue | undefined; actions: TableViewActions }) {
  const strings = useDesignStrings();

  function setEnd(end: 'from' | 'to', day: string) {
    const next: PeriodValue = { preset: 'custom', from: value?.from, to: value?.to, [end]: day || undefined };
    actions.setPeriod(filter.id, next);
  }

  return (
    <fieldset className="flex flex-wrap gap-3">
      <legend className="sr-only">{filter.label}</legend>
      <Field label={strings.filters.period.from} className="w-48">
        <Input type="date" dir="ltr" value={value?.from ?? ''} max={value?.to} onChange={(event) => setEnd('from', event.target.value)} />
      </Field>
      <Field label={strings.filters.period.to} className="w-48">
        <Input type="date" dir="ltr" value={value?.to ?? ''} min={value?.from} onChange={(event) => setEnd('to', event.target.value)} />
      </Field>
    </fieldset>
  );
}
