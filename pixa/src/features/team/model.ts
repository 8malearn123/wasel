import { parseAmount } from '@/design';
import { ar } from '@/i18n/catalogs/ar';
import type { KeyWithoutParams } from '@/i18n';

/*
 * «الفريق والأدوار» without React: the roles and the permission catalog as
 * the database gives them (contracts M0), the areas the catalog is grouped
 * in, what a sensitive permission exposes, and the role editor's draft, read
 * into `create_role` and `update_role`'s input. The screen is
 * ./team-screen.tsx.
 */

/** A permission of `api.get_permission_catalog` (contracts 2.3). */
export interface CatalogPermission {
  key: string;
  module: string;
  name_ar: string;
  name_en: string;
  /** The feature it works with; its add-on's, when it has one. */
  feature: string | null;
  /** The owner's alone: no role may hold it (`role_permission_forbidden`). */
  owner_only: boolean;
  supports_limit: boolean;
  /** May take `approval` (contracts 1.6). */
  supports_approval: boolean;
  /** The limit's unit: basis points (`pos.discount`) or halalas. */
  limit_unit: 'bp' | 'money' | null;
}

/** A role's grant of a permission, as `api.list_roles` gives it. */
export interface RoleGrant {
  key: string;
  mode: string;
  limit: number | null;
}

export type BuiltInRoleKey = 'manager' | 'cashier' | 'technician' | 'accountant';

/** A role of `api.list_roles`: built in (`key`), or the shop's own (`key` null). */
export interface Role {
  id: string;
  key: BuiltInRoleKey | null;
  name: string;
  is_system: boolean;
  version: number;
  member_count: number;
  permissions: readonly RoleGrant[];
}

// ---------------------------------------------------------------------------
// Names and areas
// ---------------------------------------------------------------------------

/**
 * The catalog's message for a permission in plain words (`permissions.*`),
 * or null for a key the catalog does not have yet: the screen then shows
 * the database's own name for it.
 */
export function permissionMessage(key: string): KeyWithoutParams | null {
  const [module = '', action = '', ...rest] = key.split('.');
  if (rest.length > 0) return null;
  const modules = ar.permissions as Readonly<Record<string, Readonly<Record<string, string>>>>;
  if (!Object.hasOwn(modules, module) || !Object.hasOwn(modules[module] ?? {}, action)) return null;
  return `permissions.${module}.${action}` as KeyWithoutParams;
}

/**
 * The areas a role's permissions are grouped in, in the menu's order, named
 * as its sections are (ia.md); trade-ins on their own, beside selling.
 */
export const AREAS = ['sell', 'tradeIn', 'sales', 'repairs', 'inventory', 'customers', 'reports', 'store', 'settings', 'other'] as const;
export type AreaKey = (typeof AREAS)[number];

/** Each module of contracts 2.3, by the area it is done in. */
const AREA_OF_MODULE: Readonly<Record<string, AreaKey>> = {
  pos: 'sell',
  shift: 'sell',
  trade_in: 'tradeIn',
  sales: 'sales',
  invoices: 'sales',
  returns: 'sales',
  repairs: 'repairs',
  catalog: 'inventory',
  inventory: 'inventory',
  stocktake: 'inventory',
  cost: 'inventory',
  import: 'inventory',
  suppliers: 'inventory',
  purchasing: 'inventory',
  transfers: 'inventory',
  customers: 'customers',
  loyalty: 'customers',
  promotions: 'customers',
  campaigns: 'customers',
  messages: 'customers',
  reports: 'reports',
  accounting: 'reports',
  expenses: 'reports',
  store: 'store',
  orders: 'store',
  shop: 'settings',
  team: 'settings',
  roles: 'settings',
  billing: 'settings',
  branches: 'settings',
  audit: 'settings',
  data: 'settings',
};

/** An area's name: a section's own (`nav`), or the two the menu has no section for. */
export const AREA_NAMES: Readonly<Record<AreaKey, KeyWithoutParams>> = {
  sell: 'nav.sell',
  tradeIn: 'team.areas.tradeIn',
  sales: 'nav.sales',
  repairs: 'nav.repairs',
  inventory: 'nav.inventory',
  customers: 'nav.customers',
  reports: 'nav.reports',
  store: 'nav.store',
  settings: 'nav.settings',
  other: 'team.areas.other',
};

