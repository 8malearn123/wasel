import type {
  ActiveSession,
  AddonListing,
  FeatureState,
  SessionFeature,
  SessionPermission,
} from '@/domain/access';

/**
 * A demo shop for the gallery, as `api.get_session` and `api.list_addons`
 * would return it (contracts 2.1–2.3, M0): on the plan with «الصيانة», seen
 * by its owner or by a cashier, working, after «الصيانة» ended, or read-only.
 */

export type Persona = 'owner' | 'cashier';
export type ShopState = 'full' | 'repairs_ended' | 'read_only';

/** The features of contracts 2.1, and the add-on that sells each (null: the plan). */
export const featureAddons: Readonly<Record<string, string | null>> = {
  pos: null,
  inventory: null,
  trade_in: null,
  returns: null,
  customers: null,
  purchasing: null,
  einvoicing: null,
  reports: null,
  team: null,
  branches_extra: 'extra_branch',
  transfers: 'extra_branch',
  repairs: 'repairs',
  online_store: 'online_store',
  shipping: 'online_store',
  loyalty: 'loyalty_marketing',
  promotions: 'loyalty_marketing',
  campaigns: 'loyalty_marketing',
  accounting: 'accounting',
  messages: 'message_credits',
};

/** Every permission of contracts 2.3. The owner holds them all, and get_session lists them so. */
export const permissionKeys = [
  'shop.settings',
  'team.manage',
  'roles.manage',
  'billing.manage',
  'branches.manage',
  'audit.view',
  'data.export',
  'catalog.view',
  'catalog.manage',
  'inventory.view',
  'inventory.receive',
  'inventory.adjust',
  'stocktake.count',
  'stocktake.apply',
  'cost.view',
  'import.run',
  'pos.sell',
  'pos.discount',
  'pos.price_override',
  'shift.open',
  'shift.cash_move',
  'shift.close',
  'shift.review',
  'sales.view_all',
  'invoices.adjust',
  'returns.create',
  'customers.view',
  'customers.manage',
  'customers.privacy',
  'trade_in.create',
  'trade_in.accept',
  'trade_in.prices',
  'repairs.view',
  'repairs.intake',
  'repairs.diagnose',
  'repairs.work',
  'repairs.qc',
  'repairs.deliver',
  'repairs.manage',
  'suppliers.view',
  'suppliers.manage',
  'purchasing.order',
  'purchasing.bill',
  'purchasing.pay',
  'purchasing.return',
  'transfers.create',
  'transfers.ship',
  'transfers.receive',
  'reports.view',
  'reports.vat',
  'accounting.view',
  'accounting.manage',
  'expenses.manage',
  'store.manage',
  'orders.view',
  'orders.manage',
  'loyalty.manage',
  'promotions.manage',
  'campaigns.manage',
  'messages.send',
] as const;

export const allow = (key: string, limit: number | null = null): SessionPermission => ({ key, mode: 'allow', limit });
export const withApproval = (key: string): SessionPermission => ({ key, mode: 'approval', limit: null });

/** The built-in cashier of contracts 2.3: ✓ allowed, ◐ with approval, ✓≤ up to a limit. */
export const cashierPermissions: readonly SessionPermission[] = [
  allow('catalog.view'),
  allow('inventory.view'),
  withApproval('inventory.receive'),
  allow('stocktake.count'),
  allow('pos.sell'),
  allow('pos.discount', 500),
  withApproval('pos.price_override'),
  allow('shift.open'),
  allow('shift.cash_move', 50_000),
  allow('shift.close'),
  withApproval('returns.create'),
  allow('customers.view'),
  allow('customers.manage'),
  allow('trade_in.create'),
  allow('trade_in.accept', 100_000),
  allow('repairs.view'),
  allow('repairs.intake'),
  allow('repairs.deliver'),
  allow('transfers.ship'),
  allow('transfers.receive'),
  allow('orders.view'),
  allow('orders.manage'),
  allow('messages.send'),
];

/** The owner-only permissions of contracts 2.3: no other role, built-in or custom, holds them. */
export const ownerOnlyPermissions: ReadonlySet<string> = new Set([
  'team.manage',
  'roles.manage',
  'billing.manage',
  'branches.manage',
]);

