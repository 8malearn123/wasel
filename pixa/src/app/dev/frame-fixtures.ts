import type {
  ActiveSession,
  AddonListing,
  FeatureState,
  SessionBranch,
  SessionFeature,
  SessionPermission,
} from '@/domain/access';
import type { GlobalSearchResult, SessionOutput } from '@/domain/session';
import type { Address, Paged, ShopOutput } from '@/domain/shop';
import { normalizeQuery } from '@/design';
import {
  accountantPermissions,
  allow,
  cashierPermissions,
  featureAddons,
  managerPermissions,
  permissionKeys,
  prices,
  pricesWithVat,
  technicianPermissions,
} from './access-fixtures';

/**
 * The frame's sessions as fixtures (plan 2.5): the demo shop «النخبة
 * للجوالات» as `api.get_session`, `api.list_addons` and `api.search_global`
 * would return it (contracts M0), for each demo persona (contracts,
 * «الديمو»), and the states the demo cannot reach yet: a custom role, no
 * shop, an add-on the shop never had (the demo's trial has them all).
 *
 * They answer the frame's endpoints through ./fixture-adapter.ts: in the
 * unit tests, and under `npm run dev` for a URL that names one, until the
 * page reloads (src/app/session-adapter.ts). A production build has none.
 *
 *   /v2/?as=cashier&branches=2&shop=read_only&addons=repairs,online_store&ended=accounting
 *
 * - `as`: owner (the default), manager, cashier, technician, accountant, custom.
 * - `branches`: 1 (the default) to 3. Two or more come with «فرع إضافي»; the
 *   third is over the shop's quota, so it is paused (`operable: false`).
 * - `shop`: full (the default), read_only, or none (signed in, in no shop).
 * - `addons`: the add-ons on now, comma-separated: repairs (the default),
 *   online_store, loyalty_marketing, accounting; `none` for none.
 * - `ended`: add-ons the shop had, now lapsed: their data stays readable.
 *
 * A URL with any of these describes the whole session: what it leaves out
 * takes its default. The demo reaches the rest of the frame's states
 * itself: the five personas, the second branch, and through its tools
 * read-only mode and a paused branch (tests/e2e/frame.spec.ts).
 */

export const FIXTURE_ROLES = ['owner', 'manager', 'cashier', 'technician', 'accountant', 'custom'] as const;
export type FixtureRole = (typeof FIXTURE_ROLES)[number];

export const FIXTURE_SHOPS = ['full', 'read_only', 'none'] as const;
export type FixtureShop = (typeof FIXTURE_SHOPS)[number];

/** The add-ons a shop turns on or off (contracts 2.2). «فرع إضافي» follows `branches`; credits are the plan's. */
export const TOGGLE_ADDONS = ['repairs', 'online_store', 'loyalty_marketing', 'accounting'] as const;
export type ToggleAddon = (typeof TOGGLE_ADDONS)[number];

export const MAX_FIXTURE_BRANCHES = 3;

export interface FrameFixture {
  as: FixtureRole;
  branches: number;
  shop: FixtureShop;
  addons: readonly ToggleAddon[];
  ended: readonly ToggleAddon[];
}

export const DEFAULT_FIXTURE: FrameFixture = {
  as: 'owner',
  branches: 1,
  shop: 'full',
  addons: ['repairs'],
  ended: [],
};

const PARAMS = ['as', 'branches', 'shop', 'addons', 'ended'] as const;

function isOneOf<T extends string>(values: readonly T[], value: string | null): value is T {
  return value !== null && (values as readonly string[]).includes(value);
}

function addonList(raw: string | null, fallback: readonly ToggleAddon[]): readonly ToggleAddon[] {
  if (raw === null) return fallback;
  const keys = raw.split(',').map((key) => key.trim());
  return TOGGLE_ADDONS.filter((key) => keys.includes(key));
}

