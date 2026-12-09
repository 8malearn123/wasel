import { Menu as MenuPrimitive } from '@base-ui/react/menu';
import { Check } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/*
 * DropdownMenu, after shadcn/ui's (Base UI flavor), restyled to PIXA's tokens:
 * a floating panel (radius 18, the one shadow) of 44px rows. Arrow keys move
 * through the items, typing jumps to one, Escape closes and returns focus.
 *
 *   <DropdownMenu>
 *     <DropdownMenuTrigger className={buttonClasses()}>…</DropdownMenuTrigger>
 *     <DropdownMenuContent>
 *       <DropdownMenuItem icon={<Printer />} onClick={…}>…</DropdownMenuItem>
 *       <DropdownMenuSeparator />
 *       …
 *     </DropdownMenuContent>
 *   </DropdownMenu>
 *
 * One choice of several is a DropdownMenuRadioGroup of DropdownMenuRadioItem;
 * any number of several, DropdownMenuCheckboxItem (a filter's values).
 */

export function DropdownMenu(props: MenuPrimitive.Root.Props) {
  return <MenuPrimitive.Root {...props} />;
}

export interface DropdownMenuTriggerProps extends Omit<MenuPrimitive.Trigger.Props, 'className'> {
  className?: string;
}

export function DropdownMenuTrigger({ className, ...props }: DropdownMenuTriggerProps) {
  return <MenuPrimitive.Trigger data-slot="dropdown-menu-trigger" className={className} {...props} />;
}

export interface DropdownMenuContentProps extends Omit<MenuPrimitive.Popup.Props, 'className'> {
  side?: MenuPrimitive.Positioner.Props['side'];
  /** Lines the menu up with the trigger's start edge (the right, in Arabic) by default. */
  align?: MenuPrimitive.Positioner.Props['align'];
  className?: string;
}

export function DropdownMenuContent({ side = 'bottom', align = 'start', className, ...props }: DropdownMenuContentProps) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Positioner side={side} align={align} sideOffset={8} className="z-50 outline-none">
        <MenuPrimitive.Popup
          data-slot="dropdown-menu-content"
          className={cn(
            // Its rows keep their 44px when there is less room than rows: the menu scrolls, they do not shrink.
            'flex max-h-available min-w-48 origin-anchor flex-col overflow-y-auto rounded-18 bg-panel p-1 text-ink shadow-float outline-none transition *:shrink-0 data-ending-style:scale-98 data-ending-style:opacity-0 data-starting-style:scale-98 data-starting-style:opacity-0',
            className,
          )}
          {...props}
        />
      </MenuPrimitive.Positioner>
    </MenuPrimitive.Portal>
  );
}

export interface DropdownMenuItemProps extends Omit<MenuPrimitive.Item.Props, 'className'> {
  /** A lucide icon before the label. */
  icon?: ReactNode;
  className?: string;
}

/**
 * One row. The pointer highlights it in the surface color; the keyboard also
 * draws the focus ring, which fits inside the menu's 4px padding.
 */
export function DropdownMenuItem({ icon, className, children, ...props }: DropdownMenuItemProps) {
  return (
    <MenuPrimitive.Item
      data-slot="dropdown-menu-item"
      className={cn(
        'flex h-11 cursor-pointer items-center gap-3 rounded-12 px-3 text-15 select-none data-disabled:cursor-not-allowed data-disabled:opacity-50 data-highlighted:bg-surface',
        className,
      )}
      {...props}
    >
      {icon ? <span className="flex shrink-0 text-ink-2">{icon}</span> : null}
      {children}
    </MenuPrimitive.Item>
  );
}

export function DropdownMenuGroup(props: MenuPrimitive.Group.Props) {
  return <MenuPrimitive.Group data-slot="dropdown-menu-group" {...props} />;
}

export interface DropdownMenuLabelProps extends Omit<MenuPrimitive.GroupLabel.Props, 'className'> {
  className?: string;
}

/** A small heading over a group of items. */
export function DropdownMenuLabel({ className, ...props }: DropdownMenuLabelProps) {
  return (
    <MenuPrimitive.GroupLabel
      data-slot="dropdown-menu-label"
      className={cn('px-3 pt-2 pb-1 text-12 text-ink-2', className)}
      {...props}
    />
  );
}

export interface DropdownMenuSeparatorProps extends Omit<MenuPrimitive.Separator.Props, 'className'> {
  className?: string;
}

export function DropdownMenuSeparator({ className, ...props }: DropdownMenuSeparatorProps) {
  return (
    <MenuPrimitive.Separator
      data-slot="dropdown-menu-separator"
      className={cn('-mx-1 my-1 h-px bg-line', className)}
      {...props}
    />
  );
}

export interface DropdownMenuRadioGroupProps extends Omit<MenuPrimitive.RadioGroup.Props, 'className'> {
  className?: string;
}

/** One choice among several (a sort order). Pair it with DropdownMenuRadioItem. */
export function DropdownMenuRadioGroup({ className, ...props }: DropdownMenuRadioGroupProps) {
  return <MenuPrimitive.RadioGroup data-slot="dropdown-menu-radio-group" className={className} {...props} />;
}

export interface DropdownMenuRadioItemProps extends Omit<MenuPrimitive.RadioItem.Props, 'className'> {
  className?: string;
}

export interface DropdownMenuCheckboxItemProps extends Omit<MenuPrimitive.CheckboxItem.Props, 'className'> {
  className?: string;
}

/**
 * A row turned on or off, one of several that may all be on (a filter's
 * values): Checkbox's 24px box at its start, filled in ink when ticked. The
 * menu stays open, so several are ticked in one go.
 */
export function DropdownMenuCheckboxItem({ className, children, ...props }: DropdownMenuCheckboxItemProps) {
  return (
    <MenuPrimitive.CheckboxItem
      data-slot="dropdown-menu-checkbox-item"
      className={cn(
        'group/item flex h-11 cursor-pointer items-center gap-3 rounded-12 px-3 text-15 select-none data-disabled:cursor-not-allowed data-disabled:opacity-50 data-highlighted:bg-surface',
        className,
      )}
      {...props}
    >
      <span
        aria-hidden
        className="flex size-6 shrink-0 items-center justify-center rounded-8 border border-line-strong bg-panel text-panel transition-colors group-data-checked/item:border-ink group-data-checked/item:bg-ink"
      >
        <MenuPrimitive.CheckboxItemIndicator className="flex">
          <Check size={16} strokeWidth={2.5} />
        </MenuPrimitive.CheckboxItemIndicator>
      </span>
      <span className="flex-1">{children}</span>
    </MenuPrimitive.CheckboxItem>
  );
}

/** A row that is one of the group's choices, ticked at the end when chosen. */
export function DropdownMenuRadioItem({ className, children, ...props }: DropdownMenuRadioItemProps) {
  return (
    <MenuPrimitive.RadioItem
      data-slot="dropdown-menu-radio-item"
      className={cn(
        'flex h-11 cursor-pointer items-center gap-3 rounded-12 px-3 text-15 select-none data-checked:font-semibold data-disabled:cursor-not-allowed data-disabled:opacity-50 data-highlighted:bg-surface',
        className,
      )}
      {...props}
    >
      <span className="flex-1">{children}</span>
      <MenuPrimitive.RadioItemIndicator className="flex shrink-0">
        <Check />
      </MenuPrimitive.RadioItemIndicator>
    </MenuPrimitive.RadioItem>
  );
}
