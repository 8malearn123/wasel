import { Tooltip as TooltipPrimitive } from '@base-ui/react/tooltip';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/*
 * Tooltip, after shadcn/ui's (Base UI flavor), restyled to PIXA's tokens.
 *
 * A tooltip is a visual hint for mouse and keyboard users only: touch and
 * screen reader users never see it. The trigger keeps its own accessible name
 * (an IconButton's `label`), and the tooltip repeats it.
 *
 *   <Tooltip>
 *     <TooltipTrigger render={<IconButton label="اطبع" icon={<Printer />} />} />
 *     <TooltipContent>اطبع</TooltipContent>
 *   </Tooltip>
 */

/** Open delay shared by all tooltips; moving along a toolbar then opens the next at once. In <DesignProvider>. */
export function TooltipProvider({ children }: { children: ReactNode }) {
  return <TooltipPrimitive.Provider delay={500}>{children}</TooltipPrimitive.Provider>;
}

export function Tooltip(props: TooltipPrimitive.Root.Props) {
  return <TooltipPrimitive.Root {...props} />;
}

export interface TooltipTriggerProps extends Omit<TooltipPrimitive.Trigger.Props, 'className'> {
  className?: string;
}

/** Usually rendered as the element it describes: `render={<IconButton … />}`. */
export function TooltipTrigger({ className, ...props }: TooltipTriggerProps) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" className={className} {...props} />;
}

export interface TooltipContentProps extends Omit<TooltipPrimitive.Popup.Props, 'className'> {
  /** Where it opens; it flips by itself when there is no room. */
  side?: TooltipPrimitive.Positioner.Props['side'];
  align?: TooltipPrimitive.Positioner.Props['align'];
  className?: string;
}

export function TooltipContent({ side = 'top', align = 'center', className, ...props }: TooltipContentProps) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Positioner side={side} align={align} sideOffset={8} className="z-50">
        <TooltipPrimitive.Popup
          data-slot="tooltip-content"
          className={cn(
            'max-w-64 origin-anchor rounded-8 bg-ink px-2 py-1 text-13 text-panel transition data-ending-style:scale-98 data-ending-style:opacity-0 data-instant:transition-none data-starting-style:scale-98 data-starting-style:opacity-0',
            className,
          )}
          {...props}
        />
      </TooltipPrimitive.Positioner>
    </TooltipPrimitive.Portal>
  );
}
