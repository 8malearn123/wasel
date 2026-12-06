import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';
import { useFieldControl } from './field-context';

export interface InputProps extends Omit<ComponentProps<'input'>, 'size'> {
  /** 44px (md), or 52px (lg) for a field that leads the screen, like a search. */
  size?: 'md' | 'lg';
}

const sizeClasses = {
  md: 'h-11 px-3 text-15',
  lg: 'h-13 px-4 text-17',
} as const;

/**
 * A text field: white, with a `line-strong` border (3.39:1, direction.md) that
 * turns `bad` when invalid. Inside a <Field> it takes the label, hint and
 * error from it. For digits typed left to right (a phone, an IMEI), pass
 * `dir="ltr"` and an `inputMode`.
 */
export function Input({ size = 'md', className, ...props }: InputProps) {
  const field = useFieldControl();
  return (
    <input
      {...field}
      {...props}
      className={cn(
        'w-full min-w-0 rounded-12 border border-line-strong bg-panel text-ink transition-colors placeholder:text-ink-2 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-bad',
        sizeClasses[size],
        className,
      )}
    />
  );
}
