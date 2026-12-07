import { useEffect, useRef, useState, type Ref, type RefObject } from 'react';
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
  base: 'flex h-11 items-center gap-3 rounded-12 px-3 text-15 transition-colors',
  current: 'bg-surface font-semibold text-ink',
  other: 'text-ink-2 hover:bg-surface hover:text-ink',
};

function SidebarLink({ link, current, ref }: { link: NavLink; current: boolean; ref?: Ref<HTMLAnchorElement> }) {
  const t = useT();
  const labelOf = useNavLabel();
  const name = t(link.screen.title);
  const Icon = link.screen.icon;
  return (
    <Link
      ref={ref}
      to={link.to}
      aria-current={current ? 'page' : undefined}
      aria-label={labelOf(link, name)}
      className={cn(sidebarLinkClasses.base, current ? sidebarLinkClasses.current : sidebarLinkClasses.other)}
    >
      <Icon aria-hidden className="size-5 shrink-0" />
      <span className="min-w-0 flex-1 truncate">{name}</span>
      {link.plus === null ? null : <PlusMark />}
    </Link>
  );
}

interface ScrollEdges {
  /** Links scrolled away above the list's top edge. */
  above: boolean;
  /** Links waiting below its bottom edge. */
  below: boolean;
}

/**
 * Whether the list (`list`, the scrolling box; `content`, what it holds) has
 * links out of sight past either edge: on scroll, and when either changes size.
 */
function useScrollEdges(list: RefObject<HTMLElement | null>, content: RefObject<HTMLElement | null>): ScrollEdges {
  const [edges, setEdges] = useState<ScrollEdges>({ above: false, below: false });
  useEffect(() => {
    const box = list.current;
    if (box === null) return;
    const update = () => {
      const above = box.scrollTop > 0;
      // A pixel's grace: at some zooms the end stops a fraction short.
      const below = box.scrollTop + box.clientHeight < box.scrollHeight - 1;
      setEdges((current) => (current.above === above && current.below === below ? current : { above, below }));
    };
    update();
    box.addEventListener('scroll', update, { passive: true });
    const resizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    resizes?.observe(box);
    if (content.current) resizes?.observe(content.current);
    return () => {
      box.removeEventListener('scroll', update);
      resizes?.disconnect();
    };
  }, [list, content]);
  return edges;
}

/**
 * The navigation from 1024px (ia.md), one form at every width. Its head (the
 * mark, the branch and search) stays at the top and the account at the foot;
 * between them the sections the member has, then, under a line, add-ons (the
 * owner's) and settings, scrolling when the screen is too short for them all.
 * A line marks each edge the links pass under. It is the banner: what is the
 * same on every screen.
 */
export function Sidebar() {
  const t = useT();
  const access = useAccess();
  const current = useCurrentScreen();
  const { sections, end } = sidebarLinks(access);
  const list = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const currentLink = useRef<HTMLAnchorElement>(null);
  const edges = useScrollEdges(list, content);

  // The current section in sight, when the member arrives by search or by its address with the list scrolled away
  // from it. Only the list moves: the sidebar is always on screen. Its scroll padding keeps the list's own margin.
  const currentSection = current?.section;
  useEffect(() => {
    currentLink.current?.scrollIntoView({ block: 'nearest' });
  }, [currentSection]);

  const item = (link: NavLink) => {
    const isCurrent = isCurrentSection(link, current);
    return (
      <li key={link.screen.id} className="flex flex-col">
        <SidebarLink link={link} current={isCurrent} ref={isCurrent ? currentLink : undefined} />
      </li>
    );
  };

  return (
    <header data-slot="sidebar" className="sticky top-0 flex h-dvh w-64 shrink-0 flex-col border-e border-line bg-panel safe-area-top safe-area-bottom">
      <div data-slot="sidebar-head" className={cn('flex shrink-0 flex-col gap-3 border-b px-3 pt-5 pb-2', edges.above ? 'border-line' : 'border-transparent')}>
        <BrandLink lockup className="ms-3 self-start" />
        <BranchSwitcher />
        <SearchButton variant="field" />
      </div>
      <nav ref={list} aria-label={t('frame.sections')} className="min-h-0 flex-1 scroll-py-2 overflow-y-auto">
        <div ref={content} className="flex flex-col gap-3 px-3 py-2">
          <ul className="flex flex-col gap-1">{sections.map(item)}</ul>
          {end.length > 0 ? (
            <>
              <hr className="border-line" />
              <ul className="flex flex-col gap-1">{end.map(item)}</ul>
            </>
          ) : null}
        </div>
      </nav>
      <div data-slot="sidebar-account" className={cn('flex shrink-0 border-t px-3 pt-2 pb-4', edges.below ? 'border-line' : 'border-transparent')}>
        <AccountMenu />
      </div>
    </header>
  );
}
