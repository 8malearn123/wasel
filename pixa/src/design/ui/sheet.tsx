import { useDirection } from '@base-ui/react/direction-provider';
import { Drawer as DrawerPrimitive } from '@base-ui/react/drawer';
import { X } from 'lucide-react';
import { createContext, use, type ComponentProps } from 'react';
import { cn } from '@/lib/utils';
import { buttonClasses } from '../button-classes';
import { useDesignStrings } from '../strings';
import { useBreakpoint } from '../use-media-query';

/*
 * Sheet, on Base UI's Drawer (a Dialog that can be swiped away): a bottom
 * sheet on phones and an inline-end side sheet from the md breakpoint, so the
 * same filters, details or «المزيد» open where a thumb or a pointer expects
 * them. Radius 22 on its free edges, the one shadow, open in 250ms (at once
 * under «reduce motion»). Focus moves into it, stays in it, and goes back to
 * the trigger; Escape and a swipe close it. It clears the home indicator and
 * the notch (base.css, safe-area-sheet-*).
 *
 *   <Sheet>
 *     <SheetTrigger className={buttonClasses()}>الفلاتر</SheetTrigger>
 *     <SheetContent>
 *       <SheetHeader>
 *         <SheetTitle>…</SheetTitle>
 *         <SheetDescription>…</SheetDescription>
 *       </SheetHeader>
 *       <SheetBody>…</SheetBody>
 *       <SheetFooter>…</SheetFooter>
 *     </SheetContent>
 *   </Sheet>
 */

/** Where the sheet opens. `auto`: the bottom on phones, the end (left in Arabic) from md. */
export type SheetSide = 'auto' | 'bottom' | 'end';
type ResolvedSide = Exclude<SheetSide, 'auto'>;

const SheetSideContext = createContext<ResolvedSide>('bottom');

export interface SheetProps extends Omit<DrawerPrimitive.Root.Props, 'swipeDirection'> {
  side?: SheetSide;
}

export function Sheet({ side = 'auto', ...props }: SheetProps) {
  const wide = useBreakpoint('md');
  const direction = useDirection();
  const resolved: ResolvedSide = side === 'auto' ? (wide ? 'end' : 'bottom') : side;
  // It is swiped away towards the edge it came from.
  const swipeDirection = resolved === 'bottom' ? 'down' : direction === 'rtl' ? 'left' : 'right';
  return (
    <SheetSideContext value={resolved}>
      <DrawerPrimitive.Root swipeDirection={swipeDirection} {...props} />
    </SheetSideContext>
  );
}

export interface SheetTriggerProps extends Omit<DrawerPrimitive.Trigger.Props, 'className'> {
  className?: string;
}

export function SheetTrigger({ className, ...props }: SheetTriggerProps) {
  return <DrawerPrimitive.Trigger data-slot="sheet-trigger" className={className} {...props} />;
}

export interface SheetCloseProps extends Omit<DrawerPrimitive.Close.Props, 'className'> {
  className?: string;
}

export function SheetClose({ className, ...props }: SheetCloseProps) {
  return <DrawerPrimitive.Close data-slot="sheet-close" className={className} {...props} />;
}

export interface SheetContentProps extends Omit<DrawerPrimitive.Popup.Props, 'className'> {
  className?: string;
}

export function SheetContent({ className, children, ...props }: SheetContentProps) {
  const side = use(SheetSideContext);
  const bottom = side === 'bottom';
  return (
    <DrawerPrimitive.Portal>
      <DrawerPrimitive.Backdrop
        data-slot="sheet-backdrop"
        className="fixed inset-0 z-50 bg-scrim sheet-backdrop-motion"
      />
      <DrawerPrimitive.Viewport
        data-slot="sheet-viewport"
        className={cn('fixed inset-0 z-50 flex', bottom ? 'items-end' : 'justify-end')}
      >
        <DrawerPrimitive.Popup
          data-slot="sheet-content"
          data-side={side}
          className={cn(
            'flex w-full flex-col bg-panel text-ink shadow-float outline-none sheet-motion',
            bottom ? 'max-h-sheet rounded-t-22 safe-area-sheet-bottom' : 'h-full max-w-sheet rounded-s-22 safe-area-sheet-side',
            className,
          )}
          {...props}
        >
          {bottom ? (
            // The grabber: says the sheet can be swiped down. Decoration only.
            <span aria-hidden className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-8 bg-line-strong" />
          ) : null}
          {children}
        </DrawerPrimitive.Popup>
      </DrawerPrimitive.Viewport>
    </DrawerPrimitive.Portal>
  );
}

/** Title and description, with the ✕ at the end of the row. Every sheet has one: the title names it. */
export function SheetHeader({ className, children, ...props }: ComponentProps<'div'>) {
  const strings = useDesignStrings();
  return (
    <div data-slot="sheet-header" className={cn('flex shrink-0 items-start gap-2 ps-5 pe-3 pt-3 pb-3', className)} {...props}>
      <div className="flex min-w-0 flex-1 flex-col gap-1 pt-2">{children}</div>
      <DrawerPrimitive.Close aria-label={strings.close} className={buttonClasses({ variant: 'quiet', iconOnly: true })}>
        <X />
      </DrawerPrimitive.Close>
    </div>
  );
}

export interface SheetTitleProps extends Omit<DrawerPrimitive.Title.Props, 'className'> {
  className?: string;
}

export function SheetTitle({ className, ...props }: SheetTitleProps) {
  return <DrawerPrimitive.Title data-slot="sheet-title" className={cn('text-20 font-semibold', className)} {...props} />;
}

export interface SheetDescriptionProps extends Omit<DrawerPrimitive.Description.Props, 'className'> {
  className?: string;
}

export function SheetDescription({ className, ...props }: SheetDescriptionProps) {
  return (
    <DrawerPrimitive.Description
      data-slot="sheet-description"
      className={cn('text-15 text-ink-2', className)}
      {...props}
    />
  );
}

export interface SheetBodyProps extends Omit<DrawerPrimitive.Content.Props, 'className'> {
  className?: string;
}

/** The part that scrolls. Text in it can be selected with a mouse without starting a swipe. */
export function SheetBody({ className, ...props }: SheetBodyProps) {
  return (
    <DrawerPrimitive.Content
      data-slot="sheet-body"
      className={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5', className)}
      {...props}
    />
  );
}

/**
 * The actions, pinned under the body. The primary one goes last: at the end
 * of the row from the small breakpoint, and on top of the stack on a phone.
 */
export function SheetFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="sheet-footer"
      className={cn('flex flex-col-reverse gap-2 border-t border-line px-5 py-4 sm:flex-row sm:justify-end', className)}
      {...props}
    />
  );
}
