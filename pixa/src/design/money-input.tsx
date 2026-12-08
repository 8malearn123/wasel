import { useDirection } from '@base-ui/react/direction-provider';
import { useId } from 'react';
import { cn } from '@/lib/utils';
import { useFieldControl } from './field-context';
import { Input, type InputProps } from './input';
import { RiyalSign } from './riyal-sign';
import { useDesignStrings } from './strings';

export type MoneyInputProps = Omit<InputProps, 'type' | 'inputMode' | 'dir'>;

/**
 * An amount typed with the keyboard, in riyals: «3499» or «3499.50». For a
 * form's prices and costs; the till's amounts are <NumPad>'s.
 *
 * Its value is the text as typed, so a half-typed amount stays as it is:
 * read it with `readAmount()` when the form is sent, and write a saved
 * amount into it with `amountText()`. The digits run left to right in
 * either language, with the Riyal sign at the field's end, read out as
 * «ريال» after the field's name. Inside a <Field> it takes the label, hint
 * and error from it.
 */
export function MoneyInput({ className, size = 'md', 'aria-describedby': describedBy, ...props }: MoneyInputProps) {
  const strings = useDesignStrings();
  const direction = useDirection();
  const field = useFieldControl();
  const currencyId = useId();
  const description = [field?.['aria-describedby'], describedBy, currencyId].filter(Boolean).join(' ');
  return (
    <div data-slot="money-input" className="relative">
      <Input
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        {...props}
        dir="ltr"
        size={size}
        aria-describedby={description}
        // The field is left to right inside an Arabic page: its own start is the page's end, where the sign is.
        className={cn('tabular-nums', direction === 'rtl' ? 'ps-10' : 'pe-10', className)}
      />
      <span aria-hidden className="pointer-events-none absolute inset-y-0 end-3 flex items-center text-ink-2">
        <RiyalSign size={size === 'lg' ? 20 : 18} strokeWidth={2.4} />
      </span>
      <span id={currencyId} className="sr-only">
        {strings.currency}
      </span>
    </div>
  );
}
