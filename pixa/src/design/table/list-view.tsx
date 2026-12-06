import type { RowData } from '@tanstack/react-table';
import { useWindowVirtualizer } from '@tanstack/react-virtual';
import { memo, useEffect, useRef, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { useDesignStrings } from '../strings';
import { Checkbox } from '../ui/checkbox';
import type { TableRow } from './table-model';
import { useScrollMargin } from './use-scroll-margin';

/** Every list row is the same height: two lines of text and 12px above and below. */
export const LIST_ROW_PX = 72;

/** How a row reads on a phone, where there is no room for columns. */
export interface PhoneRow<T> {
  /** The first line: what the row is. «فاتورة 1024 · عبدالله». */
  primary: (row: T) => ReactNode;
  /** The second line, muted: when, and its status. */
  secondary?: (row: T) => ReactNode;
  /** At the end of the row: usually the amount. */
  trailing?: (row: T) => ReactNode;
}

export interface ListViewProps<T extends RowData> {
  label: string;
  rows: readonly TableRow<T>[];
  phone: PhoneRow<T>;
  rowLabel: (row: T) => string;
  selectable: boolean;
  onRowOpen?: (row: T) => void;
  onEndReached?: () => void;
}

/**
 * The table below md: a list of rows, each a primary line, a secondary line
 * and a trailing value, never a table to scroll sideways. Virtualized against
 * the window like the grid. A row that opens is a button; a row that can be
 * ticked starts with its checkbox.
 */
export function ListView<T extends RowData>({ label, rows, phone, rowLabel, selectable, onRowOpen, onEndReached }: ListViewProps<T>) {
  const strings = useDesignStrings();
  const listRef = useRef<HTMLUListElement>(null);
  const scrollMargin = useScrollMargin(listRef);
  const virtualizer = useWindowVirtualizer({
    count: rows.length,
    estimateSize: () => LIST_ROW_PX,
    overscan: 6,
    scrollMargin,
    getItemKey: (index) => rows[index]?.id ?? index,
  });
  const items = virtualizer.getVirtualItems();
  const lastIndex = items.at(-1)?.index ?? -1;

  useEffect(() => {
    if (onEndReached && rows.length > 0 && lastIndex >= rows.length - 10) onEndReached();
  }, [lastIndex, rows.length, onEndReached]);

  return (
    <ul
      ref={listRef}
      aria-label={label}
      data-slot="data-table-list"
      className="relative rounded-18 bg-panel"
      style={{ height: virtualizer.getTotalSize() }}
    >
      {items.map((item) => {
        const row = rows[item.index];
        if (!row) return null;
        return (
          <ListRow
            key={item.key}
            row={row}
            position={item.index + 1}
            size={rows.length}
            top={item.start - virtualizer.options.scrollMargin}
            phone={phone}
            checkboxLabel={selectable ? strings.table.selectRow(rowLabel(row.original)) : undefined}
            selected={selectable ? row.getIsSelected() : false}
            onRowOpen={onRowOpen}
          />
        );
      })}
    </ul>
  );
}

interface ListRowProps<T extends RowData> {
  row: TableRow<T>;
  /** 1 for the first row. */
  position: number;
  size: number;
  /** Its offset from the top of the list, in px. */
  top: number;
  phone: PhoneRow<T>;
  /** The row's checkbox name, when rows can be ticked. */
  checkboxLabel?: string;
  selected: boolean;
  onRowOpen?: (row: T) => void;
}

function ListRowView<T extends RowData>({ row, position, size, top, phone, checkboxLabel, selected, onRowOpen }: ListRowProps<T>) {
  const content = (
    <>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-15 font-medium">{phone.primary(row.original)}</span>
        {phone.secondary ? <span className="truncate text-13 text-ink-2">{phone.secondary(row.original)}</span> : null}
      </span>
      {phone.trailing ? <span className="shrink-0 text-15 font-semibold">{phone.trailing(row.original)}</span> : null}
    </>
  );
  return (
    <li
      aria-setsize={size}
      aria-posinset={position}
      data-selected={selected || undefined}
      className={cn(
        'absolute inset-x-0 top-0 flex h-18 items-center border-b border-line last:border-b-0 data-selected:bg-surface',
        checkboxLabel === undefined ? 'ps-4' : 'ps-1',
      )}
      style={{ transform: `translateY(${top}px)` }}
    >
      {checkboxLabel === undefined ? null : (
        <Checkbox aria-label={checkboxLabel} checked={selected} onCheckedChange={(checked) => row.toggleSelected(checked)} />
      )}
      {onRowOpen ? (
        <button
          type="button"
          onClick={() => onRowOpen(row.original)}
          className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-3 pe-4 text-start outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
        >
          {content}
        </button>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-3 pe-4">{content}</div>
      )}
    </li>
  );
}

/** A row that stays on screen while the list scrolls is not drawn again (keep `phone` and `onRowOpen` stable). */
const ListRow = memo(ListRowView) as typeof ListRowView;