export interface PermissionArea {
  key: AreaKey;
  /** In the catalog's order. */
  permissions: readonly CatalogPermission[];
}

/** The catalog by area, in the menu's order, leaving out the areas with nothing in them. */
export function groupByArea(catalog: readonly CatalogPermission[]): PermissionArea[] {
  const byArea = new Map<AreaKey, CatalogPermission[]>();
  for (const permission of catalog) {
    const area = AREA_OF_MODULE[permission.module] ?? 'other';
    const list = byArea.get(area) ?? [];
    list.push(permission);
    byArea.set(area, list);
  }
  return AREAS.flatMap((key) => {
    const permissions = byArea.get(key);
    return permissions === undefined ? [] : [{ key, permissions }];
  });
}

// ---------------------------------------------------------------------------
// Sensitive permissions
// ---------------------------------------------------------------------------

/** What a sensitive permission exposes, by `team.editor.exposes.*`. */
export type Exposure =
  | 'cost'
  | 'discount'
  | 'price'
  | 'refund'
  | 'cash'
  | 'tradeIn'
  | 'invoices'
  | 'data'
  | 'customers'
  | 'billing'
  | 'team'
  | 'branches';

/**
 * The permissions that reach money or the shop's data, each with what it
 * lets its holder see or move: the cost and the profit, a price lowered or
 * changed, money out of the drawer, invoices already issued, the data, and
 * the owner's own (billing, the team, the branches).
 */
const EXPOSES: Readonly<Record<string, Exposure>> = {
  'cost.view': 'cost',
  'pos.discount': 'discount',
  'pos.price_override': 'price',
  'returns.create': 'refund',
  'shift.cash_move': 'cash',
  'trade_in.accept': 'tradeIn',
  'invoices.adjust': 'invoices',
  'data.export': 'data',
  'customers.privacy': 'customers',
  'billing.manage': 'billing',
  'team.manage': 'team',
  'roles.manage': 'team',
  'branches.manage': 'branches',
};

export function exposureOf(key: string): Exposure | null {
  return Object.hasOwn(EXPOSES, key) ? (EXPOSES[key] ?? null) : null;
}

/** The reports' profit also needs the cost (contracts 2.3): said beside `reports.view`. */
export const PROFIT_NEEDS_COST = 'reports.view';

// ---------------------------------------------------------------------------
// The editor's draft
// ---------------------------------------------------------------------------

/**
 * How a chosen permission runs (contracts 1.6):
 * - `allow`: without approval;
 * - `upTo`: without approval up to a limit, and with a manager's above it;
 * - `approval`: always with a manager's approval.
 */
export type GrantMode = 'allow' | 'upTo' | 'approval';

/** The modes a permission can take: approval only where a command asks for it, a limit only where it has a unit. */
export function modesOf(permission: CatalogPermission): readonly GrantMode[] {
  if (!permission.supports_approval) return ['allow'];
  return permission.supports_limit ? ['allow', 'upTo', 'approval'] : ['allow', 'approval'];
}

export interface DraftGrant {
  mode: GrantMode;
  /** The limit as typed: a percentage for `bp`, riyals for `money`. */
  limit: string;
}

/** The role as the editor holds it: its name, and each chosen permission by key. */
export interface RoleDraft {
  name: string;
  grants: Readonly<Record<string, DraftGrant>>;
}

/** A limit as the field shows it: 500 bp is «5», 1550 bp «15.5»; 50,000 halalas «500». Hundredths in both. */
export function limitText(limit: number): string {
  const whole = Math.trunc(limit / 100);
  const hundredths = limit % 100;
  if (hundredths === 0) return String(whole);
  return `${whole}.${String(hundredths).padStart(2, '0').replace(/0$/, '')}`;
}

/** The most a percentage limit can be: 100%. */
export const MAX_BP = 10_000;

export type LimitProblem = 'required' | 'invalid' | 'tooHigh';