/** The fixture a query string asks for, or null when it names none. Unknown values keep their default. */
export function parseFixture(search: string): FrameFixture | null {
  const params = new URLSearchParams(search);
  if (!PARAMS.some((name) => params.has(name))) return null;
  const as = params.get('as');
  const shop = params.get('shop');
  const branches = Number(params.get('branches'));
  const addons = addonList(params.get('addons'), DEFAULT_FIXTURE.addons);
  return {
    as: isOneOf(FIXTURE_ROLES, as) ? as : DEFAULT_FIXTURE.as,
    branches: Number.isInteger(branches) && branches >= 1 && branches <= MAX_FIXTURE_BRANCHES ? branches : DEFAULT_FIXTURE.branches,
    shop: isOneOf(FIXTURE_SHOPS, shop) ? shop : DEFAULT_FIXTURE.shop,
    addons,
    // An add-on that is on has not ended.
    ended: addonList(params.get('ended'), DEFAULT_FIXTURE.ended).filter((key) => !addons.includes(key)),
  };
}

/** A fixture as the query string that asks for it. */
export function fixtureQuery(fixture: FrameFixture): string {
  const params = new URLSearchParams({
    as: fixture.as,
    branches: String(fixture.branches),
    shop: fixture.shop,
    addons: fixture.addons.length === 0 ? 'none' : fixture.addons.join(','),
    ended: fixture.ended.join(','),
  });
  return params.toString();
}

// ---------------------------------------------------------------------------
// The session
// ---------------------------------------------------------------------------

const SHOP_ID = 'shop-demo';

const BRANCHES: readonly SessionBranch[] = [
  { id: 'branch-olaya', name: 'فرع العليا', code: 'B01', operable: true },
  { id: 'branch-naseem', name: 'فرع النسيم', code: 'B02', operable: true },
  // Over the quota of «فرع إضافي» (one bought): it reads, its commands wait (contracts 1.9).
  { id: 'branch-malaz', name: 'فرع الملز', code: 'B03', operable: false },
];

/** The custom role: an inventory keeper, built from the table of contracts 2.3. */
const customPermissions: readonly SessionPermission[] = [
  'catalog.view',
  'catalog.manage',
  'inventory.view',
  'inventory.receive',
  'inventory.adjust',
  'stocktake.count',
  'stocktake.apply',
  'suppliers.view',
  'purchasing.order',
  'transfers.create',
  'transfers.ship',
  'transfers.receive',
].map((key) => allow(key));

interface Persona {
  user: string;
  name: string;
  /** `memberships[].role`: a built-in role's key, or a custom role's name. */
  role: string;
  /** The branches they work in: the cashier and the technician in the first (contracts, «الديمو»). */
  branchIds: readonly string[] | 'all';
  permissions: readonly SessionPermission[];
}

const personas: Readonly<Record<FixtureRole, Persona>> = {
  owner: { user: 'user-owner', name: 'عبدالله', role: 'owner', branchIds: 'all', permissions: permissionKeys.map((key) => allow(key)) },
  manager: { user: 'user-manager', name: 'نورة', role: 'manager', branchIds: 'all', permissions: managerPermissions },
  cashier: { user: 'user-cashier', name: 'فهد', role: 'cashier', branchIds: ['branch-olaya'], permissions: cashierPermissions },
  technician: { user: 'user-technician', name: 'ماجد', role: 'technician', branchIds: ['branch-olaya'], permissions: technicianPermissions },
  accountant: { user: 'user-accountant', name: 'ريم', role: 'accountant', branchIds: 'all', permissions: accountantPermissions },
  custom: {
    user: 'user-custom',
    name: 'خالد',
    role: 'أمين المخزن',
    branchIds: ['branch-olaya', 'branch-naseem'],
    permissions: customPermissions,
  },
};

const LIVE: readonly FeatureState[] = ['trialing', 'active', 'past_due'];

function addonState(addonKey: string | null, fixture: FrameFixture): FeatureState {
  if (addonKey === null || addonKey === 'message_credits') return 'base';
  if (addonKey === 'extra_branch') return fixture.branches > 1 ? 'active' : 'none';
  if (fixture.addons.some((key) => key === addonKey)) return 'active';
  return fixture.ended.some((key) => key === addonKey) ? 'lapsed' : 'none';
}

