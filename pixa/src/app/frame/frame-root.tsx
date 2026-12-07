import { Store } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { useLocation, useNavigationType } from 'react-router';
import {
  AccessProvider,
  Button,
  EmptyState,
  NowProvider,
  useAccess,
  useBreakpoint,
  useWedgeScanner,
  type ScanEvent,
} from '@/design';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { LanguageSwitch } from '../language-switch';
import { useFrameAddons, useFrameNow, useFrameSession, useFrameSignOut } from '../session';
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

  return (
    <FrameControlsContext value={controls}>
      {fullscreen ? (
        <main id="main" tabIndex={-1} className="min-h-dvh outline-none">
          <PageShell variant="fullscreen" exitTo={exitTo} />
        </main>
      ) : (
        <>
          <SkipLink label={t('frame.skipToContent')} />
          <div className="flex min-h-dvh">
            {wide ? <Sidebar /> : null}
            <div className="flex min-w-0 flex-1 flex-col">
              {wide ? null : <TopBar />}
              <main id="main" tabIndex={-1} className={cn('flex-1 outline-none', wide ? 'pb-12' : 'tab-bar-clearance')}>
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
    </FrameControlsContext>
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
    <main id="main" className="grid min-h-dvh place-items-center p-6">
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
  );
}
