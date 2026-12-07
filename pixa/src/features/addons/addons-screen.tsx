import { useId } from 'react';
import { Link } from 'react-router';
import { useNow } from '@/backend';
import { AddonIcon } from '@/design';
import { isAddonKey, type AddonListing } from '@/domain/access';
import { useT } from '@/i18n';
import { useAddonList } from './data';
import { addonStanding } from './model';
import { AddonPrice, BillSummary, FailedPanel, IconTile, LoadingPanel, OnwardIcon, StandingBadge } from './parts';
import { addonName, useStandingDetail, useUsageText } from './words';

/**
 * «الإضافات» `/addons` (ia.md), the owner's: the six add-ons, each with
 * what it opens, how it stands, its price before VAT and with it (D13),
 * and what the database counts for it; and «فاتورتك الشهرية» beside them,
 * always on the page, so the owner sees what the shop pays in all.
 *
 * Each add-on leads to its page, where it is added or removed. The bill
 * sits beside the list from the `split` container step (1180px and up with
 * the sidebar), on its end side; above it on narrower screens, first.
 */
export function AddonsScreen() {
  const t = useT();
  const listId = useId();
  const list = useAddonList();
  return (
    <>
      <p className="max-w-prose text-15 text-ink-2">{t('addonPages.intro')}</p>
      <div className="@container">
        <div className="flex flex-col gap-6 @split:flex-row-reverse @split:items-start">
          <BillSummary className="@split:sticky @split:top-6 @split:w-80 @split:shrink-0" />
          <section aria-labelledby={listId} className="@container flex min-w-0 flex-1 flex-col">
            <h2 id={listId} className="sr-only">
              {t('addonPages.list')}
            </h2>
            {list.data === undefined ? (
              list.isError ? (
                <FailedPanel title={t('addonPages.page.failed')} error={list.error} retry={() => void list.refetch()} />
              ) : (
                <LoadingPanel />
              )
            ) : (
              <AddonList addons={list.data.addons} />
            )}
          </section>
        </div>
      </div>
    </>
  );
}

function AddonList({ addons }: { addons: readonly AddonListing[] }) {
  // The screen's own minute: the trial's days left move at the shop's midnight.
  const now = useNow();
  return (
    <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-18 bg-panel">
      {addons
        .filter((addon) => isAddonKey(addon.key))
        .map((addon) => (
          <AddonRow key={addon.key} addon={addon} now={now} />
        ))}
    </ul>
  );
}

/**
 * One add-on: its name leads to its page, and the whole row with it (the
 * link's area covers the row), so it is read as one link by its name, and
 * the rest as text.
 */
function AddonRow({ addon, now }: { addon: AddonListing; now: Date }) {
  const t = useT();
  const standing = addonStanding(addon, now);
  const detail = useStandingDetail(standing);
  const usage = useUsageText(addon);
  return (
    <li
      data-addon={addon.key}
      className="relative flex items-start gap-3 p-4 transition-colors hover:bg-surface has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-focus @prose:gap-4 @prose:p-5"
    >
      <IconTile>
        <AddonIcon addonKey={addon.key} />
      </IconTile>
      <div className="flex min-w-0 flex-1 flex-col gap-3 @prose:flex-row @prose:items-start @prose:gap-6">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h3 className="text-17 font-semibold text-ink">
            <Link to={`/addons/${addon.key}`} className="outline-none after:absolute after:inset-0">
              {addonName(t, addon.key)}
            </Link>
          </h3>
          <p className="text-13 text-ink-2">{isAddonKey(addon.key) ? t(`addonPitches.${addon.key}`) : null}</p>
          {standing.kind === 'byUse' && detail === null ? null : (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-1">
              <StandingBadge standing={standing} />
              {detail === null ? null : <span className="text-13 text-ink-2">{detail}</span>}
            </p>
          )}
          {usage === null ? null : <p className="text-13 text-ink-2">{usage}</p>}
        </div>
        <AddonPrice addon={addon} className="@prose:w-48 @prose:shrink-0" />
      </div>
      <OnwardIcon className="self-center text-ink-2" />
    </li>
  );
}
