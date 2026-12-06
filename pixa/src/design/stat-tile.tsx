import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface StatTileProps {
  /** What is counted: «الفواتير», «في الدرج». */
  label: ReactNode;
  /** The number or amount, e.g. `<Money halalas={685000} />`. */
  value: ReactNode;
  /** One short line under the value: a comparison, a period. */
  detail?: ReactNode;
  /** md: 20px values, for rows of stats. lg: 28px, for the one stat a screen leads with. */
  size?: 'md' | 'lg';
  className?: string;
}

/**
 * One figure with its label: the single pattern for numbers across PIXA, on a
 * panel or on a money surface (where it turns on-navy by itself). Place tiles
 * in a <StatGroup>: they are a definition list.
 */
export function StatTile({ label, value, detail, size = 'md', className }: StatTileProps) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1', className)}>
      <dt className="text-13 text-ink-2 money:text-on-navy-2">{label}</dt>
      <dd
        className={cn(
          'font-semibold text-ink tabular-nums money:text-on-navy',
          size === 'lg' ? 'text-28 leading-number' : 'text-20 leading-heading',
        )}
      >
        {value}
      </dd>
      {detail ? <dd className="text-13 text-ink-2 money:text-on-navy-2">{detail}</dd> : null}
    </div>
  );
}

export interface StatGroupProps extends ComponentProps<'dl'> {
  /** Tiles per row. Four become two rows of two on a phone. */
  columns?: 2 | 3 | 4;
}

const columnClasses = {
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-2 sm:grid-cols-4',
} as const;

/** A row of StatTiles, as one definition list. */
export function StatGroup({ columns = 3, className, ...props }: StatGroupProps) {
  return <dl className={cn('grid gap-4', columnClasses[columns], className)} {...props} />;
}
