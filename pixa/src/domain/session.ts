import type { ActiveSession, SessionBranch } from './access';

/**
 * `api.get_session` and `api.search_global` (contracts M0), as the frame
 * reads them: who is signed in, the shops they belong to, and the active
 * shop with its permissions, features, mode and branches.
 */

/** The built-in roles (contracts 2.3). Anything else in `memberships[].role` is a custom role. */
export const SYSTEM_ROLES = ['owner', 'manager', 'cashier', 'technician', 'accountant'] as const;

export type SystemRole = (typeof SYSTEM_ROLES)[number];

export function isSystemRole(role: string): role is SystemRole {
  return (SYSTEM_ROLES as readonly string[]).includes(role);
}

export interface SessionUser {
  id: string;
  name: string;
  phone: string | null;
}

export interface SessionMembership {
  shop_id: string;
  shop_name: string;
  /** A built-in role's key (`cashier`), or a custom role's name. System role names are reserved (contracts 2.3). */
  role: string;
  /** The branches the member works in, or every branch of the shop. */
  branch_ids: readonly string[] | 'all';
}

/**
 * `api.get_session`'s output, field for field. In the demo each persona is
 * a user of its own, so this is the active persona's session (contracts M0).
 */
export interface SessionOutput {
  user: SessionUser;
  memberships: readonly SessionMembership[];
  /** The shop being worked in. Null (the database) or missing when no shop is chosen, or the user has none. */
  active?: ActiveSession | null;
}

/** What `api.search_global` finds (its `types` input). */
export const GLOBAL_SEARCH_TYPES = ['unit', 'document', 'customer', 'product', 'repair', 'order'] as const;

export type GlobalSearchType = (typeof GLOBAL_SEARCH_TYPES)[number];

export function isGlobalSearchType(type: string): type is GlobalSearchType {
  return (GLOBAL_SEARCH_TYPES as readonly string[]).includes(type);
}

/** One result of `api.search_global`, field for field. */
export interface GlobalSearchResult {
  type: string;
  id: string;
  title: string;
  /** For people, as it is: a device's IMEI and branch, say. Never a code. */
  subtitle: string;
  /**
   * The record's status code, for the app to name (./statuses.ts): a device's
   * `UnitStatus`, a document's `zatca_status`. Null, or missing, where its
   * type has none.
   */
  status?: string | null;
  branch_id: string | null;
}

/** `api.search_global` asks for two characters at least (contracts M0). */
export const GLOBAL_SEARCH_MIN_LENGTH = 2;

/** The membership in the active shop. */
export function activeMembership(session: SessionOutput): SessionMembership | undefined {
  const shopId = session.active?.shop_id;
  return shopId === undefined ? undefined : session.memberships.find((membership) => membership.shop_id === shopId);
}

/**
 * The member's role, for what only the layout reads: the start screen and
 * the tab bar (ia.md). Never for access: that is the permissions'
 * (`useAccess()`), and the server's. The owner is whoever holds
 * `billing.manage`, which no other role can (contracts 2.3), whatever the
 * role is called.
 */
export function roleOf(session: SessionOutput, isOwner: boolean): SystemRole | 'custom' {
  if (isOwner) return 'owner';
  const role = activeMembership(session)?.role;
  // A role named «owner» without the owner's permission is not the owner.
  return role !== undefined && isSystemRole(role) && role !== 'owner' ? role : 'custom';
}

/**
 * The branches the member may switch to: the active shop's branches that
 * their membership includes, in the shop's order.
 */
export function memberBranches(session: SessionOutput): readonly SessionBranch[] {
  const branches = session.active?.branches ?? [];
  const allowed = activeMembership(session)?.branch_ids;
  if (allowed === undefined || allowed === 'all') return branches;
  return branches.filter((branch) => allowed.includes(branch.id));
}

/**
 * The branch to work in: the one chosen before if the member may still use
 * it and it is operable, else the first operable one (the port takes only an
 * operable branch: src/backend/README.md, «Scope»). A branch over the
 * quota is paused (contracts 1.9): the switcher shows it, not to be chosen.
 * When none is operable, the first, so its data still reads.
 */
export function pickBranch(branches: readonly SessionBranch[], chosenId: string | null): SessionBranch | null {
  const chosen = chosenId === null ? undefined : branches.find((branch) => branch.id === chosenId && branch.operable);
  return chosen ?? branches.find((branch) => branch.operable) ?? branches[0] ?? null;
}
