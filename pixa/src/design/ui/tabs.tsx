import { Tabs as TabsPrimitive } from '@base-ui/react/tabs';
import { cn } from '@/lib/utils';

/*
 * Tabs, after shadcn/ui's (Base UI flavor), restyled to PIXA's tokens as the
 * board's chips (the sale's categories): 44px, the active one filled in ink.
 * On a money surface they turn navy. Arrow keys move between them, in the
 * reading direction.
 *
 *   <Tabs defaultValue="all">
 *     <TabsList>
 *       <TabsTrigger value="all">…</TabsTrigger>
 *       …
 *     </TabsList>
 *     <TabsContent value="all">…</TabsContent>
 *   </Tabs>
 */

export interface TabsProps extends Omit<TabsPrimitive.Root.Props, 'className'> {
  className?: string;
}

export function Tabs({ className, ...props }: TabsProps) {
  return <TabsPrimitive.Root data-slot="tabs" className={cn('flex flex-col gap-4', className)} {...props} />;
}

export interface TabsListProps extends Omit<TabsPrimitive.List.Props, 'className'> {
  className?: string;
}

/** One row that scrolls sideways when the chips do not fit; the padding keeps focus rings in view. */
export function TabsList({ className, ...props }: TabsListProps) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      className={cn('-m-1 flex gap-2 overflow-x-auto p-1', className)}
      {...props}
    />
  );
}

export interface TabsTriggerProps extends Omit<TabsPrimitive.Tab.Props, 'className'> {
  className?: string;
}

export function TabsTrigger({ className, ...props }: TabsTriggerProps) {
  return (
    <TabsPrimitive.Tab
      data-slot="tabs-trigger"
      className={cn(
        'inline-flex h-11 shrink-0 cursor-pointer items-center gap-2 rounded-12 border border-line bg-panel px-4 text-15 font-medium whitespace-nowrap text-ink-2 transition-colors select-none not-data-active:hover:text-ink data-active:border-transparent data-active:bg-ink data-active:text-panel data-disabled:cursor-not-allowed data-disabled:opacity-50',
        'money:border-transparent money:bg-navy-2 money:text-on-navy-2 money:not-data-active:hover:text-on-navy money:data-active:bg-on-navy money:data-active:text-navy',
        className,
      )}
      {...props}
    />
  );
}

export interface TabsContentProps extends Omit<TabsPrimitive.Panel.Props, 'className'> {
  className?: string;
}

export function TabsContent({ className, ...props }: TabsContentProps) {
  return <TabsPrimitive.Panel data-slot="tabs-content" className={className} {...props} />;
}
