import { ArrowLeft, ArrowRight, Lock } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, Outlet, useParams } from 'react-router';
import { AddonGate, buttonClasses, EmptyState, PageHeader, ReadOnlyNotice, useAccess } from '@/design';
import { useI18n, useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { NotFoundContent } from '../not-found-page';
import { BranchSwitcher } from './branch-switcher';
import { useCurrentScreen, useDocumentTitle, useLayoutRole } from './frame-hooks';
import { screenState, startPath, tabLinks } from './nav';
import { SectionTabs } from './nav-parts';
import { screens, sectionScreen, type ScreenDef } from './registry';

/**
 * The page around every screen (plan 2.5): read-only mode said once at the
 * top, the screen's one name as its title (and the browser tab's), the
 * section's tabs, and the screen under the gate of the feature it needs.
 * A screen the member's permissions do not include says so, with the way
 * back to where they start.
 *
 * `fullscreen` (selling): the title shares a bar with the one way out.
 */
export function PageShell({ variant, exitTo }: { variant: 'standard' | 'fullscreen'; exitTo: string }) {
  const t = useT();
  const access = useAccess();
  const params = useParams();
  const screen = useCurrentScreen();

  // The start, a section's address and an unknown address render their own.
  if (screen === null || screen.index === 'first-tab') return <Outlet />;
  const titleKey = screen.paramTitle ? screen.paramTitle(params) : screen.title;
  if (titleKey === null) return <NotFoundScreen />;
  const title = t(titleKey);
  if (screenState(screen, access).kind === 'forbidden') return <Forbidden title={title} />;

  const tabs = tabLinks(screen.section, access);
  const sectionTitle = t(sectionScreen(screen.section).title);
  // A record's page has no title of the frame's: the gate's message is then the page's h1.
  const body =
    screen.feature === undefined ? (
      <Outlet />
    ) : (
      <AddonGate feature={screen.feature} headingLevel={screen.recordPage ? 1 : 2}>
        <Outlet />
      </AddonGate>
    );
  const sectionTabs = tabs.length > 0 ? <SectionTabs links={tabs} current={screen} label={sectionTitle} /> : null;

  if (screen.recordPage && variant === 'standard') return <RecordPage>{body}</RecordPage>;
  return variant === 'fullscreen' ? (
    <FullscreenPage screen={screen} title={title} exitTo={exitTo} tabs={sectionTabs}>
      {body}
    </FullscreenPage>
  ) : (
    <StandardPage title={title} tabs={sectionTabs}>
      {body}
    </StandardPage>
  );
}

function StandardPage({ title, tabs, children }: { title: string; tabs: ReactNode; children: ReactNode }) {
  useDocumentTitle(title);
  return (
    <div className="flex flex-col gap-4 pt-4 lg:pt-6">
      <ReadOnlyNotice />
      <PageHeader title={title} className="py-2" />
      {tabs}
      <div className="flex flex-col gap-6 pt-2">{children}</div>
    </div>
  );
}

/**
 * A record's page (ScreenDef.recordPage): the screen draws its own header,
 * named by the record, with the way back to its list, and names the tab.
 */
function RecordPage({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col gap-4 pt-4 lg:pt-6">
      <ReadOnlyNotice />
      <div className="flex flex-col gap-6">{children}</div>
    </div>
  );
}

/** Full-screen selling (ia.md rule 6): no menu, and one way out, back to where the member came from. */
function FullscreenPage({
  screen,
  title,
  exitTo,
  tabs,
  children,
}: {
  screen: ScreenDef;
  title: string;
  exitTo: string;
  tabs: ReactNode;
  children: ReactNode;
}) {
  const { t, direction } = useI18n();
  useDocumentTitle(title);
  // «Back» points to where reading starts: right in Arabic, left in English.
  const Back = direction === 'rtl' ? ArrowRight : ArrowLeft;
  return (
    <>
      <div data-slot="fullscreen-bar" className="sticky top-0 z-30 border-b border-line bg-panel safe-area-top">
        <div className="mx-auto flex h-16 max-w-page items-center gap-3 px-4 md:px-6">
          {/* On a phone the way out is its arrow alone, still named: the title and the branch keep the room. */}
          <Link to={exitTo} data-slot="exit-fullscreen" className={cn(buttonClasses(), 'max-sm:w-11 max-sm:px-0')}>
            <Back aria-hidden className="size-5" />
            <span className="max-sm:sr-only">{t('frame.sell.exit')}</span>
          </Link>
          <h1 className="min-w-0 truncate text-20 font-semibold text-ink" data-screen={screen.id}>
            {title}
          </h1>
          {/* Which branch the sale is in, for members with more than one. */}
          <BranchSwitcher className="ms-auto" />
        </div>
      </div>
      <div className="mx-auto flex w-full max-w-page flex-col gap-4 px-4 pt-4 pb-12 md:px-6">
        <ReadOnlyNotice />
        {tabs}
        <div className="flex flex-col gap-6">{children}</div>
      </div>
    </>
  );
}

/** A screen the member's role does not include, reached by its address. */
export function Forbidden({ title }: { title: string }) {
  const t = useT();
  const access = useAccess();
  const role = useLayoutRole();
  useDocumentTitle(title);
  const start = startPath(role, access);
  const home = screens.find((screen) => screen.path === start);
  return (
    <div className="pt-6">
      <EmptyState
        headingLevel={1}
        icon={<Lock />}
        title={t('frame.forbidden.title', { screen: title })}
        description={t('frame.forbidden.description')}
        action={
          <Link to={start} className={buttonClasses({ variant: 'primary' })}>
            {t('frame.forbidden.back', { screen: t(home?.title ?? 'nav.today') })}
          </Link>
        }
      />
    </div>
  );
}

/** An address that names no screen, inside the frame: its menu stays, to go elsewhere. */
export function NotFoundScreen() {
  const t = useT();
  useDocumentTitle(t('shell.notFound.title'));
  return (
    <div className="pt-6">
      <NotFoundContent />
    </div>
  );
}
