import { useEffect, useState, useSyncExternalStore, type FormEvent } from 'react';
import {
  ActorProvider,
  BackendProvider,
  ClockProvider,
  createPort,
  ShopScopeProvider,
  useErrorText,
  useNow,
  useRpcMutation,
  useRpcQuery,
  type Port,
} from '@/backend';
import {
  DEMO_PERSONAS,
  demoAdapter,
  type DemoAdapter,
  type DemoPersona,
  type DemoStatus,
} from '@/backend/adapters/pglite/client';
import { Button, ErrorState, Field, Input, Money, PageHeader, Spinner, StatGroup, StatTile, StatusBadge } from '@/design';
import type { AddonListing } from '@/domain/access';
import { useFormat, useT } from '@/i18n';
import { LanguageSwitch } from '../language-switch';

/**
 * /v2/dev/demo: the demo's database in this browser (plan 3.4). Boots it,
 * shows get_session and an answer that differs by persona (list_addons: the
 * owner's prices), and runs a command of each kind: one that changes the
 * shop, a persona switch, the clock, and starting over. The Playwright spec
 * (tests/e2e/demo.spec.ts) drives it, in two tabs too. A lazy route: PGlite
 * stays out of the app's bundle, in the worker's own chunk.
 *
 * It wires the port the way the frame does (src/app/session-root.tsx): the
 * actor the demo acts as, get_session for the active shop, then
 * ShopScopeProvider with that shop and a branch, so every member endpoint
 * below gets them in its envelope. The clock is every persona's, so it sits
 * above the actor.
 */

const PERSONAS = Object.keys(DEMO_PERSONAS) as DemoPersona[];

/** The part of api.get_session this page reads (contracts M0). */
interface Session {
  user: { id: string; name: string };
  active: {
    shop_id: string;
    shop_mode: 'full' | 'read_only';
    trial_ends_at: string | null;
    branches: { id: string; operable: boolean }[];
  } | null;
}

interface Shop {
  profile: { trade_name: string; version: number };
}

let port: Port | undefined;

function demoPort(adapter: DemoAdapter): Port {
  port ??= createPort(adapter);
  return port;
}

export function DemoPage() {
  const t = useT();
  const adapter = demoAdapter();
  const status = useSyncExternalStore(adapter.onStatus, adapter.status);
  // Here, not in DemoSession: starting over unmounts the session while the database reopens.
  const [done, setDone] = useState<string | null>(null);

  async function startOver() {
    setDone(null);
    try {
      await adapter.reset();
      setDone(t('demo.reset.done'));
    } catch {
      // The status says it could not reopen (demo_unavailable).
    }
  }

  function actAs(persona: DemoPersona) {
    adapter.setPersona(persona);
    setDone(t('demo.switchRole.done'));
  }

  useEffect(() => {
    const previous = document.title;
    document.title = `${t('demo.title')} · PIXA`;
    return () => {
      document.title = previous;
    };
  }, [t]);

  return (
    <main className="mx-auto flex max-w-page flex-col gap-8 px-4 pb-12 sm:px-6">
      <PageHeader title={t('demo.title')} description={t('demo.description')} actions={<LanguageSwitch />} />
      {/* Always mounted: a reset's change must reach the cache while the database reopens. */}
      <BackendProvider port={demoPort(adapter)}>
        {status.state === 'opening' ? <Spinner size="lg" label={t('demo.opening')} /> : null}
        {status.state === 'failed' ? <OpenFailed status={status} /> : null}
        {status.state === 'ready' ? (
          <ClockProvider>
            <ActorProvider actor={status.actor}>
              <DemoSession status={status} onDone={setDone} onActAs={actAs} onStartOver={startOver} />
            </ActorProvider>
          </ClockProvider>
        ) : null}
      </BackendProvider>
      <p role="status" className="text-15 text-ink-2" data-testid="demo-done">
        {done}
      </p>
    </main>
  );
}

function OpenFailed({ status }: { status: DemoStatus }) {
  const t = useT();
  const text = useErrorText(status.error);
  return (
    <ErrorState
      title={text?.message ?? ''}
      fix={text?.hint ?? ''}
      action={<Button onClick={() => window.location.reload()}>{t('actions.retry.label')}</Button>}
    />
  );
}

interface DemoSessionProps {
  status: DemoStatus;
  /** Says what just happened, in the page's status line. */
  onDone: (message: string) => void;
  onActAs: (persona: DemoPersona) => void;
  onStartOver: () => Promise<void>;
}

function DemoSession(props: DemoSessionProps) {
  const session = useRpcQuery<Session>('get_session');
  const active = session.data?.active ?? null;
  // The first branch the member may work in now, as the frame would pick it.
  const branch = active?.branches.find((b) => b.operable) ?? null;
  return (
    <ShopScopeProvider shopId={active?.shop_id ?? null} branchId={branch?.id ?? null}>
      <DemoShop {...props} active={active} sessionError={session.error} />
    </ShopScopeProvider>
  );
}

