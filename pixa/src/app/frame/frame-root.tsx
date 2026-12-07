import { Store } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { useLocation, useNavigationType } from 'react-router';
import {
  AccessProvider,
  Button,
  EmptyState,
  NowProvider,
  Spinner,
  useAccess,
  useBreakpoint,
  useWedgeScanner,
  type ScanEvent,
} from '@/design';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { LanguageSwitch } from '../language-switch';
import {
  useDemoControls,
  useFrameAddons,
  useFrameNow,
  useFrameSession,
  useFrameSignOut,
  useTransitionText,
  type DemoTransition,
} from '../session';
import { BootScreen } from './boot-screen';
import { BrandLink } from './brand';
import { FrameControlsContext, type FrameControls } from './frame-controls';
import { useCurrentScreen, useDocumentTitle, useLayoutRole } from './frame-hooks';
import { fullscreenExitPath } from './nav';
import { PageShell } from './page-shell';
import { Sidebar } from './sidebar';
import { TabBar, TopBar } from './tab-bar';

// Search, «مسح» and «المزيد» load the first time they open: most visits never need them.
const CommandPalette = lazy(async () => ({ default: (await import('./command-palette')).CommandPalette }));
const ScanSheet = lazy(async () => ({ default: (await import('./scan-sheet')).ScanSheet }));
const MoreSheet = lazy(async () => ({ default: (await import('./more-sheet')).MoreSheet }));
// The session's providers start the demo's database: never in the entry chunk.
const SessionRoot = lazy(async () => ({ default: (await import('../session-root')).SessionRoot }));
// The demo's toolbar, only where the session is the demo's: never in the entry chunk either (check:bundle).
const DemoBar = lazy(async () => ({ default: (await import('../demo/demo-bar')).DemoBar }));

/**
 * The frame (plan 2.5, docs/design/ia.md) around every screen of the app,
 * under its session (../session-root.tsx): the boot screen until the
 * session is in, and why it could not start if it cannot.
 */
export function FrameRoot() {
  return (
    <Suspense fallback={<BootScreen />}>
      <SessionRoot>
        <Frame />
      </SessionRoot>
    </Suspense>
  );
}

function Frame() {
  const session = useFrameSession();
  const addons = useFrameAddons();
  const now = useFrameNow();
  if (session.active == null) return <NoShop />;
  return (
    <AccessProvider session={session.active} addons={addons}>
      <NowProvider now={now}>
        <FrameShell />
      </NowProvider>
    </AccessProvider>
  );
}

interface SearchState {
  open: boolean;
  /** What a scan brought in, or empty. */
  query: string;
  /** Each opening starts afresh. */
  opening: number;
}

function FrameShell() {
  const t = useT();
  const access = useAccess();
  const role = useLayoutRole();
  const screen = useCurrentScreen();
  const location = useLocation();
  const navigationType = useNavigationType();
  const wide = useBreakpoint('lg');
  const fullscreen = screen?.layout === 'fullscreen';

  const [search, setSearch] = useState<SearchState | null>(null);
  const [scanOpen, setScanOpen] = useState<boolean | null>(null);
  const [moreOpen, setMoreOpen] = useState<boolean | null>(null);
  const claims = useRef<((scan: ScanEvent) => void)[]>([]);

  const openSearch = useCallback((query = '') => {
    setSearch((current) => ({ open: true, query, opening: (current?.opening ?? 0) + 1 }));
  }, []);
  const toggleSearch = useCallback(() => {
    setSearch((current) => (current?.open ? { ...current, open: false } : { open: true, query: '', opening: (current?.opening ?? 0) + 1 }));
  }, []);
  const controls = useMemo<FrameControls>(
    () => ({
      openSearch,
      openScan: () => setScanOpen(true),
      claimScans: (onScan) => {
        claims.current = [...claims.current, onScan];
        return () => {
          claims.current = claims.current.filter((claim) => claim !== onScan);
        };
      },
    }),
    [openSearch],
  );

  /** A scan, from the scanner or «مسح»: to the screen that takes scans, else to search. */
  const deliver = useCallback(
    (scan: ScanEvent) => {
      const claim = claims.current.at(-1);
      if (claim) claim(scan);
      else openSearch(scan.result.value);
    },
    [openSearch],
  );

  // The scanner, anywhere on the page but a text field. Search and «مسح» hear it themselves while open.
  useWedgeScanner(deliver, { enabled: !search?.open && !scanOpen });

  // ⌘K or Ctrl+K, by the key's place, so an Arabic layout (ن) works too.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      if (event.code !== 'KeyK' && event.key.toLowerCase() !== 'k') return;
      event.preventDefault();
      toggleSearch();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleSearch]);

  // Full-screen selling's way out: back to the last screen outside it (adjusted while rendering, as React advises).
  const here = location.pathname + location.search;
  const [lastOutside, setLastOutside] = useState<string | null>(null);
  if (!fullscreen && screen !== null && lastOutside !== here) setLastOutside(here);
  const exitTo = lastOutside ?? fullscreenExitPath(role, access);

  const announcement = useRouteFocus(location.pathname, navigationType);
  // Between two members of the demo, the screens on view are the last one's: they wait, and take no command.
  const transition = useDemoControls()?.transition ?? null;
  const waiting = transition !== null;

  return (
    <FrameControlsContext value={controls}>
      {fullscreen ? (
        <div className="flex min-h-dvh flex-col">
          <DemoBarSlot />
          <main id="main" tabIndex={-1} inert={waiting} aria-busy={waiting || undefined} className={cn('flex-1 outline-none', waitingClasses(waiting))}>
            <PageShell variant="fullscreen" exitTo={exitTo} />
          </main>
        </div>
      ) : (
        <>
          <SkipLink label={t('frame.skipToContent')} />
          <div className="flex min-h-dvh">
            {wide ? <Sidebar /> : null}
            <div className="flex min-w-0 flex-1 flex-col">
              <DemoBarSlot />
              {wide ? null : <TopBar />}
              <main
                id="main"
                tabIndex={-1}
                inert={waiting}
                aria-busy={waiting || undefined}
                className={cn('flex-1 outline-none', wide ? 'pb-12' : 'tab-bar-clearance', waitingClasses(waiting))}
              >
                <div className="mx-auto w-full max-w-page px-4 md:px-6 lg:px-8">
                  <PageShell variant="standard" exitTo={exitTo} />
                </div>
              </main>
            </div>
          </div>
          {wide ? null : (
            <TabBar role={role} onScan={() => setScanOpen(true)} onMore={() => setMoreOpen(true)} moreOpen={moreOpen === true} />
          )}
        </>
      )}
      <Suspense fallback={null}>
        {search === null ? null : (
          <CommandPalette
            key={search.opening}
            open={search.open}
            initialQuery={search.query}
            onOpenChange={(open) => setSearch((current) => (current === null ? null : { ...current, open }))}
          />
        )}
        {scanOpen === null ? null : <ScanSheet open={scanOpen} onOpenChange={setScanOpen} onScan={deliver} />}
        {moreOpen === null || wide || fullscreen ? null : <MoreSheet role={role} open={moreOpen} onOpenChange={setMoreOpen} />}
      </Suspense>
      <p role="status" className="sr-only">
        {announcement}
      </p>
      {transition === null ? null : <TransitionNotice transition={transition} />}
    </FrameControlsContext>
  );
}

