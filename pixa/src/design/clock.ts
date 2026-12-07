import { createContext, useContext, useState } from 'react';
import { businessDayOf } from '@/i18n';
import type { IsoDate } from './table/period';

/**
 * The moment it is now, in milliseconds since the epoch, by the clock PIXA
 * trusts: the database's in the demo (D25), the server's later, not the
 * device's. The frame provides it with <NowProvider> from the backend port's
 * useNow(). Without a provider, components fall back to the device's clock.
 */
export const NowContext = createContext<number | null>(null);

/**
 * Today in the shop, a business day (`YYYY-MM-DD` in the shop's time zone):
 * the `today` given, else the day of <NowProvider>'s clock, else the day of
 * the device's clock when the component mounted.
 */
export function useShopToday(today?: IsoDate): IsoDate {
  const now = useContext(NowContext);
  // The fallback, read once at mount (useState calls Date.now itself) and used only when nothing better is given.
  const [mountedAt] = useState(Date.now);
  return today ?? businessDayOf(now ?? mountedAt);
}
