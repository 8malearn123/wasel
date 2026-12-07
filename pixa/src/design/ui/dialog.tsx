import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { X } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';
import { buttonClasses } from '../button-classes';
import { useDesignStrings } from '../strings';

/*
 * Dialog, after shadcn/ui's (Base UI flavor), restyled to PIXA's tokens: a
 * floating sheet (radius 22, the one shadow) over a dimmed page, opening in
 * 250ms. Focus moves into it, stays in it, and returns to the trigger.
 *
 *   <Dialog>
 *     <DialogTrigger className={buttonClasses()}>…</DialogTrigger>
 *     <DialogContent>
 *       <DialogHeader>
 *         <DialogTitle>…</DialogTitle>
 *         <DialogDescription>…</DialogDescription>
 *       </DialogHeader>
 *       …
 *       <DialogFooter>
 *         <DialogClose className={buttonClasses()}>…</DialogClose>
 *         <Button variant="primary">…</Button>
 *       </DialogFooter>
 *     </DialogContent>
 *   </Dialog>
 */

/** The dimmed page behind a dialog (ConfirmDialog shares it). */
export const dialogBackdropClasses =
  'fixed inset-0 z-50 bg-scrim transition-opacity duration-sheet data-ending-style:opacity-0 data-starting-style:opacity-0';

/** Centers the dialog, and scrolls it when it is taller than the screen. */
export const dialogViewportClasses = 'fixed inset-0 z-50 grid place-items-center overflow-y-auto p-4';

/** The dialog itself: radius 22, the one shadow, growing in over 250ms. */
export const dialogPopupClasses =
  'relative flex w-full max-w-dialog flex-col gap-5 rounded-22 bg-panel p-6 text-ink shadow-float transition duration-sheet data-ending-style:scale-98 data-ending-style:opacity-0 data-starting-style:scale-98 data-starting-style:opacity-0';

export function Dialog(props: DialogPrimitive.Root.Props) {
  return <DialogPrimitive.Root {...props} />;
}

export interface DialogTriggerProps extends Omit<DialogPrimitive.Trigger.Props, 'className'> {
  className?: string;
}

export function DialogTrigger({ className, ...props }: DialogTriggerProps) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" className={className} {...props} />;
}

export interface DialogCloseProps extends Omit<DialogPrimitive.Close.Props, 'className'> {
  className?: string;
}

export function DialogClose({ className, ...props }: DialogCloseProps) {
  return <DialogPrimitive.Close data-slot="dialog-close" className={className} {...props} />;
}

export interface DialogContentProps extends Omit<DialogPrimitive.Popup.Props, 'className'> {
  className?: string;
  /** The ✕ in the top corner. Turn it off only when the dialog must be answered. */
  showClose?: boolean;
}

export function DialogContent({ className, showClose = true, children, ...props }: DialogContentProps) {
  const strings = useDesignStrings();
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Backdrop
        data-slot="dialog-backdrop"
        className={dialogBackdropClasses}
      />
      <DialogPrimitive.Viewport className={dialogViewportClasses}>
        <DialogPrimitive.Popup
          data-slot="dialog-content"
          className={cn(dialogPopupClasses, className)}
          {...props}
        >
          {children}
          {showClose ? (
            <DialogPrimitive.Close
              aria-label={strings.close}
              className={cn(buttonClasses({ variant: 'quiet', iconOnly: true }), 'absolute end-3 top-3')}
            >
              <X />
            </DialogPrimitive.Close>
          ) : null}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Viewport>
    </DialogPrimitive.Portal>
  );
}

/** Title and description. Leaves room for the ✕ at the end. */
export function DialogHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="dialog-header" className={cn('flex flex-col gap-2 pe-8', className)} {...props} />;
}

export interface DialogTitleProps extends Omit<DialogPrimitive.Title.Props, 'className'> {
  className?: string;
}

export function DialogTitle({ className, ...props }: DialogTitleProps) {
  return (
    <DialogPrimitive.Title data-slot="dialog-title" className={cn('text-20 font-semibold', className)} {...props} />
  );
}

export interface DialogDescriptionProps extends Omit<DialogPrimitive.Description.Props, 'className'> {
  className?: string;
}

export function DialogDescription({ className, ...props }: DialogDescriptionProps) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn('text-15 text-ink-2', className)}
      {...props}
    />
  );
}

/**
 * The actions. The primary one goes last: at the end of the row from the
 * small breakpoint, and on top of the stack on a phone.
 */
export function DialogFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn('flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', className)}
      {...props}
    />
  );
}
