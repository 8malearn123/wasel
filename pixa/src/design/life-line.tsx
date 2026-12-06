import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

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
  /** One line of detail: who, how much, which ticket. */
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
 * skip it and read the list, which ends with the hollow next step.
 *
 * Sits on a panel: the squares' halo is panel-colored.
 */
export function LifeLine({ events, next, className }: LifeLineProps) {
  const steps = [
    ...events.map((event) => ({ key: event.id, label: event.label, hollow: false })),
    ...(next ? [{ key: 'next', label: next.label, hollow: true }] : []),
  ];

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <div aria-hidden className="flex">
        {steps.map((step, index) => (
          <div key={step.key} className="relative flex min-w-0 flex-1 flex-col items-center gap-1">
            {index < steps.length - 1 ? (
              // The line to the next square: from this square's center to the next one's.
              <span className="absolute start-1/2 top-3 h-0.5 w-full -translate-y-1/2 bg-line" />
            ) : null}
            <Pixel hollow={step.hollow} size="track" />
            <span className="max-w-full truncate text-12 text-ink-2">{step.label}</span>
          </div>
        ))}
      </div>

      <ol className="flex flex-col">
        {events.map((event) => (
          <li key={event.id} className="flex gap-3 border-t border-line py-3">
            <Pixel hollow={false} size="list" />
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-15 font-semibold text-ink">{event.title}</span>
                <time dateTime={event.dateTime} className="shrink-0 text-13 text-ink-2">
                  {event.date}
                </time>
              </div>
              {event.detail ? <p className="text-13 text-ink-2">{event.detail}</p> : null}
            </div>
          </li>
        ))}
        {next ? (
          <li className="flex gap-3 border-t border-line py-3">
            <Pixel hollow size="list" />
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="text-15 font-semibold text-ink-2">{next.title}</span>
              {next.detail ? <p className="text-13 text-ink-2">{next.detail}</p> : null}
            </div>
          </li>
        ) : null}
      </ol>
    </div>
  );
}
