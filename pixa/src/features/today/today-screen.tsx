import { Circle, CircleCheck, Sun } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useActiveBranch, useFrameSession } from '@/app/session';
import { useNow, useRpcQuery, useShopScope } from '@/backend';
import { buttonClasses, EmptyState, StatGroup, StatTile, useAccess } from '@/design';
import type { Paged, ShopOutput } from '@/domain/shop';
import { useFormat, useI18n, useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { setupSteps, trialDaysLeft, type SetupStep } from './today';

/** As many low-stock lines as one page of `get_stock_levels` holds (contracts 1.2): «أكثر من 200» past it. */
const LOW_STOCK_PAGE = 200;

/**
 * «اليوم» (/today, ia.md), the first screen of the owner and the manager,
 * each part by permission:
 *
 * - the trial, for the owner while it runs: its days left on the database's
 *   clock, what happens after it, and the add-ons;
 * - setting the shop up, from its own data, until it is all done: the
 *   profile a tax invoice needs, the first products, the first receiving;
 * - the day's sales: their places, said to be empty, which `api.get_today`
 *   (M2) fills;
 * - low stock in the branch the member works in, linked to the products.
 *
 * Read-only mode is the frame's to say (its notice above the title): the
 * parts that read stay, the setup that would change something goes.
 */
export function TodayScreen() {
  const access = useAccess();
  const session = useFrameSession();
  const now = useNow();
  const trialEndsAt = session.active?.trial_ends_at ?? null;
  const days = access.isOwner ? trialDaysLeft(trialEndsAt, now.getTime()) : null;

  const setup = useSetup(access.can('shop.settings') && access.mode === 'full');
  const sales = access.can('sales.view_all') || access.can('pos.sell');
  const stock = access.can('inventory.view') && access.everHad('inventory');

  const side: ReactNode[] = [];
  if (days !== null && trialEndsAt !== null) side.push(<TrialPanel key="trial" days={days} endsAt={trialEndsAt} />);
  if (setup !== null) side.push(<SetupPanel key="setup" steps={setup} />);
  const main: ReactNode[] = [];
  if (sales) main.push(<SalesPanel key="sales" />);
  if (stock) main.push(<LowStockPanel key="stock" />);

  if (side.length === 0 && main.length === 0) return <Nothing />;
  return (
    // The trial and the setup first on a phone; beside the day's numbers, at the end, from 1024px.
    <div data-slot="today" className="grid items-start gap-4 lg:grid-cols-3 lg:gap-6">
      {side.length > 0 ? <div className="flex flex-col gap-4 lg:col-start-3 lg:row-start-1 lg:gap-6">{side}</div> : null}
      {main.length > 0 ? (
        <div className={cn('flex flex-col gap-4 lg:row-start-1 lg:gap-6', side.length > 0 ? 'lg:col-span-2 lg:col-start-1' : 'lg:col-span-3')}>{main}</div>
      ) : null}
    </div>
  );
}

/** One part of «اليوم»: a panel with its heading, and a way on at its foot. */
function Panel({ title, slot, aside, children }: { title: string; slot: string; aside?: ReactNode; children: ReactNode }) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} data-slot={slot} className="flex flex-col gap-4 rounded-18 bg-panel p-4 md:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id={titleId} className="text-17 font-semibold text-ink">
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function TrialPanel({ days, endsAt }: { days: number; endsAt: string }) {
  const t = useT();
  const format = useFormat();
  return (
    <Panel title={t('today.trial.title')} slot="today-trial">
      <p className="text-28 leading-number font-semibold text-ink">{t('today.trial.daysLeft', { count: days })}</p>
      <div className="flex flex-col gap-1 text-15 text-ink-2">
        <p>{t('today.trial.ends', { date: format.date(endsAt, { weekday: true }) })}</p>
        <p>{t('today.trial.after')}</p>
      </div>
      <Link to="/addons" className={cn(buttonClasses(), 'self-start')}>
        {t('today.trial.addons')}
      </Link>
    </Panel>
  );
}

/**
 * The checklist's steps once everything it asks is in, while one is left;
 * null otherwise, and for a member who cannot set the shop up. A part that
 * failed to load is left out: the rest still says what to do.
 */
function useSetup(allowed: boolean): readonly SetupStep[] | null {
  const access = useAccess();
  const inventory = allowed && access.everHad('inventory');
  const shop = useRpcQuery<ShopOutput>('get_shop', {}, { enabled: allowed });
  const products = useRpcQuery<Paged<unknown>>('list_products', { page: { limit: 1 } }, { enabled: inventory && access.can('catalog.view') });
  const receipts = useRpcQuery<Paged<unknown>>('list_goods_receipts', { page: { limit: 1 } }, { enabled: inventory && access.can('inventory.view') });
  if (!allowed) return null;
  const queries = [shop, products, receipts];
  // Still asking (a disabled query is pending, but not fetching).
  if (queries.some((query) => query.isPending && query.fetchStatus !== 'idle')) return null;
  const steps = setupSteps({
    missing: shop.data?.profile.missing,
    hasProducts: products.data === undefined ? undefined : products.data.items.length > 0,
    hasReceipts: receipts.data === undefined ? undefined : receipts.data.items.length > 0,
  });
  return steps.some((step) => !step.done) ? steps : null;
}

