import { ArrowLeftRight, Award, Check, CheckCheck, Megaphone, ShoppingBag, Smartphone, TicketPercent } from 'lucide-react';
import type { ReactNode } from 'react';
import { useNow } from '@/backend';
import { Money, StatusBadge, type StatusTone } from '@/design';
import type { AddonKey } from '@/domain/access';
import { useI18n, useT, type KeyWithoutParams } from '@/i18n';
import { cn } from '@/lib/utils';

/*
 * What each add-on looks like at work, drawn with the design system's own
 * pieces (StatusBadge, Money, the panels and the money surface): sample
 * words from the catalog, never the shop's data, and no image. Decoration
 * under a caption that names the screen it is taken from, so it is hidden
 * from screen readers (the four points above it say the same in words).
 *
 * Each lays out by its own width: one column in a narrow figure, the board
 * or the two branches side by side from the `dialog` step (448px). A number
 * that names a record (a ticket, an order) is text, as the screens write it:
 * «طلب جديد 1042», never grouped like an amount.
 */

/** The screen each illustration is drawn from, for its caption. */
const SAMPLE_SCREENS: Readonly<Record<AddonKey, KeyWithoutParams | null>> = {
  repairs: 'screens.repairs.board',
  extra_branch: 'screens.inventory.transfers',
  online_store: 'screens.store.storefront',
  loyalty_marketing: 'screens.customers.loyalty',
  accounting: 'screens.reports.finance',
  // A chat with the customer, not a screen of PIXA's.
  message_credits: null,
};

/** The add-on at work, and under it the screen it is taken from. */
export function AddonFigure({ addonKey }: { addonKey: AddonKey }) {
  const t = useT();
  const sample = SAMPLE_SCREENS[addonKey];
  return (
    <figure className="flex flex-col gap-3 rounded-18 bg-panel p-5">
      <div className="rounded-12 bg-surface p-4">
        <AddonIllustration addonKey={addonKey} />
      </div>
      <figcaption className="text-13 text-ink-2">
        {sample === null ? t('addonPages.page.sampleOfMessages') : t('addonPages.page.sampleOf', { screen: t(sample) })}
      </figcaption>
    </figure>
  );
}

function AddonIllustration({ addonKey }: { addonKey: AddonKey }) {
  return (
    <div aria-hidden className="pointer-events-none @container select-none" data-slot="addon-illustration">
      {addonKey === 'repairs' ? <RepairsBoard /> : null}
      {addonKey === 'extra_branch' ? <Branches /> : null}
      {addonKey === 'online_store' ? <Storefront /> : null}
      {addonKey === 'loyalty_marketing' ? <Loyalty /> : null}
      {addonKey === 'accounting' ? <JournalEntry /> : null}
      {addonKey === 'message_credits' ? <Messages /> : null}
    </div>
  );
}

/** A small panel on the figure's surface. */
function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('flex flex-col gap-2 rounded-12 border border-line bg-panel p-3', className)}>{children}</div>;
}

/** «لوحة الفني»: a ticket in each of the board's three columns. */
function RepairsBoard() {
  const t = useT();
  const s = 'addonPages.samples' as const;
  const columns: { title: string; ticket: string; device: string; issue: string; status: string; tone: StatusTone }[] = [
    {
      title: t(`${s}.repairs.received`),
      ticket: '124',
      device: t(`${s}.devices.iphone13`),
      issue: t(`${s}.repairs.screen`),
      status: t(`${s}.repairs.awaitingApproval`),
      tone: 'wait',
    },
    {
      title: t(`${s}.repairs.working`),
      ticket: '121',
      device: t(`${s}.devices.galaxy`),
      issue: t(`${s}.repairs.battery`),
      status: t(`${s}.repairs.inRepair`),
      tone: 'neutral',
    },
    {
      title: t(`${s}.repairs.ready`),
      ticket: '118',
      device: t(`${s}.devices.iphone11`),
      issue: t(`${s}.repairs.port`),
      status: t(`${s}.repairs.readyForPickup`),
      tone: 'ok',
    },
  ];
  return (
    <div className="grid gap-3 @dialog:grid-cols-3">
      {columns.map((column) => (
        <div key={column.ticket} className="flex flex-col gap-2">
          <p className="text-13 font-semibold text-ink-2">{column.title}</p>
          <Card>
            <p className="text-12 text-ink-2">{t(`${s}.repairs.ticket`, { number: column.ticket })}</p>
            <p className="flex items-center gap-1 text-15 font-semibold text-ink">
              <Smartphone aria-hidden className="size-4 shrink-0 text-ink-2" />
              <span dir="ltr">{column.device}</span>
            </p>
            <p className="text-13 text-ink-2">{column.issue}</p>
            <StatusBadge tone={column.tone} className="self-start">
              {column.status}
            </StatusBadge>
          </Card>
        </div>
      ))}
    </div>
  );
}

/** Two branches' sales today, and a transfer on its way between them. */
function Branches() {
  const t = useT();
  const s = 'addonPages.samples.branches' as const;
  const branches = [
    { name: t(`${s}.olaya`), sales: 1_842_000 },
    { name: t(`${s}.malaz`), sales: 963_500 },
  ];
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 @dialog:grid-cols-2">
        {branches.map((branch) => (
          <Card key={branch.name}>
            <p className="text-15 font-semibold text-ink">{branch.name}</p>
            <p className="text-13 text-ink-2">{t(`${s}.salesToday`)}</p>
            <Money halalas={branch.sales} className="text-20 font-semibold text-ink" />
          </Card>
        ))}
      </div>
      <Card className="flex-row items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-12 bg-surface text-ink">
          <ArrowLeftRight className="size-5" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <p className="text-15 font-semibold text-ink">{t(`${s}.transfer`, { number: '12' })}</p>
          <p className="text-13 text-ink-2">{t(`${s}.devices`)}</p>
        </div>
        <StatusBadge tone="wait">{t(`${s}.onTheWay`)}</StatusBadge>
      </Card>
    </div>
  );
}

