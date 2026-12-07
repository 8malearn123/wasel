import { Sparkles, Store, type LucideIcon } from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import {
  Button,
  buttonClasses,
  ConfirmDialog,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  Spinner,
} from '@/design';
import { NAME_MAX } from '@/domain/shop';
import { useT, type Translate } from '@/i18n';
import { cn } from '@/lib/utils';
import type { DemoControls, DemoScenario } from '../session';

/** The scenarios, in the order the toolbar offers them. */
const SCENARIOS: readonly DemoScenario[] = ['standard', 'empty', 'busy'];

type Tools = Pick<DemoControls, 'startOver'>;

/** What is wrong with a shop's name, or null: create_shop needs one, of at most 120 characters. */
function shopNameError(name: string, t: Translate): string | null {
  const trimmed = name.trim();
  if (trimmed === '') return t('demo.start.name.required');
  if (trimmed.length > NAME_MAX) return t('demo.start.name.tooLong');
  return null;
}

/**
 * The demo's welcome (plan M0: «تسجيل ديمو، ثم محل بتجربة، ثم «اليوم»»):
 * what PIXA is in a line, and the two ways in. It shows over the demo the
 * first time this browser opens it, while the database opens behind it, so
 * the wait is spent reading; and again from the toolbar («عن الديمو»).
 *
 * - «جرّب محلًا جاهزًا»: the first time, the ready shop that is opening
 *   already; opened again, the demo starts over with it.
 * - «ابدأ محلك من الصفر»: the shop's name, then the demo starts over empty
 *   (`demo_reset`, scenario `empty`) and creates the visitor's shop
 *   (`create_shop`, with only what it requires: VAT and CR wait for
 *   «الإعدادات ← المحل»), on its 14-day trial, opening in «اليوم».
 *
 * Opened again, either way erases what the visitor did: the note says so,
 * neither is orange, and focus starts on «تراجع» (ConfirmDialog's rule).
 */
