/**
 * Who may do what in the active shop: the member's permissions, the shop's
 * features and add-ons, and its mode, as `api.get_session` and
 * `api.list_addons` return them (contracts 1.9, 2.1–2.3 and M0).
 *
 * The server decides every command, from its own state and never from the
 * sign-in token (contracts 1.9). These rules only keep the screens from
 * offering what it would refuse (ia.md): a button the member cannot use is
 * hidden, and one the shop cannot use now says why.
 */
import { API, READ_ONLY_COMMANDS, WIND_DOWN_COMMANDS as WIND_DOWN_LIST, type ApiEndpoint } from '@/backend/api.generated';

export type ShopMode = 'full' | 'read_only';

/**
 * - `base`: a feature of the plan, or of the message credits (consumption).
 * - `none`: an add-on the shop has never had.
 * - the others: the add-on's effective status (contracts 1.9).
 */
export type FeatureState = 'trialing' | 'active' | 'past_due' | 'lapsed' | 'canceled' | 'base' | 'none';

export type PermissionMode = 'allow' | 'approval';

export interface SessionPermission {
  /** `module.action`, from contracts 2.3: `pos.sell`. */
  key: string;
  /** `approval`: the command asks for a manager's approval (contracts 1.6). */
  mode: PermissionMode;
  /** Up to this limit without approval, in the permission's unit; null for none. */
  limit: number | null;
}

export interface SessionFeature {
  /** A feature key from contracts 2.1: `repairs`. */
  key: string;
  /** The shop may use it now. Always false in read-only mode. */
  entitled: boolean;
  /** The add-on that sells it; null for the plan's own features. */
  addon_key: string | null;
  state: FeatureState;
}

export interface SessionBranch {
  id: string;
  name: string;
  code: string;
  operable: boolean;
}

/** `api.get_session`'s `active`: the member, in the shop they are working in. */
export interface ActiveSession {
  shop_id: string;
  member_id: string;
  role_id: string;
  perm_version: number;
  permissions: readonly SessionPermission[];
  features: readonly SessionFeature[];
  shop_mode: ShopMode;
  trial_ends_at: string | null;
  grace_ends_at: string | null;
  branches: readonly SessionBranch[];
}

/** The add-ons on sale (contracts 2.2). The plan itself is not one of them. */
export const ADDON_KEYS = [
  'extra_branch',
  'repairs',
  'online_store',
  'loyalty_marketing',
  'accounting',
  'message_credits',
] as const;

export type AddonKey = (typeof ADDON_KEYS)[number];

export function isAddonKey(key: string): key is AddonKey {
  return (ADDON_KEYS as readonly string[]).includes(key);
}

/** One add-on of `api.list_addons`. */
export interface AddonListing {
  key: string;
  type: 'toggle' | 'quantity' | 'consumption';
  features: readonly string[];
  /** Monthly, before VAT, in halalas. Null for whoever lacks `billing.manage`, and for credits. */
  price_monthly: number | null;
  /** The same with VAT, as the database totals it (D13: shown beside it, never computed here). Null where price_monthly is. */
  price_monthly_with_vat: number | null;
  /** Null when the shop has never had it. */
  effective_status: string | null;
  quantity: number;
  trial_ends_at: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  trial_used: boolean;
  usage_hint: { metric: string; value: number } | null;
}

/**
 * The owner's own permission (contracts 2.3: owner only), so how the screens
 * tell the owner from the team without reading a role's name: only the owner
 * sees prices and pays.
 */
export const OWNER_PERMISSION = 'billing.manage';

/**
 * The commands that still run in read-only mode (contracts 1.9, D17): paying,
 * exporting, closing the shift, keeping the shop's word to its customers,
 * and the customer's signature at a repair's handover. From the database's
 * `private.read_only_allowed()`, through the generated api list: never a copy.
 */
export const READ_ONLY_ALLOWED: ReadonlySet<string> = new Set<string>(READ_ONLY_COMMANDS);

/**
 * The wind-down commands («تصفية» in contracts 4 and 6): they still run after
 * the add-on they belong to has ended, so a customer gets their device or
 * money back. From the database's `private.wind_down_commands()`.
 */
export const WIND_DOWN_COMMANDS: ReadonlySet<string> = new Set<string>(WIND_DOWN_LIST);

/**
 * A command of the caller's own, not the shop's (scope 'user' in the api
 * list: create_shop, the demo's tools). The database checks no shop's mode
 * for it, so read-only mode does not hold it here either.
 */
function callersOwn(command: string): boolean {
  return Object.hasOwn(API, command) && (API as Readonly<Record<string, ApiEndpoint>>)[command]?.scope === 'user';
}

/** What the screens ask about the active shop. */
export interface Access {
  readonly mode: ShopMode;
  /** Holds `billing.manage`, which only the owner can. */
  readonly isOwner: boolean;
  /** The member's grant of a permission, in either mode; undefined when not held. */
  permission(key: string): SessionPermission | undefined;
  /** Holds the permission, directly or with approval. */
  can(key: string): boolean;
  feature(key: string): SessionFeature | undefined;
  /** The shop may use the feature now. */
  entitled(feature: string): boolean;
  /** The shop has had the feature, so its data stays readable after it ends (contracts 1.9). */
  everHad(feature: string): boolean;
  /** The add-on from `api.list_addons`, with its price for the owner. */
  addon(key: string): AddonListing | undefined;
}

