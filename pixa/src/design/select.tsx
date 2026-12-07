import { ChevronDown } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';
import { useFieldControl } from './field-context';

export interface SelectProps extends Omit<ComponentProps<'select'>, 'size' | 'multiple'> {
  /** 44px (md), or 52px (lg). */
  size?: 'md' | 'lg';
}

const sizeClasses = {
  md: 'h-11 ps-3 pe-10 text-15',
  lg: 'h-13 ps-4 pe-12 text-17',
} as const;

/**
 * A choice among a few known values, on the platform's own picker: the
 * wheel on a phone, the list on a computer, each read out by its screen
 * reader. It looks like <Input>, and inside a <Field> takes the label, hint
 * and error from it. The options are its children: `<option value="…">`.
 */
export function Select({ size = 'md', className, children, ...props }: SelectProps) {
  const field = useFieldControl();
  return (
    <div data-slot="select" className="relative">
      <select
        {...field}
        {...props}
        className={cn(
          'w-full min-w-0 cursor-pointer appearance-none rounded-12 border border-line-strong bg-panel text-ink transition-colors disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-bad',
          sizeClasses[size],
          className,
        )}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden
        size={20}
        className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-ink-2"
      />
    </div>
  );
}
