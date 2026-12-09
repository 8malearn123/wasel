import { PackageSearch, SearchX } from 'lucide-react';
import { memo, useDeferredValue, useMemo, type KeyboardEvent, type RefObject } from 'react';
import {
  Button,
  ChoiceChips,
  EmptyState,
  ErrorState,
  formatImei,
  Money,
  ScanInput,
  Spinner,
  useBreakpoint,
  useMediaQuery,
  type ScanEvent,
} from '@/design';
import { useFormat, useT } from '@/i18n';
import { cn } from '@/lib/utils';
import type { Sellable } from './api';
import { searchIndex, SELLABLE_GROUPS, type SellableGroup, type SellableIndex } from './sellables';

/** As many tiles as a screen shows well; typing narrows the rest. */
export const RESULTS_SHOWN = 60;

interface SearchPanelProps {
  index: SellableIndex;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  query: string;
  onQueryChange: (query: string) => void;
  group: SellableGroup;
  onGroupChange: (group: SellableGroup) => void;
  onScan: (scan: ScanEvent) => void;
  onPick: (item: Sellable) => void;
  /** Enter in the empty field: on a keyboard, scan, scan, Enter pays. */
  onSubmitEmpty: () => void;
  /** The results, for the keyboard: ↓ from the field goes to the first. */
  resultsRef: RefObject<HTMLDivElement | null>;
  className?: string;
}

/**
 * Finding what to sell: the field a scanner types into (a scan anywhere on
 * the page lands here too, useClaimScans), the groups, and the tiles. The
 * search runs in the browser on every key (./sellables.ts); React keeps
 * typing ahead of the tiles (useDeferredValue).
 */
export function SearchPanel({
  index,
  loading,
  failed,
  onRetry,
  query,
  onQueryChange,
  group,
  onGroupChange,
  onScan,
  onPick,
  onSubmitEmpty,
  resultsRef,
  className,
}: SearchPanelProps) {
  const t = useT();
  const format = useFormat();
  // A keyboard and a pointer that hovers: a computer at the till. A tablet keeps its keyboard down.
  const desktop = useMediaQuery('(hover: hover) and (pointer: fine)');
  // A phone's field holds the short hint whole; its name, read out, stays in full.
  const wide = useBreakpoint('sm');
  const deferredQuery = useDeferredValue(query);
  const deferredGroup = useDeferredValue(group);
  const result = useMemo(
    () => searchIndex(index, deferredQuery, { group: deferredGroup, limit: RESULTS_SHOWN }),
    [index, deferredQuery, deferredGroup],
  );

  function onFieldKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter' && !event.nativeEvent.isComposing && query.trim() === '') {
      event.preventDefault();
      onSubmitEmpty();
      return;
    }
    if (event.key !== 'ArrowDown') return;
    const first = resultsRef.current?.querySelector<HTMLButtonElement>('button[data-sellable]');
    if (first) {
      event.preventDefault();
      first.focus();
    }
  }

  let body;
  if (loading && index.entries.length === 0) {
    body = (
      <div className="flex items-center justify-center gap-2 py-12 text-15 text-ink-2">
        <Spinner size="sm" decorative />
        {t('sell.search.loading')}
      </div>
    );
  } else if (failed && index.entries.length === 0) {
    body = (
      <ErrorState
        headingLevel={3}
        title={t('sell.search.loadFailed')}
        fix={t('sell.search.loadFailedFix')}
        action={<Button onClick={onRetry}>{t('actions.retry.label')}</Button>}
      />
    );
  } else if (index.entries.length === 0) {
    body = <EmptyState headingLevel={3} icon={<PackageSearch />} title={t('sell.search.nothingHere')} description={t('sell.search.nothingHereFix')} />;
  } else if (result.items.length === 0) {
    body = <EmptyState headingLevel={3} icon={<SearchX />} title={t('sell.search.empty')} description={t('sell.search.emptyFix')} />;
  } else {
    body = (
      <>
        <ul className="grid grid-cols-2 gap-3 @prose:grid-cols-3" data-slot="sellables">
          {result.items.map((item) => (
            <li key={item.unit_id ?? item.variant_id} className="flex">
              <SellableTile item={item} onPick={onPick} />
            </li>
          ))}
        </ul>
        {result.total > result.items.length ? (
          <p className="py-4 text-center text-13 text-ink-2">
            {t('sell.search.more', { shown: format.quantity(result.items.length), total: format.quantity(result.total) })}
          </p>
        ) : null}
      </>
    );
  }

  return (
    <section aria-label={t('sell.search.label')} className={cn('flex min-w-0 flex-col gap-3', className)}>
      <ScanInput
        label={t('sell.search.label')}
        hideLabel
        placeholder={wide ? t('sell.search.label') : t('sell.search.short')}
        value={query}
        onValueChange={onQueryChange}
        onScan={onScan}
        onKeyDown={onFieldKeyDown}
        autoFocus={desktop}
        data-sell-search=""
      />
      <ChoiceChips
        label={t('sell.search.groups.label')}
        hideLabel
        scroll
        value={group}
        onValueChange={onGroupChange}
        options={SELLABLE_GROUPS.map((value) => ({ value, label: t(`sell.search.groups.${value}`) }))}
      />
      <div ref={resultsRef} className="@container min-h-0 flex-1 md:overflow-y-auto md:overscroll-contain" aria-live="off">
        {body}
      </div>
    </section>
  );
}

/** One thing to sell: its kind, its name, how it differs, its price and what is here. */
const SellableTile = memo(function SellableTile({ item, onPick }: { item: Sellable; onPick: (item: Sellable) => void }) {
  const t = useT();
  const format = useFormat();
  const used = item.kind === 'unit';
  const kind =
    used && item.condition !== null && item.condition !== 'new'
      ? t(`sell.search.condition.${conditionKey(item.condition)}`)
      : t(`sell.search.kind.${item.product_kind ?? 'accessory'}`);
  const detail = used
    ? [item.grade ? t('sell.search.grade', { grade: item.grade }) : null, item.imei1 ? formatImei(item.imei1) : item.serial_no].filter(Boolean).join(' · ')
    : (item.sku ?? '');
  const soldOut = item.available_here !== null && item.available_here <= 0;
  return (
    <button
      type="button"
      data-sellable={item.unit_id ?? item.variant_id}
      onClick={() => onPick(item)}
      className="flex min-h-32 w-full cursor-pointer flex-col items-start gap-1 rounded-18 border border-line bg-panel p-4 text-start transition-colors hover:bg-surface active:scale-98"
    >
      <span className="text-12 text-ink-2">{kind}</span>
      <span className="line-clamp-2 text-15 font-semibold text-ink">{item.label}</span>
      {detail ? (
        <span className="text-13 text-ink-2" dir="auto">
          {detail}
        </span>
      ) : null}
      <span className="mt-auto flex w-full flex-wrap items-end justify-between gap-x-2 gap-y-1 pt-2">
        <Money halalas={item.price} className="text-17 font-semibold text-ink" />
        {item.available_here === null ? null : (
          <span className={cn('text-12', soldOut ? 'text-bad' : 'text-ink-2')}>
            {soldOut ? t('sell.search.soldOut') : t('sell.search.available', { count: format.quantity(item.available_here) })}
          </span>
        )}
      </span>
    </button>
  );
});

function conditionKey(condition: string): 'new' | 'open_box' | 'used' | 'refurbished' {
  return condition === 'open_box' || condition === 'refurbished' || condition === 'new' ? condition : 'used';
}
