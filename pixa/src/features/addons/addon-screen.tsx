import { Check } from 'lucide-react';
import { useId } from 'react';
import { useParams } from 'react-router';
import { useNow } from '@/backend';
import { AddonIcon } from '@/design';
import { isAddonKey, type AddonKey, type AddonListing } from '@/domain/access';
import { useT } from '@/i18n';
import { AddonActions } from './actions';
import { useAddonList } from './data';
import { AddonFigure } from './illustrations';
import { addonStanding, isOn } from './model';
import { AddonPrice, BillSummary, FailedPanel, IconTile, LoadingPanel, StandingBadge } from './parts';
import { useStandingDetail, useUsageText } from './words';

const POINTS = ['first', 'second', 'third', 'fourth'] as const;

/**
 * An add-on's page `/addons/:addon`, where the frame's «+» leads: what it
 * opens, its price and how it stands, the owner's action, then what it does
 * in four points beside a drawing of it at work. «فاتورتك الشهرية» stays on
 * the page, so the total that changes with the add-on is in sight. The
 * frame names the page after the add-on, and an address that names none is
 * not found (registry.ts, paramTitle).
 */
export function AddonScreen() {
  const t = useT();
  const { addon: key = '' } = useParams();
  const list = useAddonList();
  if (list.data === undefined) {
    return list.isError ? (
      <FailedPanel title={t('addonPages.page.failed')} error={list.error} retry={() => void list.refetch()} />
    ) : (
      <LoadingPanel />
    );
  }
  const addon = list.data.addons.find((candidate) => candidate.key === key);
  if (addon === undefined || !isAddonKey(addon.key)) return null;
  return <AddonPage addon={addon} addonKey={addon.key} />;
}

function AddonPage({ addon, addonKey }: { addon: AddonListing; addonKey: AddonKey }) {
  const t = useT();
  const doesId = useId();
  const now = useNow();
  const standing = addonStanding(addon, now);
  const detail = useStandingDetail(standing);
  const usage = useUsageText(addon);
  return (
    <div className="@container flex flex-col gap-6" data-addon-page={addonKey}>
      <div className="flex flex-col gap-6 @split:flex-row @split:items-start">
        <div className="flex min-w-0 flex-1 flex-col gap-5 rounded-18 bg-panel p-5">
          <div className="flex items-start gap-4">
            <IconTile>
              <AddonIcon addonKey={addonKey} />
            </IconTile>
            <p className="max-w-prose pt-2 text-17 text-ink">{t(`addonPitches.${addonKey}`)}</p>
          </div>
          {standing.kind === 'byUse' ? null : (
            <div className="flex flex-col gap-2" data-slot="addon-standing">
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <StandingBadge standing={standing} />
                {detail === null ? null : <span className="text-13 text-ink-2">{detail}</span>}
              </p>
              {addon.type === 'quantity' && isOn(standing) ? (
                <p className="text-15 text-ink">{t('addonPages.detail.branches', { count: addon.quantity })}</p>
              ) : null}
            </div>
          )}
          {usage === null ? null : <p className="text-15 text-ink">{usage}</p>}
          <AddonPrice addon={addon} size="lg" />
          {/* Across the panel on a phone, at its own width from the prose step. */}
          <div className="flex flex-col @prose:flex-row @prose:flex-wrap @prose:items-start">
            <AddonActions addon={addon} standing={standing} />
          </div>
        </div>
        <BillSummary className="@split:w-80 @split:shrink-0" />
      </div>
      <div className="grid gap-6 @split:grid-cols-2 @split:items-start">
        <section aria-labelledby={doesId} className="flex flex-col gap-4 rounded-18 bg-panel p-5">
          <h2 id={doesId} className="text-17 font-semibold text-ink">
            {t('addonPages.page.does')}
          </h2>
          <ul className="flex flex-col gap-3">
            {POINTS.map((point) => (
              <li key={point} className="flex items-start gap-3 text-15 text-ink">
                <span className="flex h-6 shrink-0 items-center">
                  <Check aria-hidden className="size-5 text-ink-2" />
                </span>
                {t(`addonPages.points.${addonKey}.${point}`)}
              </li>
            ))}
          </ul>
        </section>
        <AddonFigure addonKey={addonKey} />
      </div>
    </div>
  );
}
