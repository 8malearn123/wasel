import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { useDesignStrings } from './strings';

export interface LifeLineEvent {
  /** Stable key: the movement's id. */
  id: string;
  /** One word under its square on the track: «شراء», «فحص». */
  label: string;
  /** The event in the list: «شراء من عميل». */
  title: ReactNode;
  /** When, as shown: «12 نوفمبر». */
  date: ReactNode;
  /** The same date for machines (<time dateTime>), e.g. "2026-11-12". */
  dateTime?: string;
  /**
   * What else there is to know, under the title: where, which document, who,
   * how much. Text runs on in one paragraph; give each line a block of its
   * own (a column of them) to set the lines apart.
   */
  detail?: ReactNode;
}

export interface LifeLineNext {
  /** One word under the hollow square: «بيع». */
  label: string;
  /** The last row of the list: «البيع». */
  title: ReactNode;
  /** «لم يُبع بعد». */
  detail?: ReactNode;
}

export interface LifeLineProps {
  /** What happened to the device, oldest first. */
  events: readonly LifeLineEvent[];
  /** What comes next, drawn hollow: usually the sale. Left out once the device is sold. */
  next?: LifeLineNext;
  className?: string;
}

/**
 * The most squares the track draws. A longer life keeps its first square
 * and its last ones, and the ones between become «+n»: on a phone each step
 * keeps room for its word. The list under it has every event.
 */
const TRACK_MAX = 7;

type TrackStep = { key: string; kind: 'event' | 'next'; label: string } | { key: string; kind: 'gap'; hidden: number };

/** The track's steps: every one, or the first, «+n» and the last ones. */
function trackSteps(events: readonly Pick<LifeLineEvent, 'id' | 'label'>[], next?: Pick<LifeLineNext, 'label'>): TrackStep[] {
  const steps: TrackStep[] = [
    ...events.map((event) => ({ key: event.id, kind: 'event' as const, label: event.label })),
    ...(next ? [{ key: 'next', kind: 'next' as const, label: next.label }] : []),
  ];
  if (steps.length <= TRACK_MAX) return steps;
  const tail = steps.slice(-(TRACK_MAX - 2));
  const first = steps[0];
  return first ? [first, { key: 'gap', kind: 'gap', hidden: steps.length - 1 - tail.length }, ...tail] : tail;
}

/** A logo square: filled for what happened, hollow for what comes next. */
function Pixel({ hollow, size }: { hollow: boolean; size: 'track' | 'list' }) {
  return (
    <span
      className={cn(
        'block shrink-0 rounded-pixel',
        size === 'track' ? 'relative z-1 size-6 ring-3 ring-panel' : 'mt-2 size-2.5',
        hollow ? 'border-2 border-ink-2 bg-panel' : 'bg-ink',
      )}
    />
  );
}

/**
 * «سيرة الجهاز», PIXA's one signature element (direction.md): a track of the
 * logo's squares, one per event and a hollow one for what comes next, then
 * the events as a list. The track only repeats the list, so screen readers
 * skip it and read the list, which ends with the hollow next step. A long
 * life draws its first square, «+n», and its last ones (TRACK_MAX).
 *
 * Sits on a panel: the squares' halo is panel-colored.
 */
export function LifeLine({ events, next, className }: LifeLineProps) {
  const { format } = useDesignStrings();
  const steps = trackSteps(events, next);

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <div aria-hidden data-slot="lifeline-track" className="flex">
        {steps.map((step, index) => (
          <div key={step.key} className="relative flex min-w-0 flex-1 flex-col items-center gap-1">
            {index < steps.length - 1 ? (
              // The line to the next square: from this square's center to the next one's. Dotted over the steps left out.
              <span
                className={cn(
                  'absolute start-1/2 top-3 w-full -translate-y-1/2',
                  step.kind === 'gap' || steps[index + 1]?.kind === 'gap' ? 'border-t-2 border-dotted border-line-strong' : 'h-0.5 bg-line',
                )}
              />
            ) : null}
            {step.kind === 'gap' ? (
              <>
                {/* «+5» in either language, as a count of more is written. */}
                <span
                  dir="ltr"
                  className="relative z-1 flex h-6 items-center rounded-8 bg-panel px-1 text-12 font-medium text-ink-2 tabular-nums"
                >
                  +{format.number(step.hidden)}
                </span>
                {/* An empty line where the squares have their word. */}
                <span className="text-12">&nbsp;</span>
              </>
            ) : (
              <>
                <Pixel hollow={step.kind === 'next'} size="track" />
                <span className="max-w-full truncate text-12 text-ink-2">{step.label}</span>
              </>
            )}
          </div>
        ))}
      </div>

      <ol className="flex flex-col">
        {events.map((event) => (
          <li key={event.id} className="flex gap-3 border-t border-line py-3">
            <Pixel hollow={false} size="list" />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="text-15 font-semibold text-ink">{event.title}</span>
                <time dateTime={event.dateTime} className="shrink-0 text-13 text-ink-2">
                  {event.date}
                </time>
              </div>
              {event.detail ? <div className="text-13 text-ink-2">{event.detail}</div> : null}
            </div>
          </li>
        ))}
        {next ? (
          <li className="flex gap-3 border-t border-line py-3">
            <Pixel hollow size="list" />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="text-15 font-semibold text-ink-2">{next.title}</span>
              {next.detail ? <div className="text-13 text-ink-2">{next.detail}</div> : null}
            </div>
          </li>
        ) : null}
      </ol>
    </div>
  );
}