/** The Access of a session, or of none (signed out, no shop chosen): nothing allowed. */
export function readAccess(active?: ActiveSession | null, addons: readonly AddonListing[] = []): Access {
  const permissions = new Map((active?.permissions ?? []).map((grant) => [grant.key, grant]));
  const features = new Map((active?.features ?? []).map((feature) => [feature.key, feature]));
  const listings = new Map(addons.map((addon) => [addon.key, addon]));
  return {
    mode: active?.shop_mode ?? 'full',
    isOwner: permissions.has(OWNER_PERMISSION),
    permission: (key) => permissions.get(key),
    can: (key) => permissions.has(key),
    feature: (key) => features.get(key),
    entitled: (feature) => features.get(feature)?.entitled ?? false,
    everHad: (feature) => {
      const state = features.get(feature)?.state;
      return state !== undefined && state !== 'none';
    },
    addon: (key) => listings.get(key),
  };
}

/**
 * What a screen or a part of one that needs a feature shows (AddonGate):
 *
 * - `open`: the screen. Also in read-only mode when the shop had the feature,
 *   as its data stays readable; its commands are held by decideCommand.
 * - `offer`: to the owner, the add-on, at its price from `api.list_addons`,
 *   before VAT and with it (D13; null until they load).
 * - `unavailable`: to the team, that the shop does not have it, with no price.
 * - `read_only`: the shop is read-only and never had the feature.
 *
 * `hadIt`: the add-on ended, so the screen still shows its data under the
 * offer, and its wind-down commands still run (a repaired device goes back
 * to its owner).
 */
export type AddonGateDecision =
  | { kind: 'open' }
  | { kind: 'offer'; addonKey: string; price: number | null; priceWithVat: number | null; hadIt: boolean }
  | { kind: 'unavailable'; hadIt: boolean }
  | { kind: 'read_only'; owner: boolean };

export function decideAddonGate(access: Access, feature: string): AddonGateDecision {
  if (access.entitled(feature)) return { kind: 'open' };
  const hadIt = access.everHad(feature);
  if (access.mode === 'read_only') return hadIt ? { kind: 'open' } : { kind: 'read_only', owner: access.isOwner };
  const addonKey = access.feature(feature)?.addon_key ?? null;
  // A feature of the plan is never sold on its own (contracts 2.1): nothing to offer.
  if (addonKey === null || !access.isOwner) return { kind: 'unavailable', hadIt };
  const listing = access.addon(addonKey);
  return {
    kind: 'offer',
    addonKey,
    price: listing?.price_monthly ?? null,
    priceWithVat: listing?.price_monthly_with_vat ?? null,
    hadIt,
  };
}

export interface CommandNeeds {
  /** The permission it needs (contracts 2.3). Without it the action is hidden. */
  permission?: string;
  /** The command it runs, when it changes data: `complete_sale`. */
  command?: string;
  /** The feature the command needs (contracts 2.1). */
  feature?: string;
}

/**
 * Whether an action is offered (PermissionGate), in the server's order
 * (contracts 1.4): the shop's mode, then the feature; but a member without
 * the permission never sees it, whatever the shop's state.
 *
 * - `hidden`: the member lacks the permission.
 * - `blocked`: shown, disabled, with the reason; the owner gets the way out.
 * - `allowed`: `approval` when it will ask for a manager's approval, and the
 *   limit above which it will.
 */
export type CommandDecision =
  | { kind: 'hidden' }
  | { kind: 'blocked'; reason: 'read_only'; owner: boolean }
  | { kind: 'blocked'; reason: 'feature'; addonKey: string | null; owner: boolean }
  | { kind: 'allowed'; approval: boolean; limit: number | null };

export function decideCommand(access: Access, { permission, command, feature }: CommandNeeds): CommandDecision {
  const grant = permission === undefined ? undefined : access.permission(permission);
  if (permission !== undefined && grant === undefined) return { kind: 'hidden' };
  if (command !== undefined) {
    const readOnly = access.mode === 'read_only';
    if (readOnly && !READ_ONLY_ALLOWED.has(command) && !callersOwn(command)) {
      return { kind: 'blocked', reason: 'read_only', owner: access.isOwner };
    }
    if (feature !== undefined && !access.entitled(feature)) {
      // Nothing is entitled in read-only mode: the commands it allows need only that the shop had
      // the feature (D17). After an add-on ends, so do its wind-down commands.
      const windsDown = readOnly || WIND_DOWN_COMMANDS.has(command);
      if (!windsDown || !access.everHad(feature)) {
        const addonKey = access.feature(feature)?.addon_key ?? null;
        return { kind: 'blocked', reason: 'feature', addonKey, owner: access.isOwner };
      }
    }
  }
  return { kind: 'allowed', approval: grant?.mode === 'approval', limit: grant?.limit ?? null };
}