/** The built-in manager of contracts 2.3: everything but the owner's own keys, data export and the accountant's ledger. */
export const managerPermissions: readonly SessionPermission[] = permissionKeys
  .filter(
    (key) =>
      !ownerOnlyPermissions.has(key) &&
      key !== 'data.export' &&
      key !== 'accounting.view' &&
      key !== 'accounting.manage',
  )
  .map((key) => allow(key));

/** The built-in technician of contracts 2.3. */
export const technicianPermissions: readonly SessionPermission[] = [
  'catalog.view',
  'inventory.view',
  'customers.view',
  'customers.manage',
  'trade_in.create',
  'repairs.view',
  'repairs.intake',
  'repairs.diagnose',
  'repairs.work',
  'repairs.qc',
  'messages.send',
].map((key) => allow(key));

/** The built-in accountant of contracts 2.3. */
export const accountantPermissions: readonly SessionPermission[] = [
  'audit.view',
  'data.export',
  'catalog.view',
  'inventory.view',
  'cost.view',
  'sales.view_all',
  'customers.view',
  'suppliers.view',
  'purchasing.bill',
  'purchasing.pay',
  'reports.view',
  'reports.vat',
  'accounting.view',
  'accounting.manage',
  'expenses.manage',
].map((key) => allow(key));

/** Prices of contracts 2.2, monthly, before VAT, in halalas. Credits are sold in packs. */
export const prices: Readonly<Record<string, number | null>> = {
  extra_branch: 9_900,
  repairs: 4_900,
  online_store: 7_900,
  loyalty_marketing: 3_900,
  accounting: 4_900,
  message_credits: null,
};

/** The same with VAT, as api.list_addons returns them (D13: the UI computes no money). */
export const pricesWithVat: Readonly<Record<string, number | null>> = {
  extra_branch: 11_385,
  repairs: 5_635,
  online_store: 9_085,
  loyalty_marketing: 4_485,
  accounting: 5_635,
  message_credits: null,
};

const LIVE: readonly FeatureState[] = ['trialing', 'active', 'past_due'];

/** «الصيانة» is the shop's one add-on; how it stands. */
function repairsState(shop: ShopState): FeatureState {
  return shop === 'repairs_ended' ? 'lapsed' : 'active';
}

function featureState(addonKey: string | null, shop: ShopState): FeatureState {
  if (addonKey === null || addonKey === 'message_credits') return 'base';
  return addonKey === 'repairs' ? repairsState(shop) : 'none';
}

export function demoSession(persona: Persona, shop: ShopState): ActiveSession {
  const readOnly = shop === 'read_only';
  const features: SessionFeature[] = Object.entries(featureAddons).map(([key, addonKey]) => {
    const state = featureState(addonKey, shop);
    return {
      key,
      // Nothing is entitled in read-only mode (contracts 1.9).
      entitled: !readOnly && (state === 'base' || LIVE.includes(state)),
      addon_key: addonKey,
      state,
    };
  });
  return {
    shop_id: 'demo-shop',
    member_id: persona === 'owner' ? 'member-owner' : 'member-cashier',
    role_id: persona === 'owner' ? 'role-owner' : 'role-cashier',
    perm_version: 1,
    permissions: persona === 'owner' ? permissionKeys.map((key) => allow(key)) : cashierPermissions,
    features,
    shop_mode: readOnly ? 'read_only' : 'full',
    trial_ends_at: null,
    grace_ends_at: readOnly ? '2026-11-30T21:00:00Z' : '2027-01-07T21:00:00Z',
    branches: [{ id: 'branch-olaya', name: 'فرع العليا', code: 'B01', operable: true }],
  };
}

/** `api.list_addons`: prices for the owner only, null for the team. */
export function demoAddons(persona: Persona, shop: ShopState): AddonListing[] {
  return Object.entries(prices).map(([key, price]) => ({
    key,
    type: key === 'extra_branch' ? 'quantity' : key === 'message_credits' ? 'consumption' : 'toggle',
    features: Object.entries(featureAddons)
      .filter(([, addonKey]) => addonKey === key)
      .map(([feature]) => feature),
    price_monthly: persona === 'owner' ? price : null,
    price_monthly_with_vat: persona === 'owner' ? (pricesWithVat[key] ?? null) : null,
    effective_status: key === 'repairs' ? repairsState(shop) : null,
    quantity: key === 'repairs' ? 1 : 0,
    trial_ends_at: null,
    current_period_end: key === 'repairs' ? '2026-12-31T21:00:00Z' : null,
    cancel_at_period_end: false,
    trial_used: true,
    usage_hint: null,
  }));
}