/** The screens dimmed while they wait for the next member. */
function waitingClasses(waiting: boolean): string {
  return cn('transition-opacity', waiting && 'opacity-40');
}

/**
 * The demo's toolbar (../demo/demo-bar.tsx), first in the page's column at
 * every size: over the top bar on a phone and a tablet, over the screen from
 * 1024px beside the sidebar, over selling's bar in full-screen selling. In
 * the flow, so it covers nothing: it scrolls away with the page, and the
 * bars below it stay where they stick. Nothing where the session is not the
 * demo's.
 */
function DemoBarSlot() {
  const demo = useDemoControls();
  if (demo === null) return null;
  return (
    // Its height until its chunk is in, so nothing below it moves.
    <Suspense
      fallback={
        <div aria-hidden className="shrink-0 border-b border-line bg-panel safe-area-top">
          <div className="h-12" />
        </div>
      }
    >
      <DemoBar demo={demo} />
    </Suspense>
  );
}

/**
 * What the demo is doing between two members, over the waiting screens: the
 * frame's half of it (the toolbar says it too), read out once.
 */
function TransitionNotice({ transition }: { transition: DemoTransition }) {
  const text = useTransitionText(transition);
  return (
    <div className="pointer-events-none fixed inset-x-0 top-1/3 z-50 flex justify-center px-4" data-slot="demo-transition">
      <p role="status" className="flex items-center gap-2 rounded-full bg-ink px-5 py-3 text-15 font-semibold text-panel shadow-float">
        <Spinner decorative />
        {text}
      </p>
    </div>
  );
}

/**
 * After the member moves to another screen, focus goes to its title, so a
 * screen reader starts there and the keyboard's next Tab is in the screen;
 * the returned text, the screen's name, is read out politely. Not on the
 * first screen: a page that just loaded starts at its top, with the skip link.
 */
function useRouteFocus(pathname: string, navigationType: string): string {
  const [announcement, setAnnouncement] = useState('');
  const settled = useRef(false);
  const lastPath = useRef(pathname);
  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    // Until the member navigates, the start's redirects are part of loading.
    if (!settled.current && navigationType !== 'PUSH') return;
    settled.current = true;
    // A frame later: a sheet or search that led here has let go of focus.
    const frame = requestAnimationFrame(() => {
      const main = document.getElementById('main');
      const title = main?.querySelector('h1');
      if (title) {
        title.setAttribute('tabindex', '-1');
        title.focus();
      } else {
        main?.focus();
      }
      setAnnouncement(title?.textContent ?? '');
    });
    return () => cancelAnimationFrame(frame);
  }, [pathname, navigationType]);
  return announcement;
}

/** The first stop of the keyboard: past the menu, to the screen. */
function SkipLink({ label }: { label: string }) {
  function skip(event: MouseEvent<HTMLAnchorElement>) {
    // Focus moves without a #main in the address.
    event.preventDefault();
    document.getElementById('main')?.focus();
  }
  return (
    <a
      href="#main"
      onClick={skip}
      className="sr-only rounded-12 bg-panel px-4 py-3 text-15 font-semibold text-ink shadow-float focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-60"
    >
      {label}
    </a>
  );
}

/** Signed in, in no shop yet: nothing to navigate to. */
function NoShop() {
  const t = useT();
  const signOut = useFrameSignOut();
  useDocumentTitle(t('frame.noShop.title'));
  return (
    // In the demo, its toolbar too: the way to start over, or to open a shop of one's own.
    <div className="flex min-h-dvh flex-col">
      <DemoBarSlot />
      <main id="main" className="grid flex-1 place-items-center p-6">
        <div className="flex flex-col items-center gap-6">
          <BrandLink lockup />
          <EmptyState
            headingLevel={1}
            icon={<Store />}
            title={t('frame.noShop.title')}
            description={t('frame.noShop.description')}
            action={
              <>
                <LanguageSwitch />
                {signOut === null ? null : <Button onClick={signOut}>{t('nav.signOut')}</Button>}
              </>
            }
          />
        </div>
      </main>
    </div>
  );
}
