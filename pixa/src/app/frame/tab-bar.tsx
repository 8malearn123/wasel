import { Ellipsis, ScanLine } from 'lucide-react';
import { Link } from 'react-router';
import { useAccess } from '@/design';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { BrandLink } from './brand';
import { BranchSwitcher } from './branch-switcher';
import { useCurrentScreen } from './frame-hooks';
import { isCurrentSection, tabBarItems, type TabBarItem } from './nav';
import type { LayoutRole } from './registry';
import { SearchButton } from './search-button';
import { useActiveBranch } from '../session';

/**
 * The top of the screen below 1024px: the branch (or the mark, with one
 * branch) and search. Under the status bar in the installed app.
 */
export function TopBar() {
  const { branches } = useActiveBranch();
  return (
    <header data-slot="top-bar" className="sticky top-0 z-30 bg-surface safe-area-top">
      <div className="flex h-14 items-center gap-2 px-4 md:px-6">
        {branches.length > 1 ? <BranchSwitcher className="-ms-3" /> : <BrandLink />}
        <div className="ms-auto flex items-center gap-2">
          <SearchButton variant="icon" />
        </div>
      </div>
    </header>
  );
}

const tabClasses = {
  base: 'flex h-full w-full flex-col items-center justify-center gap-1 text-12 transition-colors',
  current: 'font-semibold text-ink',
  other: 'text-ink-2 hover:text-ink',
};

/**
 * The tab bar below 1024px (ia.md, «الشريط السفلي»): the role's sections,
 * «مسح» in the middle, «المزيد» at the end. Fixed at the bottom, over the
 * home indicator.
 */
export function TabBar({ role, onScan, onMore, moreOpen }: { role: LayoutRole; onScan: () => void; onMore: () => void; moreOpen: boolean }) {
  const t = useT();
  const access = useAccess();
  const current = useCurrentScreen();
  const items = tabBarItems(role, access);
  const onBar = items.some((item) => item.kind === 'section' && isCurrentSection(item.link, current));

  function render(item: TabBarItem) {
    switch (item.kind) {
      case 'section': {
        const { screen } = item.link;
        const Icon = screen.icon;
        const isCurrent = isCurrentSection(item.link, current);
        const name = t(screen.title);
        return (
          <Link
            to={item.link.to}
            aria-current={isCurrent ? 'page' : undefined}
            aria-label={screen.shortTitle === undefined ? undefined : name}
            className={cn(tabClasses.base, isCurrent ? tabClasses.current : tabClasses.other)}
          >
            <Icon aria-hidden className="size-6" />
            <span className="max-w-full truncate px-1">{t(screen.shortTitle ?? screen.title)}</span>
          </Link>
        );
      }
      case 'scan':
        return (
          <button type="button" onClick={onScan} className={cn(tabClasses.base, tabClasses.other, 'cursor-pointer')}>
            <span className="flex h-9 w-14 items-center justify-center rounded-12 bg-act text-on-act">
              <ScanLine aria-hidden className="size-6" />
            </span>
            <span>{t('nav.scan')}</span>
          </button>
        );
      case 'more':
        return (
          <button
            type="button"
            onClick={onMore}
            aria-haspopup="dialog"
            aria-expanded={moreOpen}
            // «المزيد» stands for the current section when it is not on the bar.
            className={cn(tabClasses.base, 'cursor-pointer', current !== null && !onBar ? tabClasses.current : tabClasses.other)}
          >
            <Ellipsis aria-hidden className="size-6" />
            <span>{t('nav.more')}</span>
          </button>
        );
    }
  }

  return (
    <nav aria-label={t('frame.sections')} data-slot="tab-bar" className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-panel safe-area-tab-bar">
      <ul className="mx-auto flex h-tab-bar max-w-page">
        {items.map((item) => (
          <li key={item.kind === 'section' ? item.link.screen.id : item.kind} className="flex min-w-0 flex-1">
            {render(item)}
          </li>
        ))}
      </ul>
    </nav>
  );
}
