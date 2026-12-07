import { isProfileField, PROFILE_FIELDS, type ProfileField } from '@/domain/shop';

/** A day, in milliseconds. */
const DAY_MS = 86_400_000;

/**
 * The days left in the trial on the database's clock (`now`), counting the
 * one under way: 14 the moment the shop is created, 1 on its last day. Null
 * when there is no trial, or it has ended.
 */
export function trialDaysLeft(trialEndsAt: string | null | undefined, now: number): number | null {
  if (trialEndsAt == null) return null;
  const end = Date.parse(trialEndsAt);
  if (!Number.isFinite(end) || end <= now) return null;
  return Math.ceil((end - now) / DAY_MS);
}

export type SetupStepId = 'profile' | 'products' | 'receiving';

export interface SetupStep {
  id: SetupStepId;
  done: boolean;
  /** For the profile: what a tax invoice still needs of it, in the screens' order. */
  missing: readonly ProfileField[];
}

/**
 * What the database says of the shop so far, for the checklist. A part the
 * member may not read (or not yet in) is undefined, and its step is left
 * out until it is.
 */
export interface SetupFacts {
  /** `get_shop`'s `profile.missing`. */
  missing?: readonly string[];
  /** `list_products` has one. */
  hasProducts?: boolean;
  /** `list_goods_receipts` has one: a receiving, or the opening balance. */
  hasReceipts?: boolean;
}

/**
 * Setting the shop up (plan M0), only what the database can answer today:
 * the profile a tax invoice needs (contracts 1.10), the first products, the
 * first receiving.
 */
export function setupSteps(facts: SetupFacts): SetupStep[] {
  const steps: SetupStep[] = [];
  if (facts.missing !== undefined) {
    const missing = PROFILE_FIELDS.filter((field) => facts.missing?.includes(field));
    // A field the screens do not know yet still keeps the step open, as the database says.
    const unknown = facts.missing.some((field) => !isProfileField(field));
    steps.push({ id: 'profile', done: missing.length === 0 && !unknown, missing });
  }
  if (facts.hasProducts !== undefined) steps.push({ id: 'products', done: facts.hasProducts, missing: [] });
  if (facts.hasReceipts !== undefined) steps.push({ id: 'receiving', done: facts.hasReceipts, missing: [] });
  return steps;
}
