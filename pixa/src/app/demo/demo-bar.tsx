import { ChevronDown, CircleHelp, Clock, RotateCcw, UserRound } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { useNow } from '@/backend';
import {
  buttonClasses,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  IconButton,
  Spinner,
  StatusBadge,
  useBreakpoint,
  useToast,
} from '@/design';
import { isSystemRole } from '@/domain/session';
import { useFormat, useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { useFrameSession, useTransitionText, type DemoControls, type DemoTransition } from '../session';
import { clockMoves } from './clock-moves';

// Asked for rarely: its own chunk, the first time.
const StartOverDialog = lazy(async () => ({ default: (await import('./demo-start')).StartOverDialog }));

const trigger = cn(buttonClasses({ variant: 'quiet' }), 'min-w-0 px-3');

/**
 * The demo's toolbar (contracts, «الديمو»): who the visitor is acting as and
 * the switch, the demo's clock and its moves, starting over from a scenario,
 * and the welcome again. One slim row, first in the page's column at every
 * size and in full-screen selling, so a cashier switches without leaving a
 * sale (../frame/frame-root.tsx places it). While the demo switches, it says
 * so in place of its menus, which wait.
 *
 * Its own chunk, loaded only where the session is the demo's
 * (`npm run check:bundle` keeps it out of the first load).
 */
export function DemoBar({ demo }: { demo: DemoControls }) {
  const t = useT();
  const [startOver, setStartOver] = useState<boolean | null>(null);
  const waiting = demo.transition !== null;
  return (
    <div role="region" aria-label={t('demo.bar.label')} data-slot="demo-toolbar" className="shrink-0 border-b border-line bg-panel safe-area-top">
      <div className="mx-auto flex h-12 max-w-page items-center gap-1 px-2 md:px-4 lg:px-6">
        <StatusBadge tone="neutral" className="me-1 hidden sm:inline-flex">
          {t('demo.bar.badge')}
        </StatusBadge>
        {demo.transition === null ? (
          <>
            <PersonaMenu demo={demo} />
            <ClockMenu demo={demo} />
          </>
        ) : (
          <Waiting transition={demo.transition} />
        )}
        <div className="ms-auto flex shrink-0 items-center">
          <IconButton
            variant="quiet"
            icon={<RotateCcw className="size-5" />}
            label={t('demo.reset.label')}
            aria-disabled={waiting || undefined}
            onClick={() => {
              if (!waiting) setStartOver(true);
            }}
          />
          <IconButton
            variant="quiet"
            icon={<CircleHelp className="size-5" />}
            label={t('demo.bar.about')}
            aria-disabled={waiting || undefined}
            onClick={() => {
              if (!waiting) demo.openWelcome();
            }}
          />
        </div>
      </div>
      {startOver === null ? null : (
        <Suspense fallback={null}>
          <StartOverDialog demo={demo} open={startOver} onOpenChange={setStartOver} />
        </Suspense>
      )}
    </div>
  );
}

/** Who the visitor is acting as, and the other four (`demo.tryAs`), the one now ticked. */
function PersonaMenu({ demo }: { demo: DemoControls }) {
  const t = useT();
  const role = demo.persona === null ? t('demo.bar.customRole') : t(`roles.${demo.persona}`);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={trigger} aria-label={t('demo.bar.role', { role })}>
        <UserRound aria-hidden className="size-5 shrink-0" />
        <span className="truncate">{role}</span>
        <ChevronDown aria-hidden className="size-4 shrink-0 text-ink-2" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{t('demo.bar.roleMenu')}</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={demo.persona}
            onValueChange={(persona: unknown) => {
              if (typeof persona === 'string' && isSystemRole(persona)) demo.actAs(persona);
            }}
          >
            {demo.personas.map((persona) => (
              // One choice, then the menu has done its work: the frame opens where that persona starts.
              <DropdownMenuRadioItem key={persona} value={persona} closeOnClick>
                {t(`demo.tryAs.${persona}`)}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * The demo's clock, by the database (useNow), and its moves: so a visitor
 * sees the trial end, its grace period and read-only mode.
 */
function ClockMenu({ demo }: { demo: DemoControls }) {
  const t = useT();
  const format = useFormat();
  const toast = useToast();
  const now = useNow();
  const wide = useBreakpoint('sm');
  const active = useFrameSession().active ?? null;
  const day = format.date(now, { weekday: wide, year: false });
  const moves = clockMoves(now.getTime(), active);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={trigger} aria-label={t('demo.bar.clock', { day })}>
        <Clock aria-hidden className="size-5 shrink-0" />
        <span className="truncate">{day}</span>
        <ChevronDown aria-hidden className="size-4 shrink-0 text-ink-2" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{t('demo.clock')}</DropdownMenuLabel>
          {moves.map((option) => (
            <DropdownMenuItem
              key={option.id}
              onClick={() => {
                void demo.moveClock(option.move).then((done) => {
                  if (done) toast.success(t(`demo.clockMoves.${option.id}.done`));
                });
              }}
            >
              {t(`demo.clockMoves.${option.id}.label`)}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** In place of the menus while the demo switches: what it is doing. The frame reads it out (its notice). */
function Waiting({ transition }: { transition: DemoTransition }) {
  const text = useTransitionText(transition);
  return (
    <p className="flex min-w-0 items-center gap-2 px-3 text-15 font-semibold text-ink" data-slot="demo-toolbar-waiting">
      <Spinner decorative size="sm" />
      <span className="truncate">{text}</span>
    </p>
  );
}
