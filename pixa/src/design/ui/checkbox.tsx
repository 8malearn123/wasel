import { Checkbox as CheckboxPrimitive } from '@base-ui/react/checkbox';
import { Check, Minus } from 'lucide-react';
import { cn } from '@/lib/utils';

/*
 * Checkbox, after shadcn/ui's (Base UI flavor), restyled to PIXA's tokens: a
 * 24px box (radius 8, the counters' radius: at 20px it read as a radio) with
 * a `line-strong` border (3.39:1), filled in ink when ticked,
 * with a minus when only some of a group is ticked. The box sits in a 44px
 * touch target; the focus ring is drawn around the box, not the target.
 *
 *   <Checkbox aria-label="اختر الفاتورة 1024" checked={…} onCheckedChange={…} />
 */

export interface CheckboxProps extends Omit<CheckboxPrimitive.Root.Props, 'className'> {
  className?: string;
}

export function Checkbox({ className, ...props }: CheckboxProps) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        'group inline-flex size-11 shrink-0 cursor-pointer items-center justify-center outline-none data-disabled:cursor-not-allowed data-disabled:opacity-50',
        className,
      )}
      {...props}
    >
      <span className="flex size-6 items-center justify-center rounded-8 border border-line-strong bg-panel text-panel transition-colors group-hover:border-ink group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-focus group-data-checked:border-ink group-data-checked:bg-ink group-data-indeterminate:border-ink group-data-indeterminate:bg-ink">
        <CheckboxPrimitive.Indicator
          className="flex"
          render={(indicatorProps, state) => (
            <span {...indicatorProps}>
              {state.indeterminate ? <Minus size={16} strokeWidth={2.5} /> : <Check size={16} strokeWidth={2.5} />}
            </span>
          )}
        />
      </span>
    </CheckboxPrimitive.Root>
  );
}