function activeSession(fixture: FrameFixture, persona: Persona, role: FixtureRole): ActiveSession {
  const readOnly = fixture.shop === 'read_only';
  const features: SessionFeature[] = Object.entries(featureAddons).map(([key, addonKey]) => {
    const state = addonState(addonKey, fixture);
    return {
      key,
      // Nothing is entitled in read-only mode (contracts 1.9).
      entitled: !readOnly && (state === 'base' || LIVE.includes(state)),
      addon_key: addonKey,
      state,
    };
  });
  return {
    shop_id: SHOP_ID,
    member_id: `member-${role}`,
    role_id: `role-${role}`,
    perm_version: 1,
    permissions: persona.permissions,
    features,
    shop_mode: readOnly ? 'read_only' : 'full',
    trial_ends_at: null,
    grace_ends_at: readOnly ? '2026-11-30T21:00:00Z' : null,
    branches: BRANCHES.slice(0, fixture.branches),
  };
}

/** `api.get_session`, as the fixture's persona. */
export function fixtureSession(fixture: FrameFixture): SessionOutput {
  const persona = personas[fixture.as];
  const user = { id: persona.user, name: persona.name, phone: null };
  if (fixture.shop === 'none') return { user, memberships: [] };
  const shopBranches = BRANCHES.slice(0, fixture.branches).map((branch) => branch.id);
  return {
    user,
    memberships: [
      {
        shop_id: SHOP_ID,
        shop_name: 'النخبة للجوالات',
        role: persona.role,
        branch_ids: persona.branchIds === 'all' ? 'all' : persona.branchIds.filter((id) => shopBranches.includes(id)),
      },
    ],
    active: activeSession(fixture, persona, fixture.as),
  };
}

/** `api.list_addons`: prices for the owner only (`billing.manage`), null for the team. */
export function fixtureAddons(fixture: FrameFixture): AddonListing[] {
  const owner = fixture.as === 'owner';
  return Object.entries(prices).map(([key, price]) => {
    const state = addonState(key, fixture);
    const had = state !== 'none' && state !== 'base';
    return {
      key,
      type: key === 'extra_branch' ? 'quantity' : key === 'message_credits' ? 'consumption' : 'toggle',
      features: Object.entries(featureAddons)
        .filter(([, addonKey]) => addonKey === key)
        .map(([feature]) => feature),
      price_monthly: owner ? price : null,
      price_monthly_with_vat: owner ? (pricesWithVat[key] ?? null) : null,
      effective_status: had ? state : null,
      // One «فرع إضافي» bought: a third branch is over the quota, and paused.
      quantity: had ? 1 : 0,
      trial_ends_at: null,
      current_period_end: had ? '2026-12-31T21:00:00Z' : null,
      cancel_at_period_end: false,
      trial_used: had,
      usage_hint: null,
    };
  });
}

// ---------------------------------------------------------------------------
// The shop
// ---------------------------------------------------------------------------

const ADDRESS: Address = {
  building_no: '7284',
  street: 'شارع العليا العام',
  district: 'العليا',
  city: 'الرياض',
  postal_code: '12214',
  additional_no: '3125',
  short_address: 'RAAB7284',
};

/** `api.get_shop`: the demo shop's profile, complete, as the demo's seed has it (db/pglite/demo.sql). */
export function fixtureShop(fixture: FrameFixture): ShopOutput {
  return {
    profile: {
      id: SHOP_ID,
      trade_name: 'النخبة للجوالات',
      legal_name: 'مؤسسة النخبة للاتصالات',
      vat_registered: true,
      vat_number: '310123456700003',
      cr_number: '1010123456',
      address: ADDRESS,
      phone: '+966551234567',
      email: null,
      timezone: 'Asia/Riyadh',
      logo_url: null,
      complete: true,
      missing: [],
      version: 1,
    },
    settings: {},
    branches: BRANCHES.slice(0, fixture.branches).map((branch, index) => ({
      id: branch.id,
      name: branch.name,
      code: branch.code,
      ordinal: index + 1,
      active: true,
      operable: branch.operable,
      address: ADDRESS,
      issuing_unit_code: branch.code,
      egs_status: 'simulated',
    })),
    issuing_units: [],
  };
}

