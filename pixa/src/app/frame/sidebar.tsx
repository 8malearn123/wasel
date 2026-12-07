import { Link } from 'react-router';
import { useAccess } from '@/design';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { AccountMenu } from './account';
import { BrandLink } from './brand';
import { BranchSwitcher } from './branch-switcher';
import { useCurrentScreen, useNavLabel } from './frame-hooks';
import { isCurrentSection, sidebarLinks, type NavLink } from './nav';
import { PlusMark } from './nav-parts';
import { SearchButton } from './search-button';

const sidebarLinkClasses = {
  full: 'flex h-11 items-center gap-3 rounded-12 px-3 text-15 transition-colors',
  compact: 'flex h-16 w-full flex-col items-center justify-center gap-1 rounded-12 px-1 text-12 transition-colors',
  current: 'bg-surface font-semibold text-ink',
  other: 'text-ink-2 hover:bg-surface hover:text-ink',
};

function SidebarLink({ link, compact, current }: { link: NavLink; compact: boolean; current: boolean }) {
  const t = useT();
  const labelOf = useNavLabel();
  const { screen } = link;
  const name = t(screen.title);
  const Icon = screen.icon;
  return (
    <Link
      to={link.to}
      aria-current={current ? 'page' : undefined}
      // Read by its full name where it shows a short one.
      aria-label={labelOf(link, name) ?? (compact && screen.shortTitle !== undefined ? name : undefined)}
      className={cn(compact ? sidebarLinkClasses.compact : sidebarLinkClasses.full, current ? sidebarLinkClasses.current : sidebarLinkClasses.other)}
    >
      <span className="relative flex shrink-0">
        <Icon aria-hidden className="size-5" />
        {compact && link.plus !== null ? <PlusMark className="absolute -end-3 -top-2 size-4" /> : null}
      </span>
      {compact ? (
        // The compact sidebar has room for a short name (ia.md): «المتجر», not «المتجر الإلكتروني».
        <span className="max-w-full truncate">{t(screen.shortTitle ?? screen.title)}</span>
      ) : (
        <>
          <span className="min-w-0 flex-1 truncate">{name}</span>
          {link.plus === null ? null : <PlusMark />}
        </>
      )}
    </Link>
  );
}

/**
 * The navigation from 1024px (ia.md): compact (an icon over a short name)
 * up to 1279px, full from 1280px. At its head the mark, the branch and
 * search; then the eight sections the member has; under a line, add-ons
 * (the owner's) and settings; at its foot, the account. It is the banner:
 * what is the same on every screen.
 */
export function Sidebar({ compact }: { compact: boolean }) {
  const t = useT();
  const access = useAccess();
  const current = useCurrentScreen();
  const { sections, end } = sidebarLinks(access);
  const item = (link: NavLink) => (
    <li key={link.screen.id} className="flex">
      <SidebarLink link={link} compact={compact} current={isCurrentSection(link, current)} />
    </li>
  );
  const list = cn('flex flex-col gap-1', compact ? 'items-stretch' : undefined);

  return (
    <header
      data-slot="sidebar"
      className={cn(
        'sticky top-0 flex h-dvh shrink-0 flex-col gap-4 overflow-y-auto border-e border-line bg-panel pb-4 safe-area-top',
        compact ? 'w-24 items-center px-2' : 'w-64 px-3',
      )}
    >
      <div className={cn('flex flex-col gap-3 pt-5', compact ? 'items-center' : 'items-stretch')}>
        <BrandLink lockup={!compact} className={compact ? undefined : 'ms-3 self-start'} />
        <BranchSwitcher compact={compact} />
        {compact ? <SearchButton variant="icon" tooltip /> : <SearchButton variant="field" />}
      </div>
      <nav aria-label={t('frame.sections')} className="flex w-full flex-col gap-3">
        <ul className={list}>{sections.map(item)}</ul>
        {end.length > 0 ? (
          <>
            <hr className="border-line" />
            <ul className={list}>{end.map(item)}</ul>
          </>
        ) : null}
      </nav>
      <div className={cn('mt-auto flex w-full', compact ? 'justify-center' : undefined)}>
        <AccountMenu compact={compact} />
      </div>
    </header>
  );
}