/** A product on the shop's storefront, and the order it brings. */
function Storefront() {
  const t = useT();
  const s = 'addonPages.samples' as const;
  return (
    <div className="grid gap-3 @dialog:grid-cols-2">
      <Card>
        <span className="flex h-24 items-center justify-center rounded-8 bg-surface text-ink-2">
          <Smartphone className="size-10" strokeWidth={1.5} />
        </span>
        <p dir="ltr" className="self-start text-15 font-semibold text-ink">
          {t(`${s}.devices.iphone15`)}
        </p>
        <Money halalas={349_900} className="text-17 font-semibold text-ink" />
        <span className="flex h-10 items-center justify-center rounded-12 bg-ink text-13 font-semibold text-panel">
          {t(`${s}.store.addToCart`)}
        </span>
      </Card>
      <Card className="self-start">
        <p className="flex items-center gap-2 text-15 font-semibold text-ink">
          <ShoppingBag className="size-5 shrink-0 text-ink-2" />
          {t(`${s}.store.newOrder`, { number: '1042' })}
        </p>
        <p dir="ltr" className="self-start text-13 text-ink-2">
          {t(`${s}.devices.iphone15`)}
        </p>
        <div className="flex flex-wrap gap-2">
          <StatusBadge tone="ok">{t(`${s}.store.paid`)}</StatusBadge>
          <StatusBadge tone="wait">{t(`${s}.store.preparing`)}</StatusBadge>
        </div>
      </Card>
    </div>
  );
}

/** A customer's tier and points, a coupon, and a campaign's reach. */
function Loyalty() {
  const t = useT();
  const s = 'addonPages.samples.loyalty' as const;
  const tiers = [t(`${s}.bronze`), t(`${s}.silver`), t(`${s}.gold`)];
  return (
    <div className="grid gap-3 @dialog:grid-cols-2">
      <Card>
        <p className="flex items-center gap-2 text-13 text-ink-2">
          <Award className="size-5 shrink-0" />
          {t(`${s}.tier`)}
        </p>
        <div className="flex gap-1">
          {tiers.map((tier, index) => (
            <span
              key={tier}
              className={cn(
                'flex h-8 flex-1 items-center justify-center rounded-8 text-12 font-semibold',
                index === 2 ? 'bg-ink text-panel' : 'bg-surface text-ink-2',
              )}
            >
              {tier}
            </span>
          ))}
        </div>
        <p className="text-20 font-semibold text-ink">{t(`${s}.points`, { count: 1240 })}</p>
      </Card>
      <div className="flex flex-col gap-3">
        <Card className="flex-row items-center gap-2">
          <TicketPercent className="size-5 shrink-0 text-ink-2" />
          <span className="text-13 font-semibold text-ink">{t(`${s}.coupon`)}</span>
        </Card>
        <Card>
          <p className="flex items-center gap-2 text-15 font-semibold text-ink">
            <Megaphone className="size-5 shrink-0 text-ink-2" />
            {t(`${s}.campaign`)}
          </p>
          <p className="text-13 text-ink-2">{t(`${s}.reached`, { count: 41 })}</p>
        </Card>
      </div>
    </div>
  );
}

/** A shift's journal entry, as the accountant sees it: what came in, and where it is owed. */
function JournalEntry() {
  const { t, format } = useI18n();
  const now = useNow();
  const s = 'addonPages.samples.accounting' as const;
  const rows = [
    { account: t(`${s}.cash`), debit: 685_000, credit: null },
    { account: t(`${s}.mada`), debit: 420_000, credit: null },
    { account: t(`${s}.sales`), debit: null, credit: 960_870 },
    { account: t(`${s}.vatOut`), debit: null, credit: 144_130 },
  ];
  return (
    <Card className="gap-3">
      <p className="text-15 font-semibold text-ink">{t(`${s}.entry`, { date: format.date(now, { year: false }) })}</p>
      <table className="w-full text-13">
        <thead className="text-ink-2">
          <tr className="border-b border-line">
            <th className="py-2 text-start font-medium">{t(`${s}.account`)}</th>
            <th className="py-2 text-end font-medium">{t(`${s}.debit`)}</th>
            <th className="py-2 text-end font-medium">{t(`${s}.credit`)}</th>
          </tr>
        </thead>
        <tbody className="text-ink">
          {rows.map((row) => (
            <tr key={row.account} className="border-b border-line last:border-0">
              <td className="py-2">{row.account}</td>
              <td className="py-2 text-end">{row.debit === null ? null : <Money halalas={row.debit} />}</td>
              <td className="py-2 text-end">{row.credit === null ? null : <Money halalas={row.credit} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

/** Two messages to a customer on WhatsApp, each one credit. */
function Messages() {
  const t = useT();
  const s = 'addonPages.samples.messages' as const;
  return (
    <div className="flex flex-col gap-3">
      {[t(`${s}.receipt`), t(`${s}.repair`)].map((text) => (
        <div key={text} className="flex flex-col gap-1 self-start">
          <p className="max-w-80 rounded-12 rounded-ss-8 border border-line bg-panel px-3 py-2 text-15 text-ink">
            {text}
            <span className="ms-2 inline-flex translate-y-1 text-ink-2">
              <CheckCheck className="size-4" />
            </span>
          </p>
          <p className="flex items-center gap-1 text-12 text-ink-2">
            <Check className="size-3" />
            {t(`${s}.cost`)}
          </p>
        </div>
      ))}
    </div>
  );
}