export function DemoWelcome({ again, tools, onClose }: { again: boolean; tools: Tools; onClose: () => void }) {
  const t = useT();
  const navigate = useNavigate();
  const [step, setStep] = useState<'ways' | 'name'>('ways');
  const [busy, setBusy] = useState(false);
  const back = useRef<HTMLButtonElement>(null);

  async function ready() {
    // The first time, the ready shop is the one opening already.
    if (!again) return onClose();
    setBusy(true);
    const done = await tools.startOver('standard');
    setBusy(false);
    if (done) onClose();
  }

  async function scratch(name: string) {
    // The visitor's shop opens where its owner starts, «اليوم», wherever the first visit landed. Opened
    // again, the frame on screen goes there itself once the new session is in (../session-root.tsx).
    if (!again) void navigate('/', { replace: true });
    setBusy(true);
    const done = await tools.startOver('empty', { name });
    setBusy(false);
    if (done) onClose();
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        // Nothing to close while the demo starts over: it is under way.
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent showClose={!busy} initialFocus={again ? back : undefined} data-slot="demo-welcome">
        {step === 'ways' ? (
          <>
            <DialogHeader>
              <DialogTitle>{t('demo.welcome.title')}</DialogTitle>
              <DialogDescription>{t('demo.welcome.lead')}</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-3">
              <WayIn
                icon={Store}
                primary={!again}
                label={t('demo.welcome.ready')}
                detail={t('demo.start.scenarios.standard')}
                busy={busy}
                onClick={() => void ready()}
              />
              <WayIn
                icon={Sparkles}
                label={t('demo.welcome.scratch')}
                detail={t('demo.start.scenarios.empty')}
                held={busy}
                onClick={() => setStep('name')}
              />
            </div>
            {again ? (
              <>
                <p className="text-13 text-ink-2">{t('demo.welcome.again')}</p>
                <DialogFooter>
                  <Button ref={back} aria-disabled={busy || undefined} onClick={() => !busy && onClose()}>
                    {t('design.goBack')}
                  </Button>
                </DialogFooter>
              </>
            ) : null}
          </>
        ) : (
          <ShopName busy={busy} onBack={() => setStep('ways')} onSubmit={(name) => void scratch(name)} />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** One way into the demo: a button that names it, and a line on what it opens. */
function WayIn({
  icon: Icon,
  label,
  detail,
  primary = false,
  busy = false,
  held = false,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  detail: string;
  primary?: boolean;
  busy?: boolean;
  held?: boolean;
  onClick: () => void;
}) {
  const labelId = useId();
  const detailId = useId();
  return (
    // Named by its label alone; the line under it is its description.
    <button
      type="button"
      aria-labelledby={labelId}
      aria-describedby={detailId}
      aria-busy={busy || undefined}
      aria-disabled={busy || held || undefined}
      onClick={() => {
        if (!busy && !held) onClick();
      }}
      className={cn(
        buttonClasses({ variant: primary ? 'primary' : 'secondary', size: 'lg' }),
        'h-auto w-full justify-start gap-3 py-3 text-start whitespace-normal',
      )}
    >
      <span className="flex size-6 shrink-0 items-center justify-center">
        {busy ? <Spinner decorative /> : <Icon aria-hidden className="size-6" />}
      </span>
      <span className="flex min-w-0 flex-col gap-1">
        <span id={labelId}>{label}</span>
        <span id={detailId} className={cn('text-13 font-normal', primary ? 'text-on-act' : 'text-ink-2')}>
          {detail}
        </span>
      </span>
    </button>
  );
}

/** From scratch: the shop's name, all create_shop needs from the visitor. */
function ShopName({ busy, onBack, onSubmit }: { busy: boolean; onBack: () => void; onSubmit: (name: string) => void }) {
  const t = useT();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const problem = shopNameError(name, t);
    setError(problem);
    if (problem !== null) {
      input.current?.focus();
      return;
    }
    onSubmit(name.trim());
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{t('demo.welcome.scratch')}</DialogTitle>
        <DialogDescription>{t('demo.start.name.lead')}</DialogDescription>
      </DialogHeader>
      <Field label={t('demo.start.name.label')} hint={t('demo.start.name.hint')} error={error} required>
        <Input ref={input} value={name} autoComplete="organization" onChange={(event) => setName(event.target.value)} autoFocus />
      </Field>
      {busy ? (
        <p role="status" className="flex items-center gap-2 text-13 text-ink-2">
          <Spinner decorative size="sm" />
          {t('demo.start.name.busy')}
        </p>
      ) : null}
      <DialogFooter>
        <Button aria-disabled={busy || undefined} onClick={() => !busy && onBack()}>
          {t('demo.start.back')}
        </Button>
        <Button type="submit" variant="primary" loading={busy}>
          {t('demo.start.scratch.label')}
        </Button>
      </DialogFooter>
    </form>
  );
}

/**
 * «ابدأ الديمو من جديد؟» from the toolbar: what is lost, where it starts
 * from (the ready shop, the visitor's own from scratch, or the shop two
 * months on), and the shop's name from scratch. It cannot be undone: an
 * alert dialog (ConfirmDialog), the action plain and focus on «تراجع».
 */
export function StartOverDialog({ demo, open, onOpenChange }: { demo: Tools; open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const [scenario, setScenario] = useState<DemoScenario>('standard');
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);

  async function startOver() {
    let shop: { name: string } | undefined;
    if (scenario === 'empty') {
      const problem = shopNameError(name, t);
      setNameError(problem);
      if (problem !== null) {
        nameInput.current?.focus();
        // The dialog stays, with the field saying what to fix.
        throw new Error(problem);
      }
      shop = { name: name.trim() };
    }
    // A failure has said what went wrong (a toast); the dialog stays, to try again.
    if (!(await demo.startOver(scenario, shop))) throw new Error('not started');
  }

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      destructive
      title={t('demo.resetConfirm.title')}
      description={t('demo.resetConfirm.description')}
      confirmLabel={t('demo.reset.label')}
      onConfirm={startOver}
    >
      <ScenarioChoice value={scenario} onChange={setScenario} />
      {scenario === 'empty' ? (
        <Field label={t('demo.start.name.label')} hint={t('demo.start.name.hint')} error={nameError} required>
          <Input ref={nameInput} value={name} autoComplete="organization" onChange={(event) => setName(event.target.value)} />
        </Field>
      ) : null}
    </ConfirmDialog>
  );
}

/** The three scenarios as radio cards: the name of each, and what it opens. */
function ScenarioChoice({ value, onChange }: { value: DemoScenario; onChange: (scenario: DemoScenario) => void }) {
  const t = useT();
  const name = useId();
  return (
    <fieldset className="flex flex-col gap-2" data-slot="demo-scenarios">
      <legend className="sr-only">{t('demo.start.choose')}</legend>
      {SCENARIOS.map((scenario) => {
        const checked = scenario === value;
        return (
          <label
            key={scenario}
            className={cn(
              'flex cursor-pointer items-start gap-3 rounded-12 border p-3 transition-colors',
              checked ? 'border-ink bg-surface' : 'border-line hover:border-line-strong',
            )}
          >
            <input
              type="radio"
              name={name}
              value={scenario}
              checked={checked}
              onChange={() => onChange(scenario)}
              className="mt-1 size-5 shrink-0 cursor-pointer accent-ink"
            />
            <span className="flex min-w-0 flex-col gap-1">
              <span className="text-15 font-semibold text-ink">{t(`demo.start.${scenario}`)}</span>
              <span className="text-13 text-ink-2">{t(`demo.start.scenarios.${scenario}`)}</span>
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}
