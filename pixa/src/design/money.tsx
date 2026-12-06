import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';
import { formatMoney, type MoneyDecimals } from './format-money';
import { RiyalSign } from './riyal-sign';
import { useDesignStrings } from './strings';

export interface MoneyProps extends Omit<ComponentProps<'span'>, 'children'> {
  /** The amount as an integer number of halalas (100 = 1 riyal). */
  halalas: number;
  decimals?: MoneyDecimals;
}

/**
 * An amount in riyals with the Riyal sign, in Latin digits that keep the same
 * width (tabular), with a real minus sign when negative. It takes the size and
 * color of the text around it: `<Money className="text-40 font-semibold" … />`.
 */
export function Money({ halalas, decimals = 'auto', className, ...props }: MoneyProps) {
  const strings = useDesignStrings();
  const { text, negative } = formatMoney(halalas, decimals);
  return (
    <span data-negative={negative || undefined} className={cn('money', className)} {...props}>
      {/* An isolated left-to-right run: the minus stays on the digits' left in Arabic text. */}
      <span dir="ltr">{text}</span>
      <RiyalSign strokeWidth={2.4} />
      <span className="sr-only">{strings.currency}</span>
    </span>
  );
}
