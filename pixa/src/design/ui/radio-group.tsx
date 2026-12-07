import { Radio as RadioPrimitive } from '@base-ui/react/radio';
import { RadioGroup as RadioGroupPrimitive } from '@base-ui/react/radio-group';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/*
 * RadioGroup, after shadcn/ui's (Base UI flavor), restyled to PIXA's tokens:
 * one choice of a few, all in sight. Each choice is a 24px circle with a
 * `line-strong` border (3.39:1) and a dot in ink when chosen, in a 44px
 * target that takes its words too; the focus ring is drawn around the
 * circle. The arrows move between the choices, as the APG radio group does.
 *
 *   <RadioGroup aria-labelledby={legendId} value={mode} onValueChange={setMode}>
 *     <RadioItem value="allow">بلا موافقة</RadioItem>
 *     <RadioItem value="approval">بموافقة مدير دائمًا</RadioItem>
 *   </RadioGroup>
 */

export interface RadioGroupProps<Value> extends Omit<RadioGroupPrimitive.Props<Value>, 'className'> {
  className?: string;
}

/** The choices, one under the other unless `className` lays them out otherwise. */
export function RadioGroup<Value>({ className, ...props }: RadioGroupProps<Value>) {
  return <RadioGroupPrimitive data-slot="radio-group" className={cn('flex flex-col', className)} {...props} />;
}

export interface RadioItemProps extends Omit<RadioPrimitive.Root.Props, 'className' | 'children' | 'render'> {
  /** The choice's words: what it shows, and its name as read. */
  children: ReactNode;
  className?: string;
}

/** One choice of a <RadioGroup>: the circle, then its words; the whole row is the target. */
export function RadioItem({ children, className, ...props }: RadioItemProps) {
  return (
    <label
      data-slot="radio-item"
      className={cn(
        'flex min-h-11 cursor-pointer items-center gap-1 pe-2 text-15 text-ink has-data-disabled:cursor-not-allowed has-data-disabled:opacity-50',
        className,
      )}
    >
      <RadioPrimitive.Root className="group inline-flex size-11 shrink-0 items-center justify-center outline-none" {...props}>
        <span className="flex size-6 items-center justify-center rounded-full border border-line-strong bg-panel transition-colors group-hover:border-ink group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-focus group-data-checked:border-ink">
          <RadioPrimitive.Indicator className="size-3 rounded-full bg-ink data-unchecked:hidden" />
        </span>
      </RadioPrimitive.Root>
      {children}
    </label>
  );
}
