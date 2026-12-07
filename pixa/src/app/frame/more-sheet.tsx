import { useRef } from 'react';
import { Link, useLocation } from 'react-router';
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle, useAccess } from '@/design';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { AccountBlock } from './account';
import { useCurrentScreen, useNavLabel } from './frame-hooks';
import { isCurrentSection, moreLinks, type NavLink } from './nav';
import { PlusMark } from './nav-parts';
import type { LayoutRole } from './registry';

const moreLinkClasses = {
  base: 'flex h-12 items-center gap-3 rounded-12 px-3 text-17 transition-colors',
  current: 'bg-surface font-semibold text-ink',
  other: 'text-ink hover:bg-surface',
};

/**
 * «المزيد» (ia.md): a sheet from the bottom with, in order, the role's
 * other sections, add-ons for the owner, settings, then the account and
 * the way out.
 */
export function MoreSheet({ role, open, onOpenChange }: { role: LayoutRole; open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const access = useAccess();
  const current = useCurrentScreen();
  const { pathname } = useLocation();
  const labelOf = useNavLabel();
  const { sections, addons, settings } = moreLinks(role, access);
  // Leaving for another screen: the frame moves focus to its title, so the sheet does not hand it back.
  const leaving = useRef(false);

  function item(link: NavLink) {
    const name = t(link.screen.title);
    const Icon = link.screen.icon;
    const isCurrent = isCurrentSection(link, current);
    return (
      <li key={link.screen.id}>
        <Link
          to={link.to}
          aria-current={isCurrent ? 'page' : undefined}
          aria-label={labelOf(link, name)}
          onClick={() => {
            leaving.current = link.to !== pathname;
            onOpenChange(false);
          }}
          className={cn(moreLinkClasses.base, isCurrent ? moreLinkClasses.current : moreLinkClasses.other)}
        >
          <Icon aria-hidden className="size-6 shrink-0 text-ink-2" />
          {/* The «+» right after the name: the sheet is as wide as a tablet, its end far from it. */}
          <span className="min-w-0 truncate">{name}</span>
          {link.plus === null ? null : <PlusMark />}
        </Link>
      </li>
    );
  }

  const others = [addons, settings].filter((link): link is NavLink => link !== null);
  return (
    <Sheet
      side="bottom"
      open={open}
      onOpenChange={(next) => {
        if (next) leaving.current = false;
        onOpenChange(next);
      }}
    >
      <SheetContent data-slot="more-sheet" finalFocus={() => !leaving.current}>
        <SheetHeader>
          <SheetTitle>{t('nav.more')}</SheetTitle>
        </SheetHeader>
        <SheetBody className="flex flex-col gap-4">
          <nav aria-label={t('nav.more')} className="flex flex-col gap-3">
            {sections.length > 0 ? <ul className="flex flex-col gap-1">{sections.map(item)}</ul> : null}
            {others.length > 0 ? (
              <>
                {sections.length > 0 ? <hr className="border-line" /> : null}
                <ul className="flex flex-col gap-1">{others.map(item)}</ul>
              </>
            ) : null}
          </nav>
          <hr className="border-line" />
          <AccountBlock
            onLeave={() => {
              leaving.current = true;
              onOpenChange(false);
            }}
          />
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
