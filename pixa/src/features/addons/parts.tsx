import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useErrorText } from '@/backend';
import { Button, buttonClasses, ErrorState, Money, MoneySurface, MonthlyPrice, Spinner, StatusBadge, type StatusTone } from '@/design';
import type { AddonListing } from '@/domain/access';
import { useI18n, useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { useMonthlyBill } from './data';
import type { AddonStanding, MonthlyBill } from './model';
import { BILL_PATH, useBillLineName, useNextCharge } from './words';

/*
 * The pieces «الإضافات» shares between its screens: an add-on's name, how
 * it stands, its price and usage, «فاتورتك الشهرية» as a summary, and the
 * loading and failed states.
 */

/** «Onwards»: the way into a page, pointing where reading goes (left in Arabic). */
export function OnwardIcon({ className }: { className?: string }) {
  const { direction } = useI18n();
  const Icon = direction === 'rtl' ? ChevronLeft : ChevronRight;
  return <Icon aria-hidden className={cn('size-5 shrink-0', className)} />;
}

const tones: Record<Exclude<AddonStanding['kind'], 'byUse'>, StatusTone> = {
  off: 'neutral',
  trial: 'ok',
  active: 'ok',
  ending: 'wait',
  pastDue: 'bad',
  lapsed: 'neutral',
  removed: 'neutral',
};

/** How the add-on stands, in a word on its badge. Message credits have none: they are paid by use. */
export function StandingBadge({ standing }: { standing: AddonStanding }) {
  const t = useT();
  if (standing.kind === 'byUse') return null;
  return <StatusBadge tone={tones[standing.kind]}>{t(`addonPages.state.${standing.kind}`)}</StatusBadge>;
}

/** The add-on's price as the database gives it to the owner: before VAT, with VAT beside it (D13). Nothing for the team. */
export function AddonPrice({ addon, size = 'md', className }: { addon: AddonListing; size?: 'md' | 'lg'; className?: string }) {
  const t = useT();
  if (addon.type === 'consumption') {
    return <p className={cn('font-semibold text-ink', size === 'lg' ? 'text-20' : 'text-15', className)}>{t('addonPages.byUse')}</p>;
  }
  if (addon.price_monthly === null) return null;
  return (
    <MonthlyPrice
      net={addon.price_monthly}
      withVat={addon.price_monthly_with_vat}
      per={addon.type === 'quantity' ? t('addonPages.perBranch') : undefined}
      size={size}
      className={className}
    />
  );
}

/**
 * «فاتورتك الشهرية» in short, on «الإضافات» and on each add-on's page: the
 * lines, what is before VAT and the VAT, the total, and when it is paid,
 * all from `get_monthly_bill`. The page's one navy surface.
 */
export function BillSummary({ className }: { className?: string }) {
  const t = useT();
  const titleId = useId();
  const bill = useMonthlyBill();
  const title = t('screens.addons.monthlyBill');
  return (
    <MoneySurface aria-labelledby={titleId} className={cn('flex flex-col gap-4', className)} data-slot="bill-summary">
      <div className="flex items-center justify-between gap-2">
        <h2 id={titleId} className="text-17 font-semibold">
          {title}
        </h2>
        <Link
          to={BILL_PATH}
          aria-label={t('addonPages.bill.detailsLabel', { screen: title })}
          className={cn(buttonClasses({ variant: 'quiet' }), '-me-3')}
        >
          {t('addonPages.bill.details')}
          <OnwardIcon />
        </Link>
      </div>
      {bill.data === undefined ? (
        bill.isError ? (
          <BillFailed error={bill.error} retry={() => void bill.refetch()} />
        ) : (
          <div className="flex justify-center py-6">
            <Spinner />
          </div>
        )
      ) : (
        <BillBody bill={bill.data} />
      )}
    </MoneySurface>
  );
}

/**
 * The summary's lines show beside the screen's main column (`@split:`, of
 * the screen's container). Above it, on narrower screens, the totals alone:
 * the lines are one tap away, and the add-ons stay in sight.
 */
function BillBody({ bill }: { bill: MonthlyBill }) {
  const next = useNextCharge(bill);
  return (
    <>
      <BillLines bill={bill} className="hidden @split:flex" />
      <BillTotals bill={bill} />
      <p className="text-13 text-on-navy-2">{next}</p>
    </>
  );
}

/** The plan, then each add-on on the bill, with its amount before VAT. */
export function BillLines({ bill, className }: { bill: MonthlyBill; className?: string }) {
  const lineName = useBillLineName();
  return (
    <ul className={cn('flex flex-col gap-2 text-15', className)}>
      {bill.lines.map((line) => (
        <li key={line.key} className="flex items-baseline justify-between gap-4">
          <span className="text-on-navy-2">{lineName(line)}</span>
          <Money halalas={line.amount} />
        </li>
      ))}
    </ul>
  );
}

/** What is before VAT, the VAT and the total, as the database totals them. */
export function BillTotals({ bill, large = false }: { bill: MonthlyBill; large?: boolean }) {
  const t = useT();
  return (
    <dl className="flex flex-col gap-2 border-t border-navy-3 pt-4 text-15">
      <div className="flex items-baseline justify-between gap-4 text-on-navy-2">
        <dt>{t('addonPages.bill.subtotal')}</dt>
        <dd>
          <Money halalas={bill.subtotal} />
        </dd>
      </div>
      <div className="flex items-baseline justify-between gap-4 text-on-navy-2">
        <dt>{t('addonPages.bill.vat')}</dt>
        <dd>
          <Money halalas={bill.vat} />
        </dd>
      </div>
      <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-4">
        <dt className="text-17">{t('addonPages.bill.total')}</dt>
        <dd className={cn('font-semibold', large ? 'text-40' : 'text-28')} data-slot="bill-total">
          <Money halalas={bill.total} />
        </dd>
        <dd className="w-full text-13 text-on-navy-2">
          {t(bill.cycle === 'annual' ? 'addonPages.bill.perYear' : 'addonPages.bill.perMonth')}
        </dd>
      </div>
    </dl>
  );
}

/** The bill could not load: why, and «أعد المحاولة». On navy, inside the summary. */
function BillFailed({ error, retry }: { error: unknown; retry: () => void }) {
  const t = useT();
  const text = useErrorText(error);
  return (
    <div role="alert" className="flex flex-col items-start gap-3">
      <p className="text-15 font-semibold">{t('addonPages.bill.failed')}</p>
      <p className="text-13 text-on-navy-2">{text?.hint ?? t('addonPages.bill.failedFix')}</p>
      <Button onClick={retry}>{t('actions.retry.label')}</Button>
    </div>
  );
}

/** While a screen's data loads: the one loader, where the content will be. */
export function LoadingPanel({ className }: { className?: string }) {
  return (
    <div className={cn('flex justify-center rounded-18 bg-panel py-12', className)}>
      <Spinner />
    </div>
  );
}

/** A screen's data could not load: what happened, how to fix it, and «أعد المحاولة». */
export function FailedPanel({ title, error, retry }: { title: string; error: unknown; retry: () => void }) {
  const t = useT();
  const text = useErrorText(error);
  return (
    <div className="rounded-18 bg-panel">
      <ErrorState
        title={title}
        fix={text?.hint ?? text?.message ?? ''}
        action={<Button onClick={retry}>{t('actions.retry.label')}</Button>}
      />
    </div>
  );
}

/** An icon in its tile, as the add-ons are drawn (docs/design/shots/addons-desktop.png). */
export function IconTile({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn('flex size-11 shrink-0 items-center justify-center rounded-12 bg-surface text-ink *:size-5', className)}>
      {children}
    </span>
  );
}
