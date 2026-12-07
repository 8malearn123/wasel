import { describe, expect, it } from 'vitest';
import { READ_ONLY_COMMANDS, WIND_DOWN_COMMANDS as WIND_DOWN_LIST } from '@/backend/api.generated';
import {
  decideAddonGate,
  decideCommand,
  isAddonKey,
  readAccess,
  READ_ONLY_ALLOWED,
  WIND_DOWN_COMMANDS,
  type ActiveSession,
  type AddonListing,
  type FeatureState,
  type SessionFeature,
  type SessionPermission,
  type ShopMode,
} from './access';

/** Features of the plan and of two add-ons, as get_session lists them. */
function features(repairs: FeatureState, entitled: boolean, mode: ShopMode): SessionFeature[] {
  const live = mode === 'full';
  return [
    { key: 'pos', entitled: live, addon_key: null, state: 'base' },
    { key: 'returns', entitled: live, addon_key: null, state: 'base' },
    { key: 'repairs', entitled: live && entitled, addon_key: 'repairs', state: repairs },
    { key: 'accounting', entitled: false, addon_key: 'accounting', state: 'none' },
  ];
}

const ownerPermissions: SessionPermission[] = ['billing.manage', 'pos.sell', 'repairs.intake', 'repairs.deliver', 'returns.create'].map(
  (key) => ({ key, mode: 'allow', limit: null }),
);

const cashierPermissions: SessionPermission[] = [
  { key: 'pos.sell', mode: 'allow', limit: null },
  { key: 'pos.discount', mode: 'allow', limit: 500 },
  { key: 'returns.create', mode: 'approval', limit: null },
  { key: 'repairs.intake', mode: 'allow', limit: null },
  { key: 'repairs.deliver', mode: 'allow', limit: null },
];

interface SessionOptions {
  permissions?: SessionPermission[];
  repairs?: FeatureState;
  entitled?: boolean;
  mode?: ShopMode;
}

function session({ permissions = ownerPermissions, repairs = 'active', entitled = true, mode = 'full' }: SessionOptions = {}): ActiveSession {
  return {
    shop_id: 'shop-1',
    member_id: 'member-1',
    role_id: 'role-1',
    perm_version: 1,
    permissions,
    features: features(repairs, entitled, mode),
    shop_mode: mode,
    trial_ends_at: null,
    grace_ends_at: null,
    branches: [],
  };
}

const addons: AddonListing[] = [
  {
    key: 'repairs',
    type: 'toggle',
    features: ['repairs'],
    price_monthly: 4900,
    price_monthly_with_vat: 5635,
    effective_status: null,
    quantity: 0,
    trial_ends_at: null,
    current_period_end: null,
    cancel_at_period_end: false,
    trial_used: true,
    usage_hint: null,
  },
];

describe('readAccess', () => {
  it('tells the owner by billing.manage, which only the owner holds', () => {
    expect(readAccess(session()).isOwner).toBe(true);
    expect(readAccess(session({ permissions: cashierPermissions })).isOwner).toBe(false);
  });

  it('answers for permissions in either mode', () => {
    const access = readAccess(session({ permissions: cashierPermissions }));
    expect(access.can('pos.sell')).toBe(true);
    expect(access.can('returns.create')).toBe(true);
    expect(access.permission('returns.create')?.mode).toBe('approval');
    expect(access.can('cost.view')).toBe(false);
  });

  it('knows what the shop may use now, and what it has had', () => {
    const access = readAccess(session({ repairs: 'lapsed', entitled: false }));
    expect(access.entitled('pos')).toBe(true);
    expect(access.entitled('repairs')).toBe(false);
    expect(access.everHad('repairs')).toBe(true);
    expect(access.everHad('accounting')).toBe(false);
    expect(access.everHad('unknown_feature')).toBe(false);
  });

  it('allows nothing without a session', () => {
    const access = readAccess(null);
    expect(access.mode).toBe('full');
    expect(access.isOwner).toBe(false);
    expect(access.can('pos.sell')).toBe(false);
    expect(access.entitled('pos')).toBe(false);
  });
});

describe('decideAddonGate', () => {
  it('opens what the shop has', () => {
    expect(decideAddonGate(readAccess(session()), 'repairs')).toEqual({ kind: 'open' });
  });

  it('offers the owner the add-on, at its price from list_addons', () => {
    const access = readAccess(session({ repairs: 'none', entitled: false }), addons);
    expect(decideAddonGate(access, 'repairs')).toEqual({
      kind: 'offer',
      addonKey: 'repairs',
      price: 4900,
      priceWithVat: 5635,
      hadIt: false,
    });
  });

  it('offers it without a price until list_addons has loaded', () => {
    const access = readAccess(session({ repairs: 'none', entitled: false }));
    expect(decideAddonGate(access, 'repairs')).toMatchObject({ kind: 'offer', price: null, priceWithVat: null });
  });

  it('tells the team the shop does not have it, without prices', () => {
    const access = readAccess(session({ permissions: cashierPermissions, repairs: 'none', entitled: false }), addons);
    expect(decideAddonGate(access, 'repairs')).toEqual({ kind: 'unavailable', hadIt: false });
  });

  it('says when the add-on ended, so its data stays on screen under the offer', () => {
    const owner = readAccess(session({ repairs: 'lapsed', entitled: false }), addons);
    expect(decideAddonGate(owner, 'repairs')).toMatchObject({ kind: 'offer', hadIt: true });
    const cashier = readAccess(session({ permissions: cashierPermissions, repairs: 'canceled', entitled: false }));
    expect(decideAddonGate(cashier, 'repairs')).toEqual({ kind: 'unavailable', hadIt: true });
  });

  it('keeps what the shop had readable in read-only mode, where nothing is entitled', () => {
    const access = readAccess(session({ mode: 'read_only' }), addons);
    expect(decideAddonGate(access, 'pos')).toEqual({ kind: 'open' });
    expect(decideAddonGate(access, 'repairs')).toEqual({ kind: 'open' });
  });

  it('offers no add-on in read-only mode: the plan comes first', () => {
    const owner = readAccess(session({ mode: 'read_only' }), addons);
    expect(decideAddonGate(owner, 'accounting')).toEqual({ kind: 'read_only', owner: true });
    const cashier = readAccess(session({ permissions: cashierPermissions, mode: 'read_only' }));
    expect(decideAddonGate(cashier, 'accounting')).toEqual({ kind: 'read_only', owner: false });
  });

  it('offers nothing for a feature it does not know', () => {
    expect(decideAddonGate(readAccess(session(), addons), 'teleport')).toEqual({ kind: 'unavailable', hadIt: false });
  });
});

