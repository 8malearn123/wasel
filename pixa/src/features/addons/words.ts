import { isAddonKey, type AddonListing } from '@/domain/access';
import { useI18n, useT, type Translate } from '@/i18n';
import { useShopTrial } from './data';
import type { AddonStanding, BillLine, MonthlyBill } from './model';

/*
 * The words «الإضافات» says about an add-on and the bill, from the
 * database's values: names, how an add-on stands, what it counts, and when
 * the shop pays. Components are in ./parts.tsx.
 */

/** The bill's own screen, under /v2. */
export const BILL_PATH = '/addons/bill';

/** The plan or an add-on, by its database key (contracts 2.2); an unknown key as it is. */
export function addonName(t: Translate, key: string): string {
  if (key === 'base') return t('addons.base');
  return isAddonKey(key) ? t(`addons.${key}`) : key;
}

/** The line under the badge: the trial's days left, when it renews or ends, or that its data stays. */
export function useStandingDetail(standing: AddonStanding): string | null {
  const { t, format } = useI18n();
  switch (standing.kind) {
    case 'trial':
      return t('addonPages.detail.trialDays', { count: standing.days });
    case 'active':
      return standing.renews === null ? null : t('addonPages.detail.renews', { date: format.date(standing.renews) });
    case 'ending':
      return t('addonPages.detail.endsOn', { date: format.date(standing.until) });
    case 'pastDue':
      return t('addonPages.detail.pastDue', { screen: t('screens.settings.subscription') });
    case 'lapsed':
    case 'removed':
      return t('addonPages.detail.kept');
    default:
      return null;
  }
}

/** What the database counts for the add-on (`usage_hint`), in words; null for a measure this screen does not know yet. */
export function useUsageText(addon: AddonListing): string | null {
  const t = useT();
  const hint = addon.usage_hint;
  if (hint === null) return null;
  if (hint.metric === 'active_branches') return t('addonPages.usage.activeBranches', { count: hint.value });
  if (hint.metric === 'credit_balance') return t('addonPages.usage.creditBalance', { count: hint.value });
  return null;
}

/** A line of the bill: the plan or an add-on, «فرع إضافي × 2» when it is more than one. */
export function useBillLineName(): (line: BillLine) => string {
  const t = useT();
  return (line) => {
    const name = addonName(t, line.key);
    return line.quantity > 1 ? t('addonPages.bill.quantity', { name, count: line.quantity }) : name;
  };
}

/** When the shop pays next, in a sentence: at the trial's end, at the period's, or never. */
export function useNextCharge(bill: MonthlyBill): string {
  const { t, format } = useI18n();
  const trial = useShopTrial();
  if (bill.next_charge_at === null) return t('addonPages.bill.noCharge');
  const date = format.date(bill.next_charge_at);
  return trial.inTrial ? t('addonPages.bill.firstCharge', { date }) : t('addonPages.bill.nextCharge', { date });
}