const SETUP_LINKS = { profile: '/settings/shop', products: '/inventory/products', receiving: '/inventory/receiving' } as const;

function SetupPanel({ steps }: { steps: readonly SetupStep[] }) {
  const t = useT();
  const { language } = useI18n();
  const done = steps.filter((step) => step.done).length;
  const list = new Intl.ListFormat(language, { type: 'conjunction' });
  return (
    <Panel
      title={t('today.setup.title')}
      slot="today-setup"
      aside={<p className="text-13 text-ink-2">{t('today.setup.progress', { done, total: steps.length })}</p>}
    >
      <ol className="flex flex-col gap-4">
        {steps.map((step) => {
          const detail =
            step.id === 'profile'
              ? step.done
                ? null
                : t('today.setup.profile.missing', { fields: list.format(step.missing.map((field) => t(`today.setup.fields.${field}`))) })
              : t(`today.setup.${step.id}.detail`);
          return (
            <li key={step.id} data-slot="setup-step" data-done={step.done || undefined} className="flex items-start gap-3">
              {step.done ? (
                <CircleCheck aria-hidden className="mt-1 size-5 shrink-0 text-ok" />
              ) : (
                <Circle aria-hidden className="mt-1 size-5 shrink-0 text-ink-2" />
              )}
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <p className={cn('text-15 font-semibold', step.done ? 'text-ink-2' : 'text-ink')}>
                  {t(`today.setup.${step.id}.title`)}
                  {step.done ? <span className="sr-only"> · {t('today.setup.done')}</span> : null}
                </p>
                {step.done || detail === null ? null : <p className="text-13 text-ink-2">{detail}</p>}
                {step.done ? null : (
                  <Link to={SETUP_LINKS[step.id]} className={cn(buttonClasses({ size: 'md' }), 'mt-1 self-start')}>
                    {t(`today.setup.${step.id}.action`)}
                  </Link>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}

/**
 * The day's sales: four places, empty and said to be, until `api.get_today`
 * (M2) fills them: `sales.amount`, `sales.count`, `sales.avg_ticket` and
 * `returns`. No number that is not the database's.
 */
function SalesPanel() {
  const t = useT();
  const places = ['amount', 'count', 'average', 'returns'] as const;
  return (
    <Panel title={t('today.sales.title')} slot="today-sales">
      <StatGroup columns={4}>
        {places.map((place) => (
          <StatTile key={place} label={t(`today.sales.${place}`)} value={<NotYet label={t('today.sales.notYet')} />} />
        ))}
      </StatGroup>
      <p className="text-13 text-ink-2">{t('today.sales.soon')}</p>
    </Panel>
  );
}

/** A number's place, empty: a dash to see, the words to hear. */
function NotYet({ label }: { label: string }) {
  return (
    <>
      <span aria-hidden className="text-ink-2">
        —
      </span>
      <span className="sr-only">{label}</span>
    </>
  );
}

interface StockLevel {
  variant_id: string;
  branch_id: string;
  label: string;
  available: number;
  reorder_point: number | null;
}

/** How many products are at or under their reorder point (`get_stock_levels`, `low_stock_only`), in the member's branch. */
function LowStockPanel() {
  const t = useT();
  const scope = useShopScope();
  const { branch } = useActiveBranch();
  const allBranches = scope?.branchId == null;
  const levels = useRpcQuery<Paged<StockLevel>>('get_stock_levels', {
    low_stock_only: true,
    page: { limit: LOW_STOCK_PAGE },
    // The envelope's branch, or every branch when the member has none that takes commands.
    ...(allBranches ? { all_branches: true } : {}),
  });
  const count = levels.data?.items.length ?? null;
  const more = levels.data?.next_cursor != null;
  let value: ReactNode = <NotYet label={t('today.sales.notYet')} />;
  if (levels.isError) value = <span className="text-ink-2">—</span>;
  else if (count !== null) value = more ? t('today.lowStock.more', { count: LOW_STOCK_PAGE }) : t('today.lowStock.count', { count });
  return (
    <Panel title={t('today.lowStock.title')} slot="today-low-stock">
      <StatGroup columns={2}>
        <StatTile
          label={t('today.lowStock.label')}
          value={<span data-slot="low-stock-count">{value}</span>}
          detail={branch !== null && !allBranches ? t('today.lowStock.where', { branch: branch.name }) : undefined}
        />
      </StatGroup>
      <Link to="/inventory/products" className={cn(buttonClasses(), 'self-start')}>
        {t('today.lowStock.action')}
      </Link>
    </Panel>
  );
}

function Nothing() {
  const t = useT();
  return (
    <div className="rounded-18 bg-panel">
      <EmptyState icon={<Sun />} title={t('today.nothing.title')} description={t('today.nothing.description')} />
    </div>
  );
}
