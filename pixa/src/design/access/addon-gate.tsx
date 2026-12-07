import { Lock } from 'lucide-react';
import type { ReactNode } from 'react';
import { decideAddonGate } from '@/domain/access';
import { cn } from '@/lib/utils';
import { EmptyState } from '../empty-state';
import { Money } from '../money';
import { useDesignStrings } from '../strings';
import { OfferedAddonContext, useAccess } from './access-context';
import { AddAddonLink, AddonIcon, RenewLink } from './gate-parts';

export interface AddonGateProps {
  /** The feature the content needs (contracts 2.1): `repairs`, `accounting`. */
  feature: string;
  /** Shown when the shop has the feature, and under the notice when an add-on it had has ended. */
  children: ReactNode;
  /** h2 by default: h1 when the gate is the whole screen, h3 inside a section with an h2. */
  headingLevel?: 1 | 2 | 3;
  className?: string;
}

/**
 * Content that needs a feature. When the shop does not have it:
 *
 * - the owner sees the add-on: its name, what it opens, its price from
 *   `api.list_addons`, and «أضف» to its page;
 * - the team sees that it is not on in the shop, with no prices;
 * - in read-only mode, the owner sees that it is added after paying, and
 *   the way to pay (add_addon does not run in read-only mode).
 *
 * Once an add-on ends its data stays readable (contracts 1.9): the content
 * still shows, under a notice, and only its wind-down commands run
 * (<PermissionGate command>).
 */
export function AddonGate({ feature, children, headingLevel = 2, className }: AddonGateProps) {
  const strings = useDesignStrings();
  const access = useAccess();
  const decision = decideAddonGate(access, feature);

  switch (decision.kind) {
    case 'open':
      return children;
    case 'read_only': {
      const addonKey = access.feature(feature)?.addon_key ?? null;
      if (!decision.owner) {
        return (
          <EmptyState
            icon={<Lock />}
            title={strings.access.notInShop}
            description={strings.access.notInShopFix}
            headingLevel={headingLevel}
            className={className}
          />
        );
      }
      return (
        <EmptyState
          icon={addonKey === null ? <Lock /> : <AddonIcon addonKey={addonKey} />}
          title={addonKey === null ? strings.access.readOnly : strings.access.addonName(addonKey)}
          description={
            addonKey === null ? (
              strings.access.readOnlyFixOwner
            ) : (
              <>
                {strings.access.addonPitch(addonKey)} {strings.access.addAfterRenew}
              </>
            )
          }
          action={<RenewLink />}
          headingLevel={headingLevel}
          className={className}
        />
      );
    }
    case 'offer':
    case 'unavailable': {
      const addonKey = decision.kind === 'offer' ? decision.addonKey : (access.feature(feature)?.addon_key ?? null);
      const price = decision.kind === 'offer' ? decision.price : null;
      if (decision.hadIt) {
        const offered = decision.kind === 'offer' ? addonKey : null;
        return (
          <div className={cn('flex flex-col gap-6', className)}>
            <EndedNotice addonKey={addonKey} price={price} owner={decision.kind === 'offer'} />
            <OfferedAddonContext value={offered}>{children}</OfferedAddonContext>
          </div>
        );
      }
      if (decision.kind === 'unavailable' || addonKey === null) {
        return (
          <EmptyState
            icon={<Lock />}
            title={strings.access.notInShop}
            description={strings.access.notInShopFix}
            headingLevel={headingLevel}
            className={className}
          />
        );
      }
      return (
        <EmptyState
          icon={<AddonIcon addonKey={addonKey} />}
          title={strings.access.addonName(addonKey)}
          description={strings.access.addonPitch(addonKey)}
          action={
            <div className="flex flex-col items-center gap-4">
              <Price halalas={price} />
              <AddAddonLink addonKey={addonKey} />
            </div>
          }
          headingLevel={headingLevel}
          className={className}
        />
      );
    }
  }
}

/** «49 ر.س شهريًا، قبل الضريبة», or nothing before the prices load. Large in an offer, small in a notice. */
function Price({ halalas, compact = false }: { halalas: number | null; compact?: boolean }) {
  const strings = useDesignStrings();
  if (halalas === null) return null;
  return (
    <p className={cn('flex flex-wrap items-baseline gap-1 text-ink-2', compact ? 'text-13' : 'justify-center text-15')}>
      <Money halalas={halalas} className={cn('font-semibold text-ink', !compact && 'text-20')} />
      {strings.access.perMonth}
    </p>
  );
}

/** Over the data of an add-on that ended: what happened, and the owner's way to add it again. */
function EndedNotice({ addonKey, price, owner }: { addonKey: string | null; price: number | null; owner: boolean }) {
  const strings = useDesignStrings();
  const name = addonKey === null ? '' : strings.access.addonName(addonKey);
  return (
    <div className="flex flex-wrap items-center gap-4 rounded-18 border border-line bg-panel p-4" data-slot="addon-ended">
      <AddonIcon addonKey={addonKey} className="size-6 shrink-0 text-ink-2" />
      {/* 14rem before the link: on a phone the link goes under the words, not beside them. */}
      <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1">
        <p className="text-15 font-semibold text-ink">{strings.access.ended(name)}</p>
        {owner ? <Price halalas={price} compact /> : <p className="text-13 text-ink-2">{strings.access.notInShopFix}</p>}
      </div>
      {owner && addonKey !== null ? <AddAddonLink addonKey={addonKey} variant="secondary" /> : null}
    </div>
  );
}
