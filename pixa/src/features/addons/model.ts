import type { AddonListing } from '@/domain/access';
import { businessDayOf, type Instant } from '@/i18n';

/*
 * «الإضافات» without React: how an add-on stands, how many days its trial
 * has left, and what the demo's tool is asked for each of the owner's
 * changes. The screens around it are ./addons-screen.tsx, ./addon-screen.tsx
 * and ./bill-screen.tsx.
 */

/** A line of `api.get_monthly_bill`: the plan (`base`) or an add-on, how many, and its amount before VAT. */
export interface BillLine {
  key: string;
  quantity: number;
  /** In halalas, before VAT: the database's `net` for the line. */
  amount: number;
}

/** `api.get_monthly_bill`'s output, field for field (contracts M0). Money in halalas, from the database. */
export interface MonthlyBill {
  cycle: 'monthly' | 'annual';
  /** The plan, then every add-on that is on and not set to end, at its locked price while the lock lasts. */
  lines: readonly BillLine[];
  subtotal: number;
  vat: number;
  total: number;
  /** In the trial, when it ends; after it, when the period ends. Null when no payment is coming. */
  next_charge_at: string | null;
  message_credits: number;
  prices_locked_until: string | null;
}

/**
 * How an add-on stands for the owner (contracts 1.9 and 3.10), from its
 * `effective_status` in `api.list_addons`:
 *
 * - `off`: the shop never had it.
 * - `trial`: in the shop's free trial, until `until`, `days` calendar days away.
 * - `active`: paid, renewing at the end of the period (`renews`).
 * - `ending`: paid, set to end with the period (`cancel_at_period_end`).
 * - `pastDue`: a payment failed; it works through the grace period.
 * - `lapsed`: the grace period ended. Its data stays readable.
 * - `removed`: removed (canceled). Its data stays readable.
 * - `byUse`: message credits, paid by use, on with the plan.
 */
export type AddonStanding =
  | { kind: 'off' }
  | { kind: 'trial'; until: string; days: number }
  | { kind: 'active'; renews: string | null }
  | { kind: 'ending'; until: string }
  | { kind: 'pastDue' }
  | { kind: 'lapsed' }
  | { kind: 'removed' }
  | { kind: 'byUse' };

const DAY_MS = 86_400_000;

/**
 * The calendar days from `now` to `until`, both in the shop's time zone, as
 * `format.relative` counts them: 0 on the day it ends, never below. `now` is
 * the database's (`useNow()`), never the device's.
 */
export function daysUntil(until: Instant, now: Instant): number {
  const days = Math.round((Date.parse(businessDayOf(until)) - Date.parse(businessDayOf(now))) / DAY_MS);
  return Math.max(0, days);
}

export function addonStanding(addon: AddonListing, now: Instant): AddonStanding {
  if (addon.type === 'consumption') return { kind: 'byUse' };
  switch (addon.effective_status) {
    case 'trialing':
      return addon.trial_ends_at === null
        ? { kind: 'active', renews: null }
        : { kind: 'trial', until: addon.trial_ends_at, days: daysUntil(addon.trial_ends_at, now) };
    case 'active':
      if (addon.cancel_at_period_end && addon.current_period_end !== null) return { kind: 'ending', until: addon.current_period_end };
      return { kind: 'active', renews: addon.current_period_end };
    case 'past_due':
      return { kind: 'pastDue' };
    case 'lapsed':
      return { kind: 'lapsed' };
    case 'canceled':
      return { kind: 'removed' };
    default:
      return { kind: 'off' };
  }
}

/** The add-on works in the shop now: its screens are open (unless the whole shop is read-only). */
export function isOn(standing: AddonStanding): boolean {
  return standing.kind === 'trial' || standing.kind === 'active' || standing.kind === 'ending' || standing.kind === 'pastDue';
}

/** The shop's plan is in its free trial, by the database's clock: `get_session`'s `trial_ends_at` is still ahead. */
export function shopInTrial(trialEndsAt: string | null | undefined, now: Instant): boolean {
  return trialEndsAt != null && Date.parse(trialEndsAt) > new Date(now).getTime();
}

/** What the owner does to an add-on from its page. */
export type AddonChange = { kind: 'add' } | { kind: 'remove' } | { kind: 'quantity'; quantity: number };

/**
 * The command each change will run once billing is real (contracts M8), for
 * <PermissionGate command>: read-only mode holds `add_addon` and
 * `change_addon_quantity`, and lets `cancel_addon` run (D17).
 */
export const CHANGE_COMMANDS = {
  add: 'add_addon',
  remove: 'cancel_addon',
  quantity: 'change_addon_quantity',
} as const satisfies Record<AddonChange['kind'], string>;

/** `api.demo_toggle_addon`'s input (contracts, «الديمو»). A type, so it is a command's params (RpcParams). */
export type DemoToggle = {
  addon_key: string;
  state: 'trialing' | 'active' | 'canceled';
  quantity?: number;
};

/**
 * What the demo's tool is asked for a change, so the add-on ends as M8's
 * commands would leave it (contracts 3.10), without the money:
 *
 * - add: into the shop's trial while it runs (its own `trial_ends_at`,
 *   db/pglite/demo.sql), else on at once; «فرع إضافي» is never in the
 *   trial, and starts at one branch;
 * - remove: at once (M8 removes a paid add-on at the end of its period);
 *   «فرع إضافي» at zero branches, so the database refuses while the shop
 *   uses more branches than its plan (`addon_quantity_below_usage`);
 * - quantity: «فرع إضافي» only; at zero it is removed.
 */
export function demoToggleFor(addon: AddonListing, change: AddonChange, inTrial: boolean): DemoToggle {
  const quantityAddon = addon.type === 'quantity';
  switch (change.kind) {
    case 'add':
      if (quantityAddon) return { addon_key: addon.key, state: 'active', quantity: Math.max(1, addon.quantity) };
      return { addon_key: addon.key, state: inTrial ? 'trialing' : 'active' };
    case 'remove':
      return quantityAddon ? { addon_key: addon.key, state: 'canceled', quantity: 0 } : { addon_key: addon.key, state: 'canceled' };
    case 'quantity':
      if (!quantityAddon) throw new Error(`PIXA: «${addon.key}» is not sold by quantity.`);
      return change.quantity > 0
        ? { addon_key: addon.key, state: 'active', quantity: change.quantity }
        : { addon_key: addon.key, state: 'canceled', quantity: 0 };
  }
}
