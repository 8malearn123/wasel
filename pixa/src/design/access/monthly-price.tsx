import { cn } from '@/lib/utils';
import { Money } from '../money';
import { useDesignStrings } from '../strings';

export interface MonthlyPriceProps {
  /** Monthly, before VAT, in halalas: `price_monthly` from `api.list_addons`. */
  net: number;
  /** The same with VAT, as the database totals it: `price_monthly_with_vat`. Null shows the net price alone. */
  withVat: number | null;
  /** After the net price: «شهريًا، قبل الضريبة» by default; «لكل فرع شهريًا، قبل الضريبة» for extra branches. */
  per?: string;
  /** `lg` leads an offer or an add-on's page; `md` sits in a row or a notice. */
  size?: 'lg' | 'md';
  /** `center` under a centered offer (AddonGate). */
  align?: 'start' | 'center';
  className?: string;
}

/**
 * A price of PIXA's own, as D13 sets it: before VAT, with the VAT-inclusive
 * price beside it, both from the database (the screen computes no money).
 *
 *   49 ر.س شهريًا، قبل الضريبة
 *   56.35 ر.س شاملة الضريبة
 */
export function MonthlyPrice({ net, withVat, per, size = 'md', align = 'start', className }: MonthlyPriceProps) {
  const strings = useDesignStrings();
  const centered = align === 'center';
  return (
    <p data-slot="monthly-price" className={cn('flex flex-col gap-1', centered && 'items-center text-center', className)}>
      <span className={cn('flex flex-wrap items-baseline gap-x-1 text-ink-2', size === 'lg' ? 'text-15' : 'text-13', centered && 'justify-center')}>
        <Money halalas={net} className={cn('font-semibold text-ink', size === 'lg' ? 'text-20' : 'text-15')} />
        {per ?? strings.access.perMonth}
      </span>
      {withVat === null ? null : (
        <span className={cn('flex flex-wrap items-baseline gap-x-1 text-13 text-ink-2', centered && 'justify-center')}>
          <Money halalas={withVat} />
          {strings.access.withVat}
        </span>
      )}
    </p>
  );
}
