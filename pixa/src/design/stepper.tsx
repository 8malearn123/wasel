import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useDesignStrings } from './strings';

export interface StepperStep {
  /** Stable key. */
  id: string;
  /** The step in a few words: «بيانات البائع», «الفحص». */
  title: string;
}

export interface StepperProps {
  /** The flow's steps, in order. */
  steps: readonly StepperStep[];
  /** The index of the step on screen (0 for the first). Steps before it are done. */
  current: number;
  /** What the steps are of, for screen readers: «خطوات شراء جهاز من عميل». */
  label: string;
  className?: string;
}

type StepState = 'done' | 'current' | 'upcoming';

function stateOf(index: number, current: number): StepState {
  if (index < current) return 'done';
  return index === current ? 'current' : 'upcoming';
}

/**
 * Where a multi-step flow is: buying a device from a customer, a return, the
 * onboarding. Numbered circles (squares belong to the LifeLine), done steps
 * ticked, the current one ringed, the rest muted, and every step's state in
 * words for screen readers. Steps are not links: the flow's own buttons move
 * between them.
 *
 * On a phone it is one line, «الخطوة 2 من 4», over the current step's title
 * and a thin track. From md it is the full row.
 */
export function Stepper({ steps, current, label, className }: StepperProps) {
  const strings = useDesignStrings();
  const total = steps.length;
  const index = Math.min(Math.max(current, 0), total - 1);
  const words: Record<StepState, string> = {
    done: strings.stepper.done,
    current: strings.stepper.current,
    upcoming: strings.stepper.upcoming,
  };

  return (
    <nav aria-label={label} data-slot="stepper" className={className}>
      {/* Phone: the step's number and title. */}
      <div className="flex flex-col gap-1 md:hidden">
        <p className="text-13 text-ink-2">{strings.stepper.stepOf(index + 1, total)}</p>
        <p aria-current="step" className="text-17 font-semibold">
          {steps[index]?.title}
        </p>
        <div aria-hidden className="mt-1 flex gap-1">
          {steps.map((step, position) => (
            <span
              key={step.id}
              className={cn('h-1 flex-1 rounded-8', position <= index ? 'bg-ink' : 'bg-line-strong/40')}
            />
          ))}
        </div>
      </div>

      {/* From md: every step, in a row. */}
      <ol className="hidden items-center gap-3 md:flex">
        {steps.map((step, position) => {
          const state = stateOf(position, index);
          return (
            <li
              key={step.id}
              data-state={state}
              aria-current={state === 'current' ? 'step' : undefined}
              className="flex min-w-0 flex-1 items-center gap-3 last:flex-none"
            >
              <span
                aria-hidden
                className={cn(
                  'flex size-8 shrink-0 items-center justify-center rounded-full text-13 font-semibold tabular-nums',
                  state === 'done' && 'bg-ink text-panel',
                  state === 'current' && 'border-2 border-ink text-ink',
                  state === 'upcoming' && 'border border-line-strong text-ink-2',
                )}
              >
                {state === 'done' ? <Check size={16} strokeWidth={2.5} /> : position + 1}
              </span>
              <span
                className={cn(
                  'truncate text-15',
                  state === 'current' ? 'font-semibold text-ink' : state === 'done' ? 'text-ink' : 'text-ink-2',
                )}
              >
                <span className="sr-only">{`${strings.stepper.stepOf(position + 1, total)}، `}</span>
                {step.title}
                <span className="sr-only">{`، ${words[state]}`}</span>
              </span>
              {position < total - 1 ? (
                <span aria-hidden className={cn('h-px min-w-4 flex-1', state === 'done' ? 'bg-ink' : 'bg-line-strong/40')} />
              ) : null}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