/**
 * The first page of the lists «اليوم» counts from (M1): a product, its
 * opening balance, and two variants at or under their reorder point. Not
 * the shop's records: enough for a set-up shop with something running low.
 */
export function fixtureList(name: 'list_products' | 'list_goods_receipts' | 'get_stock_levels'): Paged<unknown> {
  switch (name) {
    case 'list_products':
      return {
        items: [{ id: 'product-1', kind: 'accessory', name: 'AirPods Pro 3', brand: 'Apple', model: null, category_id: null, tracking: 'quantity', archived: false, variants: [] }],
        next_cursor: null,
      };
    case 'list_goods_receipts':
      return {
        items: [
          { id: 'receipt-1', receipt_no: 'GR-000001', kind: 'opening_balance', at: '2026-12-04T09:00:00Z', branch_id: 'branch-olaya', supplier_id: null, supplier_ref: null, lines: 12, total_cost: null },
        ],
        next_cursor: null,
      };
    case 'get_stock_levels':
      return {
        items: [
          { variant_id: 'variant-1', branch_id: 'branch-olaya', label: 'iPhone 15 128GB', on_hand: 2, reserved: 0, available: 2, in_transit: 0, faulty: 0, reorder_point: 2 },
          { variant_id: 'variant-2', branch_id: 'branch-olaya', label: 'Galaxy S24 256GB', on_hand: 0, reserved: 0, available: 0, in_transit: 0, faulty: 0, reorder_point: 1 },
        ],
        next_cursor: null,
      };
  }
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

/**
 * The demo shop's records, as `api.search_global` returns them, and what each
 * needs to be seen: `subtitle` for people, `status` the code the app names
 * (contracts M0).
 */
const records: readonly { result: GlobalSearchResult; permissions: readonly string[]; feature: string }[] = [
  {
    result: {
      type: 'unit',
      id: 'unit-1',
      title: 'iPhone 15 Pro',
      subtitle: '352093124182253 · فرع العليا',
      status: 'in_stock',
      branch_id: 'branch-olaya',
    },
    permissions: ['inventory.view'],
    feature: 'inventory',
  },
  {
    result: { type: 'product', id: 'product-1', title: 'AirPods Pro 3', subtitle: 'Apple', status: null, branch_id: null },
    permissions: ['catalog.view'],
    feature: 'inventory',
  },
  {
    // The demo's documents are signed by a stand-in (contracts 3.1).
    result: { type: 'document', id: 'document-1', title: 'B01-000123', subtitle: 'فرع العليا', status: 'simulated', branch_id: 'branch-olaya' },
    permissions: ['pos.sell', 'sales.view_all'],
    feature: 'pos',
  },
  {
    result: { type: 'customer', id: 'customer-1', title: 'فيصل العتيبي', subtitle: '0551234471', status: null, branch_id: null },
    permissions: ['customers.view'],
    feature: 'customers',
  },
  {
    result: { type: 'repair', id: 'repair-1', title: 'RT-B01-000045', subtitle: 'iPhone 13، شاشة', status: null, branch_id: 'branch-olaya' },
    permissions: ['repairs.view'],
    feature: 'repairs',
  },
];

/**
 * `api.search_global` on the fixtures: what the persona may see, matching
 * the query (contracts M0). The real one returns nothing in M0; these are
 * here so the frame's search has records to show.
 */
export function fixtureSearch(fixture: FrameFixture, query: string): GlobalSearchResult[] {
  const session = fixtureSession(fixture);
  const active = session.active;
  if (!active) return [];
  const held = new Set(active.permissions.map((grant) => grant.key));
  const features = new Map(active.features.map((feature) => [feature.key, feature]));
  const needle = normalizeQuery(query);
  return records
    .filter(({ permissions, feature }) => {
      const state = features.get(feature)?.state;
      return permissions.some((key) => held.has(key)) && state !== undefined && state !== 'none';
    })
    .map(({ result }) => result)
    .filter((result) => normalizeQuery(`${result.title} ${result.subtitle}`).replace(/\s/g, '').includes(needle.replace(/\s/g, '')));
}
