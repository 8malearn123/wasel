import type { ApiName } from './api.generated';
import type { Change } from './port';

/**
 * Which queries a committed command makes stale (plan 3.4). After a command
 * commits, in this tab or another, the hooks refetch the queries it names.
 * A command not listed refetches every query: always right, only slower.
 * Add a row when a command changes less than everything.
 */
export const INVALIDATES: Readonly<Partial<Record<ApiName, readonly ApiName[]>>> = {
  update_shop_profile: ['get_shop', 'get_session'],
  update_settings: ['get_shop'],
  create_role: ['list_roles'],
  update_role: ['list_roles', 'get_session'],
  delete_role: ['list_roles'],
  create_attachment: ['get_shop'],
};

/** The queries a change makes stale, or 'all'. */
export function staleAfter(change: Change): readonly ApiName[] | 'all' {
  if (change.name === '*') return 'all';
  return INVALIDATES[change.name] ?? 'all';
}
