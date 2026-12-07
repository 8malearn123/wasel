import { useMemo, type ReactNode } from 'react';
import { readAccess, type ActiveSession, type AddonListing } from '@/domain/access';
import { AccessContext } from './access-context';

export interface AccessProviderProps {
  /** `api.get_session`'s `active`. Null or undefined when no shop is open: then nothing is allowed. */
  session: ActiveSession | null | undefined;
  /** `api.list_addons`'s `addons`, for the prices the owner sees. Offers show without a price until they load. */
  addons?: readonly AddonListing[];
  /** An add-on's page: `/addons/<key>` by default (ia.md), under the router's /v2. */
  addonHref?: (addonKey: string) => string;
  /** Where the owner pays: «الإعدادات ← الاشتراك», `/settings/subscription` by default. */
  subscriptionHref?: string;
  children: ReactNode;
}

const addonPage = (addonKey: string) => `/addons/${addonKey}`;

/**
 * The active shop's access, for every gate under it. The frame (plan 2.5)
 * gives it the session and re-reads it when `perm_version` moves; the server
 * still decides every command (contracts 1.9).
 */
export function AccessProvider({
  session,
  addons,
  addonHref = addonPage,
  subscriptionHref = '/settings/subscription',
  children,
}: AccessProviderProps) {
  const value = useMemo(
    () => ({ access: readAccess(session, addons), addonHref, subscriptionHref }),
    [session, addons, addonHref, subscriptionHref],
  );
  return <AccessContext value={value}>{children}</AccessContext>;
}