describe('decideCommand', () => {
  const sell = { permission: 'pos.sell', command: 'complete_sale', feature: 'pos' };

  it('allows what the member may do', () => {
    expect(decideCommand(readAccess(session()), sell)).toEqual({ kind: 'allowed', approval: false, limit: null });
  });

  it('passes on an approval and a limit', () => {
    const access = readAccess(session({ permissions: cashierPermissions }));
    expect(decideCommand(access, { permission: 'returns.create', command: 'create_return', feature: 'returns' })).toEqual({
      kind: 'allowed',
      approval: true,
      limit: null,
    });
    expect(decideCommand(access, { permission: 'pos.discount' })).toEqual({ kind: 'allowed', approval: false, limit: 500 });
  });

  it('hides what the member may not do, whatever the shop’s state', () => {
    const cashier = { permissions: cashierPermissions };
    expect(decideCommand(readAccess(session(cashier)), { permission: 'cost.view' })).toEqual({ kind: 'hidden' });
    expect(decideCommand(readAccess(session({ ...cashier, mode: 'read_only' })), { permission: 'stocktake.apply', command: 'apply_stocktake' })).toEqual({
      kind: 'hidden',
    });
  });

  it('holds every other command in read-only mode, and tells whether the owner can pay', () => {
    expect(decideCommand(readAccess(session({ mode: 'read_only' })), sell)).toEqual({ kind: 'blocked', reason: 'read_only', owner: true });
    expect(decideCommand(readAccess(session({ permissions: cashierPermissions, mode: 'read_only' })), sell)).toEqual({
      kind: 'blocked',
      reason: 'read_only',
      owner: false,
    });
  });

  it('runs what read-only mode allows: the shop keeps its word to its customers (D17)', () => {
    const access = readAccess(session({ mode: 'read_only' }));
    for (const needs of [
      { permission: 'repairs.deliver', command: 'deliver_repair', feature: 'repairs' },
      { permission: 'returns.create', command: 'create_return', feature: 'returns' },
      { permission: 'billing.manage', command: 'start_checkout' },
    ]) {
      expect(decideCommand(access, needs), needs.command).toMatchObject({ kind: 'allowed' });
    }
  });

  it('lists the commands the database lists, from the generated api list', () => {
    expect([...READ_ONLY_ALLOWED].sort()).toEqual([...READ_ONLY_COMMANDS].sort());
    expect([...WIND_DOWN_COMMANDS].sort()).toEqual([...WIND_DOWN_LIST].sort());
    expect(READ_ONLY_ALLOWED.has('create_attachment')).toBe(true);
    expect(READ_ONLY_ALLOWED.has('complete_sale')).toBe(false);
    expect(WIND_DOWN_COMMANDS.has('resolve_transfer_discrepancy')).toBe(true);
  });

  it('does not hold the caller’s own commands in read-only mode, as the database does not', () => {
    const access = readAccess(session({ mode: 'read_only' }));
    expect(decideCommand(access, { command: 'create_shop' })).toMatchObject({ kind: 'allowed' });
    expect(decideCommand(access, { command: 'demo_set_clock' })).toMatchObject({ kind: 'allowed' });
    expect(decideCommand(access, { permission: 'pos.sell', command: 'complete_sale' })).toMatchObject({
      kind: 'blocked',
      reason: 'read_only',
    });
  });

  it('holds an add-on’s commands once it ends, but for its wind-down ones', () => {
    const access = readAccess(session({ repairs: 'lapsed', entitled: false }), addons);
    expect(decideCommand(access, { permission: 'repairs.intake', command: 'create_repair_ticket', feature: 'repairs' })).toEqual({
      kind: 'blocked',
      reason: 'feature',
      addonKey: 'repairs',
      owner: true,
    });
    expect(decideCommand(access, { permission: 'repairs.deliver', command: 'deliver_repair', feature: 'repairs' })).toMatchObject({
      kind: 'allowed',
    });
  });

  it('holds a wind-down command for an add-on the shop never had', () => {
    const access = readAccess(session({ repairs: 'none', entitled: false }));
    expect(decideCommand(access, { permission: 'repairs.deliver', command: 'deliver_repair', feature: 'repairs' })).toMatchObject({
      kind: 'blocked',
      reason: 'feature',
    });
  });

  it('allows a query in read-only mode: only commands are held', () => {
    expect(decideCommand(readAccess(session({ mode: 'read_only' })), { permission: 'pos.sell' })).toMatchObject({ kind: 'allowed' });
  });
});

describe('isAddonKey', () => {
  it('knows the add-ons on sale, and not the plan', () => {
    expect(isAddonKey('repairs')).toBe(true);
    expect(isAddonKey('message_credits')).toBe(true);
    expect(isAddonKey('base')).toBe(false);
  });
});
