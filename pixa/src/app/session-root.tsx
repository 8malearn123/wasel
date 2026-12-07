import { useQueryClient } from '@tanstack/react-query';
import { Fragment, lazy, Suspense, useLayoutEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import {
  ActorProvider,
  BackendProvider,
  ClockProvider,
  createPort,
  PixaError,
  rpcKey,
  ShopScopeProvider,
  useActor,
  useClockQuery,
  useErrorText,
  useRpcQuery,
  type Port,
} from '@/backend';
import { DEMO_PERSONAS } from '@/backend/adapters/pglite/client';
import { Button, useToast } from '@/design';
import type { SessionOutput } from '@/domain/session';
import { useT } from '@/i18n';
import { local } from '@/lib/storage';
import { BootFailed, BootScreen } from './frame/boot-screen';
import {
  DemoControlsContext,
  FrameSessionContext,
  useActiveBranch,
  useFrameSession,
  type DemoControls,
  type DemoPersona,
  type DemoScenario,
  type DemoTransition,
} from './session';
import { sessionAdapter, type SessionAdapter, type SessionStatus } from './session-adapter';

/*
 * The frame's session (./session.ts), wired to the backend port as
 * src/backend/README.md sets it up. A lazy module, loaded with the frame:
 * the demo's adapter starts the database worker, so it never loads with
 * the entry chunk (npm run check:bundle). From the top:
 *
 * - <BackendProvider>, always, so starting over reaches the cache while the
 *   database reopens;
 * - the boot screen while the database opens the first time, or why it
 *   could not (demo_unavailable), with «أعد التحميل»;
 * - the demo's welcome, the first time this browser opens it, over the boot
 *   screen while the database opens (./demo/demo-start.tsx);
 * - <ActorProvider> with who the demo acts as now, whose `get_session` and
 *   clock are asked for, the boot screen until they are in;
 * - <ActorProvider> again, with the actor of the session on screen: the
 *   frame's answers are all theirs (src/backend/README.md, «The actor»);
 * - <ClockProvider>, the database's clock (D25);
 * - <ShopScopeProvider> with the shop and the member's branch, only one that
 *   takes commands;
 * - the frame, with the demo's tools (its toolbar, ./demo/demo-bar.tsx),
 *   which open where the member now starts once their session is in.
 */

/** The demo's personas, in the order it shows them. */
const PERSONAS = Object.keys(DEMO_PERSONAS) as DemoPersona[];

/** The welcome shows once per browser (localStorage `pixa2:demo:welcomed`), until it is answered or closed. */
export const WELCOMED_KEY = 'demo:welcomed';

// The welcome loads apart, the first time it opens: a returning visitor never needs it.
const DemoWelcome = lazy(async () => ({ default: (await import('./demo/demo-start')).DemoWelcome }));

const ports = new WeakMap<SessionAdapter, Port>();

/** One port per adapter, for the life of the tab: it listens to the adapter's changes. */
function portOf(adapter: SessionAdapter): Port {
  let port = ports.get(adapter);
  if (port === undefined) {
    port = createPort(adapter);
    ports.set(adapter, port);
  }
  return port;
}

type DemoTools = Pick<DemoControls, 'actAs' | 'startOver' | 'moveClock' | 'openWelcome'>;

interface Demo {
  tools: DemoTools;
  /** The start over under way, from this tab: the frame holds until it is done. */
  startingOver: DemoScenario | null;
  /** The welcome on screen: the first visit's, or opened again from the toolbar. */
  welcome: 'first' | 'again' | null;
  closeWelcome: () => void;
}

/**
 * The demo's tools, on the session's adapter and port: acting as another
 * persona, starting over from a scenario (and, from scratch, creating the
 * visitor's shop), moving the clock, and the welcome.
 */
function useDemo(adapter: SessionAdapter, port: Port): Demo {
  const t = useT();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [startingOver, setStartingOver] = useState<DemoScenario | null>(null);
  const [welcome, setWelcome] = useState<Demo['welcome']>(() =>
    adapter.demo === true && local.get(WELCOMED_KEY) === null ? 'first' : null,
  );

  const tools = useMemo<DemoTools>(() => {
    /** What went wrong, and how to fix it, from the error catalog. */
    const failed = (error: unknown) => {
      const text = PixaError.from(error).describe();
      toast.error(text.message, text.hint ?? undefined);
      return false;
    };
    return {
      actAs: (next) => {
        if (next === adapter.status().persona) return;
        adapter.setPersona(next);
        toast.success(t(`demo.actingAs.${next}`));
      },
      startOver: async (scenario, shop) => {
        setStartingOver(scenario);
        try {
          // The ready shop is the build's snapshot: the fastest way back to it.
          if (scenario === 'standard') await adapter.reset();
          else await port.rpc('demo_reset', { scenario }, { as: null });
          if (shop !== undefined) {
            await port.rpc(
              'create_shop',
              { trade_name: shop.name, vat_registered: false, branch: { name: t('demo.start.branchName') } },
              { as: null },
            );
            // Its session, before the frame takes over: never the empty demo's, which has no shop. The new run's
            // owner's only (another actor's would be refused). Asked as the demo started over, it may still be on
            // its way with the empty demo's answer, which a refetch would wait for: dropped, then asked again.
            const session = { queryKey: rpcKey('get_session', {}, adapter.actor()) };
            await queryClient.cancelQueries(session);
            await queryClient.refetchQueries(session);
          }
          toast.success(shop === undefined ? t(`demo.start.done.${scenario}`) : t('demo.start.scratch.done'));
          return true;
        } catch (error) {
          return failed(error);
        } finally {
          setStartingOver(null);
        }
      },
      moveClock: async (move) => {
        try {
          await port.rpc('demo_set_clock', move === 'now' ? { action: 'reset' } : { action: 'advance', seconds: move.seconds }, { as: null });
          return true;
        } catch (error) {
          return failed(error);
        }
      },
      openWelcome: () => setWelcome('again'),
    };
  }, [adapter, port, queryClient, t, toast]);

  const closeWelcome = useMemo(
    () => () => {
      local.set(WELCOMED_KEY, '1');
      setWelcome(null);
    },
    [],
  );
  return { tools, startingOver, welcome, closeWelcome };
}

export function SessionRoot({ children }: { children: ReactNode }) {
  const t = useT();
  const adapter = sessionAdapter();
  const port = portOf(adapter);
  const status = useSyncExternalStore(adapter.onStatus, adapter.status);
  // Once open, the frame stays while the demo starts over: the database reopens under it, and every answer refreshes.
  const [opened, setOpened] = useState(status.state === 'ready');
  if (!opened && status.state === 'ready') setOpened(true);
  // Why it could not open: demo_unavailable, from the adapter (any other failure reads as internal_error).
  const error = useErrorText(status.state === 'failed' ? (status.error ?? status.state) : null);
  const demo = useDemo(adapter, port);

  let content: ReactNode;
  if (error !== null) {
    content = <BootFailed title={error.message} fix={error.hint ?? ''} action={<ReloadButton label={t('demo.reload')} />} />;
  } else if (!opened) {
    content = <BootScreen />;
  } else {
    content = (
      <ActorProvider actor={status.actor}>
        <SessionGate status={status} demo={demo}>
          {children}
        </SessionGate>
      </ActorProvider>
    );
  }
  return (
    <BackendProvider port={port}>
      {content}
      {demo.welcome === null || error !== null ? null : (
        <Suspense fallback={null}>
          <DemoWelcome again={demo.welcome === 'again'} tools={demo.tools} onClose={demo.closeWelcome} />
        </Suspense>
      )}
    </BackendProvider>
  );
}

function ReloadButton({ label }: { label: string }) {
  return (
    <Button variant="primary" onClick={() => window.location.reload()}>
      {label}
    </Button>
  );
}

/**
 * `api.get_session` (contracts M0), as the demo acts now (<ActorProvider>):
 * the member's shop when they have one, as the database picks it. A member
 * of several shops gets the first of them, asked for by `shop_id`, until the
 * frame has a way to choose (with sign-in, phase 5).
 */
function useSession(): { data: SessionOutput | undefined; error: PixaError | null } {
  const mine = useRpcQuery<SessionOutput>('get_session');
  const first = mine.data?.memberships[0];
  const pick = mine.data != null && mine.data.active == null && mine.data.memberships.length > 1 && first !== undefined;
  const picked = useRpcQuery<SessionOutput>('get_session', { shop_id: first?.shop_id ?? null }, { enabled: pick });
  return pick ? picked : mine;
}

interface Shown {
  /** Whose session it is (null for an adapter without actors), and in which run of the demo. */
  actor: string | null;
  run: number;
  session: SessionOutput;
}

function SessionGate({ status, demo, children }: { status: SessionStatus; demo: Demo; children: ReactNode }) {
  const t = useT();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  // Who the demo acts as now: another persona, or the same once the demo started over, is another actor.
  const actor = useActor();
  const session = useSession();
  // Their clock comes in with their session, so the frame never counts their days by another run's.
  const clock = useClockQuery();
  const error = useErrorText(session.data === undefined ? session.error : null);
  const { startingOver } = demo;

  // The session on screen, and whose it is. The first one opens wherever the member asked for; each refetch
  // takes its place. A new actor's (another persona, here or in another tab, or a start over) changes hands
  // only at '/', so no screen ever shows to someone it is not for: once it is in, the frame goes to '/' with
  // the last session still on screen, and there the new one opens where its member starts, in a frame of its
  // own (selling's way out, an open sheet: nothing of the last member's stays). While this tab starts the demo
  // over, nothing changes hands: from scratch, the empty demo has no shop until create_shop has made it.
  const [shown, setShown] = useState<Shown | null>(null);
  const landed = session.data !== undefined && (clock.data !== undefined || clock.isError) ? session.data : null;
  const holding = startingOver !== null;
  const takesOver = !holding && (shown === null || (shown.actor === actor ? shown.session !== landed : pathname === '/'));
  if (landed !== null && takesOver) setShown({ actor, run: status.run, session: landed });
  const switching = !holding && landed !== null && shown !== null && shown.actor !== actor;
  useLayoutEffect(() => {
    if (switching) void navigate('/');
  }, [switching, navigate]);

  // Until the next member's frame is on screen, the last one's waits, and says what is under way.
  const transition = useMemo<DemoTransition | null>(() => {
    if (startingOver !== null) return { kind: 'start-over', scenario: startingOver };
    if (shown === null || shown.actor === actor) return null;
    return shown.run === status.run ? { kind: 'switch', persona: status.persona } : { kind: 'start-over', scenario: null };
  }, [startingOver, shown, actor, status.run, status.persona]);

  const controls = useMemo<DemoControls>(
    () => ({ ...demo.tools, persona: status.persona, personas: PERSONAS, transition }),
    [demo.tools, status.persona, transition],
  );

  if (error !== null) {
    return <BootFailed title={error.message} fix={error.hint ?? ''} action={<ReloadButton label={t('demo.reload')} />} />;
  }
  if (shown === null) return <BootScreen />;
  return (
    // The frame's answers are its session's actor's, until the next one takes over.
    <ActorProvider actor={shown.actor}>
      <ClockProvider>
        <FrameSessionContext value={shown.session}>
          <BranchScope>
            <DemoControlsContext value={controls}>
              <Fragment key={shown.actor}>{children}</Fragment>
            </DemoControlsContext>
          </BranchScope>
        </FrameSessionContext>
      </ClockProvider>
    </ActorProvider>
  );
}

/**
 * Where every member call runs (contracts 1.2): the active shop, and the
 * branch the member works in, only while it takes commands; the port's
 * envelope carries both (src/backend/README.md, «Scope»).
 */
function BranchScope({ children }: { children: ReactNode }) {
  const session = useFrameSession();
  const { branch } = useActiveBranch();
  return (
    <ShopScopeProvider shopId={session.active?.shop_id ?? null} branchId={branch?.operable ? branch.id : null}>
      {children}
    </ShopScopeProvider>
  );
}
