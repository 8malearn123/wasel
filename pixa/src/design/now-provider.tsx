import type { ReactNode } from 'react';
import { NowContext } from './clock';

export interface NowProviderProps {
  /** Now, by the trusted clock. Give a new value as time passes, and «اليوم» follows it past midnight. */
  now: number | Date;
  children: ReactNode;
}

/** The clock below it (clock.ts): DataTable's «اليوم» and anything else that needs today. */
export function NowProvider({ now, children }: NowProviderProps) {
  return <NowContext.Provider value={typeof now === 'number' ? now : now.getTime()}>{children}</NowContext.Provider>;
}
