import { useId, type ReactNode } from 'react';
import { MoneySurface } from '@/design';
import { useI18n } from '@/i18n';
import { useMonthlyBill, useShopTrial } from './data';
import type { MonthlyBill } from './model';
import { BillLines, BillTotals, FailedPanel, LoadingPanel } from './parts';

/**
 * «فاتورتك الشهرية» `/addons/bill`, as `api.get_monthly_bill` gives it:
 * the plan and each add-on with its quantity, what is before VAT, the VAT
 * and the total, on the page's navy surface; then the cycle, the next
 * payment, how long the prices are locked, and the message credits. The
 * database totals every amount (D13): the screen adds nothing up.
 */
export function BillScreen() {
  const { t } = useI18n();
  const bill = useMonthlyBill();
  if (bill.data === undefined) {
    return bill.isError ? (
      <FailedPanel title={t('addonPages.bill.failed')} error={bill.error} retry={() => void bill.refetch()} />
    ) : (
      <LoadingPanel />
    );
  }
  return <Bill bill={bill.data} />;
}

function Bill({ bill }: { bill: MonthlyBill }) {
  const { t, format } = useI18n();
  const linesId = useId();
  const aboutId = useId();
  const trial = useShopTrial();
  let nextCharge: string;
  if (bill.next_charge_at === null) nextCharge = t('addonPages.bill.none');
  else if (trial.inTrial) nextCharge = t('addonPages.bill.atTrialEnd', { date: format.date(bill.next_charge_at) });
  else nextCharge = format.date(bill.next_charge_at);
  return (
    <div className="@container">
      <div className="flex flex-col gap-6 @split:flex-row @split:items-start">
        <MoneySurface aria-labelledby={linesId} className="flex min-w-0 flex-1 flex-col gap-4" data-slot="monthly-bill">
          <h2 id={linesId} className="text-17 font-semibold">
            {t('addonPages.bill.lines')}
          </h2>
          <BillLines bill={bill} />
          <BillTotals bill={bill} large />
        </MoneySurface>
        <section aria-labelledby={aboutId} className="flex flex-col gap-4 rounded-18 bg-panel p-5 @split:w-80 @split:shrink-0">
          <h2 id={aboutId} className="text-17 font-semibold text-ink">
            {t('addonPages.bill.about')}
          </h2>
          <dl className="flex flex-col divide-y divide-line">
            <Fact label={t('addonPages.bill.cycle')}>
              {t(bill.cycle === 'annual' ? 'addonPages.bill.annual' : 'addonPages.bill.monthly')}
            </Fact>
            <Fact label={t('addonPages.bill.nextChargeLabel')}>{nextCharge}</Fact>
            <Fact label={t('addonPages.bill.lockedLabel')}>
              {bill.prices_locked_until === null
                ? t('addonPages.bill.lockedFromFirst')
                : t('addonPages.bill.lockedUntil', { date: format.date(bill.prices_locked_until) })}
            </Fact>
            <Fact label={t('addonPages.bill.credits')}>{format.quantity(bill.message_credits)}</Fact>
          </dl>
          <p className="text-13 text-ink-2">{t('addonPages.bill.taxInvoice')}</p>
        </section>
      </div>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
      <dt className="text-13 text-ink-2">{label}</dt>
      <dd className="text-15 text-ink">{children}</dd>
    </div>
  );
}
