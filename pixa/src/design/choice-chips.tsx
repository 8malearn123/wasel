import { useId, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface ChoiceChip<T extends string> {
  value: T;
  label: ReactNode;
  /** A lucide icon before the label, 20px: `<Banknote className="size-5" aria-hidden />`. */
  icon?: ReactNode;
  disabled?: boolean;
}

export interface ChoiceChipsProps<T extends string> {
  /** What is chosen: «طريقة الدفع». Read as the group's name. */
  label: ReactNode;
  /** Read by screen readers only, when the chips say it themselves. */
  hideLabel?: boolean;
  value: T;
  onValueChange: (value: T) => void;
  options: readonly ChoiceChip<T>[];
  /** 44px (md), or 52px (lg) for the main choice of an area. */
  size?: 'md' | 'lg';
  /** One row that scrolls sideways, for a phone: the search's groups. */
  scroll?: boolean;
  /** The chips share the row's width equally: the tenders under the cart. */
  fill?: boolean;
  className?: string;
}

/**
 * One choice of a few, shown all at once: radio buttons drawn as chips
 * (the tenders, the search's groups, a discount's kind). Arrow keys move
 * between them, as in any radio group. The chosen one is ink on light, and
 * on-navy inside a money surface (direction.md rule 9).
 */
export function ChoiceChips<T extends string>({
  label,
  hideLabel = false,
  value,
  onValueChange,
  options,
  size = 'md',
  scroll = false,
  fill = false,
  className,
}: ChoiceChipsProps<T>) {
  const name = useId();
  return (
    <fieldset className={cn('min-w-0', className)} data-slot="choice-chips">
      <legend className={cn(hideLabel ? 'sr-only' : 'mb-2 text-13 font-medium text-ink-2 money:text-on-navy-2')}>{label}</legend>
      <div className={cn('flex gap-2', scroll ? 'flex-nowrap overflow-x-auto' : 'flex-wrap', fill && 'flex-nowrap')}>
        {options.map((option) => (
          <label key={option.value} className={cn('relative', scroll && 'shrink-0', fill && 'min-w-0 flex-1')}>
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              disabled={option.disabled}
              onChange={() => onValueChange(option.value)}
              className="peer sr-only"
            />
            <span
              className={cn(
                'inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-12 border border-line bg-panel font-medium whitespace-nowrap text-ink-2 transition-colors select-none',
                size === 'lg' ? 'h-13 px-5 text-17' : 'h-11 px-4 text-15',
                'peer-checked:border-transparent peer-checked:bg-ink peer-checked:text-panel',
                'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus',
                'peer-disabled:cursor-not-allowed peer-disabled:opacity-50',
                'money:border-transparent money:bg-navy-2 money:text-on-navy money:peer-checked:bg-on-navy money:peer-checked:text-navy',
              )}
            >
              {option.icon}
              {option.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