/**
 * A typed limit in its unit: a percentage with up to two decimals in basis
 * points (15.5 → 1550), or riyals with up to two decimals in halalas
 * (500 → 50,000). Both are hundredths of what is typed.
 */
export function readLimit(text: string, unit: 'bp' | 'money'): { limit: number } | { problem: LimitProblem } {
  if (text.trim() === '') return { problem: 'required' };
  const value = parseAmount(text.trim(), 'halalas');
  if (value === null) return { problem: 'invalid' };
  if (unit === 'bp' && value > MAX_BP) return { problem: 'tooHigh' };
  return { limit: value };
}

/** A role's grants as the editor's draft, for editing it or for a new role copied from it. */
export function draftOf(name: string, grants: readonly RoleGrant[], catalog: readonly CatalogPermission[]): RoleDraft {
  const known = new Map(catalog.map((permission) => [permission.key, permission]));
  const draft: Record<string, DraftGrant> = {};
  for (const grant of grants) {
    const permission = known.get(grant.key);
    if (permission === undefined || permission.owner_only) continue;
    if (grant.mode === 'approval' && permission.supports_approval) draft[grant.key] = { mode: 'approval', limit: '' };
    else if (grant.limit !== null && permission.supports_limit) draft[grant.key] = { mode: 'upTo', limit: limitText(grant.limit) };
    else draft[grant.key] = { mode: 'allow', limit: '' };
  }
  return { name, grants: draft };
}

/** Chooses a permission (without approval at first), or leaves it out. */
export function choose(draft: RoleDraft, key: string, chosen: boolean): RoleDraft {
  const grants = { ...draft.grants };
  if (chosen) grants[key] ??= { mode: 'allow', limit: '' };
  else delete grants[key];
  return { ...draft, grants };
}

/** Changes how a chosen permission runs, or its limit. */
export function changeGrant(draft: RoleDraft, key: string, change: Partial<DraftGrant>): RoleDraft {
  const grant = draft.grants[key];
  if (grant === undefined) return draft;
  return { ...draft, grants: { ...draft.grants, [key]: { ...grant, ...change } } };
}

/** A permission of `create_role` and `update_role`'s input (contracts M0). A type, so it is JSON. */
export type PermissionInput = { key: string; mode: 'allow' | 'approval'; limit?: number };

export type DraftProblems = {
  name?: 'required';
  /** By permission key. */
  limits: Readonly<Record<string, LimitProblem>>;
};

export type ReadDraft = { ok: true; name: string; permissions: PermissionInput[] } | { ok: false; problems: DraftProblems };

/**
 * The draft as the commands take it, in the catalog's order, or what to fix
 * first: a name, and every limit chosen without a number that reads as one.
 * The owner's own permissions never go in (`role_permission_forbidden`).
 */
export function readDraft(draft: RoleDraft, catalog: readonly CatalogPermission[]): ReadDraft {
  const name = draft.name.trim();
  const limits: Record<string, LimitProblem> = {};
  const permissions: PermissionInput[] = [];
  for (const permission of catalog) {
    const grant = draft.grants[permission.key];
    if (grant === undefined || permission.owner_only) continue;
    const mode = modesOf(permission).includes(grant.mode) ? grant.mode : 'allow';
    if (mode === 'approval') {
      permissions.push({ key: permission.key, mode: 'approval' });
    } else if (mode === 'upTo' && permission.limit_unit !== null) {
      const read = readLimit(grant.limit, permission.limit_unit);
      if ('problem' in read) limits[permission.key] = read.problem;
      else permissions.push({ key: permission.key, mode: 'allow', limit: read.limit });
    } else {
      permissions.push({ key: permission.key, mode: 'allow' });
    }
  }
  if (name === '' || Object.keys(limits).length > 0) {
    return { ok: false, problems: { ...(name === '' ? { name: 'required' as const } : {}), limits } };
  }
  return { ok: true, name, permissions };
}

/** How many permissions the draft chooses that a role may hold. */
export function chosenCount(draft: RoleDraft, catalog: readonly CatalogPermission[]): number {
  return catalog.filter((permission) => !permission.owner_only && draft.grants[permission.key] !== undefined).length;
}
