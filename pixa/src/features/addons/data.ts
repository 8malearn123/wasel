import { useNow, useRpcMutation, useRpcQuery } from '@/backend';
import { useFrameSession } from '@/app/session';
import type { AddonListing } from '@/domain/access';
import { demoToggleFor, shopInTrial, type AddonChange, type DemoToggle, type MonthlyBill } from './model';

/*
 * What «الإضافات» reads and runs. The queries are the frame's own
 * (`list_addons`, which the frame reads too) and the owner's bill; the
 * changes go through useAddonChanges, the one place M8 replaces.
 */

/** `api.list_addons`: the add-ons with how each stands, and the owner's prices. */
export function useAddonList() {
  return useRpcQuery<{ addons: AddonListing[] }>('list_addons', {});
}

/** `api.get_monthly_bill`: the owner's (`billing.manage`). */
export function useMonthlyBill() {
  return useRpcQuery<MonthlyBill>('get_monthly_bill', {});
}

/** The shop's plan is in its trial now, by the database's clock, and when the trial ends. */
export function useShopTrial(): { inTrial: boolean; endsAt: string | null } {
  const trialEndsAt = useFrameSession().active?.trial_ends_at ?? null;
  const now = useNow();
  const inTrial = shopInTrial(trialEndsAt, now);
  return { inTrial, endsAt: inTrial ? trialEndsAt : null };
}

/**
 * How the owner's changes reach the database: the small interface M8
 * replaces. Today it is the demo's tool, `demo_toggle_addon`, which sets the
 * add-on as the real commands would leave it, without the money (./model.ts,
 * demoToggleFor). M8 runs `add_addon`, `cancel_addon`,
 * `change_addon_quantity` and `start_checkout` behind the same `run`, and
 * `demo` turns false, so the confirmation stops saying nothing is charged.
 *
 * The frame follows by itself: the tool is not in INVALIDATES, so every
 * query is read again, the session with it, and the add-on's screens open
 * or close.
 */
export interface AddonChanges {
  /** True while changes go through the demo's tool: nothing is charged, and no invoice is issued. */
  readonly demo: boolean;
  /** Makes the change; rejects with the database's refusal (a PixaError). */
  run: (addon: AddonListing, change: AddonChange) => Promise<void>;
}

export function useAddonChanges(): AddonChanges {
  const { inTrial } = useShopTrial();
  const toggle = useRpcMutation<unknown, DemoToggle>('demo_toggle_addon');
  return {
    demo: true,
    run: async (addon, change) => {
      await toggle.mutateAsync(demoToggleFor(addon, change, inTrial));
    },
  };
}