function DemoShop({
  status,
  onDone,
  onActAs,
  onStartOver,
  active,
  sessionError,
}: DemoSessionProps & { active: Session['active']; sessionError: unknown }) {
  const t = useT();
  const format = useFormat();
  const now = useNow();
  const shop = useRpcQuery<Shop>('get_shop', {}, { enabled: active !== null });
  // Its prices are the owner's alone: null for every other persona.
  const addons = useRpcQuery<{ addons: AddonListing[] }>('list_addons', {}, { enabled: active !== null });
  const repairs = addons.data?.addons.find((addon) => addon.key === 'repairs');
  const price = addons.data === undefined ? 'loading' : (repairs?.price_monthly ?? 'none');
  const rename = useRpcMutation<unknown, { version: number; trade_name: string }>('update_shop_profile', {
    onSuccess: () => onDone(t('actions.save.done')),
  });
  const moveClock = useRpcMutation<unknown, { action: 'advance'; seconds: number }>('demo_set_clock', {
    onSuccess: () => onDone(t('demo.advanceDay.done')),
  });
  const failure = rename.error ?? moveClock.error ?? sessionError ?? shop.error;
  const error = useErrorText(failure);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get('trade_name');
    const name = typeof value === 'string' ? value.trim() : '';
    if (!active || !shop.data || name === '') return;
    rename.mutate({ version: shop.data.profile.version, trade_name: name });
  }

  const trialEnds = active?.trial_ends_at;

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center gap-3">
        <StatusBadge tone="ok" data-testid="demo-ready">
          {status.open?.from === 'snapshot' ? t('demo.fromSnapshot') : t('demo.fromBrowser')}
        </StatusBadge>
        <StatusBadge tone="neutral" data-testid="demo-leader" data-leader={status.leader}>
          {status.leader ? t('demo.thisTabRuns') : t('demo.otherTabRuns')}
        </StatusBadge>
        {active?.shop_mode === 'read_only' ? <StatusBadge tone="wait">{t('demo.readOnly')}</StatusBadge> : null}
      </div>

      <StatGroup columns={4}>
        <StatTile
          label={t('demo.openTime')}
          value={<span data-testid="demo-open-ms">{t('demo.duration', { duration: status.openMs ?? 0 })}</span>}
        />
        <StatTile
          label={t('demo.shop')}
          value={<span data-testid="demo-shop-name">{shop.data?.profile.trade_name ?? '—'}</span>}
        />
        <StatTile
          label={t('demo.role')}
          value={<span data-testid="demo-persona">{t(`roles.${status.persona}`)}</span>}
          detail={
            <span data-testid="demo-addon-price" data-persona={status.persona} data-price={price}>
              {typeof price === 'number' ? (
                <>
                  {t('demo.repairsPrice')} <Money halalas={price} />
                </>
              ) : price === 'none' ? (
                t('demo.noPrices')
              ) : (
                '…'
              )}
            </span>
          }
        />
        <StatTile
          label={t('demo.clock')}
          value={
            <span data-testid="demo-clock" data-now={now.getTime()}>
              {format.dateTime(now)}
            </span>
          }
          detail={trialEnds ? t('demo.trialEnds', { when: format.relative(trialEnds, now) }) : undefined}
        />
      </StatGroup>

      {/*
        Only once the shop has loaded: before, a save would have nothing to
        send, and the field would start over (its key) under what was typed.
      */}
      {shop.data ? (
        <form className="flex flex-wrap items-end gap-3" onSubmit={submit}>
          <Field label={t('demo.shopName')} className="min-w-64 flex-1">
            <Input name="trade_name" defaultValue={shop.data.profile.trade_name} key={shop.data.profile.version} />
          </Field>
          <Button type="submit" variant="primary" loading={rename.isPending}>
            {t('actions.save.label')}
          </Button>
        </form>
      ) : null}

      <section className="flex flex-col gap-3" aria-labelledby="demo-personas">
        <h2 id="demo-personas" className="text-17 font-semibold">
          {t('demo.switchRole.label')}
        </h2>
        <div className="flex flex-wrap gap-2">
          {PERSONAS.map((p) => (
            <Button key={p} aria-pressed={status.persona === p} onClick={() => onActAs(p)}>
              {t(`roles.${p}`)}
            </Button>
          ))}
        </div>
      </section>

      <div className="flex flex-wrap gap-3">
        <Button loading={moveClock.isPending} onClick={() => moveClock.mutate({ action: 'advance', seconds: 86_400 })}>
          {t('demo.advanceDay.label')}
        </Button>
        <Button onClick={() => void onStartOver()}>
          {t('demo.reset.label')}
        </Button>
      </div>

      {error ? <ErrorState title={error.message} fix={error.hint ?? ''} headingLevel={3} /> : null}
    </div>
  );
}
