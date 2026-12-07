import { Delete } from 'lucide-react';
import { useId, useState, type ClipboardEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Button } from './button';
import { buttonClasses } from './button-classes';
import { toAsciiDigits } from './digits';
import { Field } from './field';
import { useFieldControl } from './field-context';
import { formatMoney } from './format-money';
import { Money } from './money';
import {
  NUM_PAD_MAX,
  parseAmount,
  pressKey,
  quickAmounts as roundUps,
  type NumPadDigit,
  type NumPadKey,
  type NumPadMode,
} from './num-pad-math';
import { RiyalSign } from './riyal-sign';
import { useDesignStrings } from './strings';

export interface NumPadProps {
  /** The amount, in halalas. */
  value: number;
  onValueChange: (value: number) => void;
  /** What the amount is: «المبلغ المستلم». */
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  /**
   * - `halalas` (default): riyals and halalas, as on a till: digits shift in
   *   from the right, so 1, 2, 5, 0 is 12.50.
   * - `riyals`: whole riyals: 1, 2, 5 is 125.
   */
  mode?: NumPadMode;
  /** The most it takes, in halalas: 100,000 ر.س by default (contracts 1.7). A key that would pass it is ignored. */
  max?: number;
  /** The amount due: offered first («بالضبط»), then the round amounts above it. */
  due?: number;
  /** Amounts to offer instead, in halalas. */
  quickAmounts?: readonly number[];
  /** Submits the amount with a form, in halalas. */
  name?: string;
  id?: string;
  autoFocus?: boolean;
  className?: string;
}

/** The keys, in a phone's and a till's order: not mirrored in Arabic (see the README). */
const KEYS: readonly NumPadKey[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', 'backspace'];

/** The digit a key event types: Arabic-Indic digits too, and the digit row on any layout. */
function digitOf(event: KeyboardEvent): NumPadDigit | null {
  const key = toAsciiDigits(event.key);
  if (/^\d$/.test(key)) return key as NumPadDigit;
  const row = /^Digit(\d)$/.exec(event.code)?.[1];
  return row !== undefined && !event.shiftKey ? (row as NumPadDigit) : null;
}

/** Keeps focus where it is (the amount) when a key is tapped, so no keyboard opens and screen readers stay on the amount. */
function keepFocus(event: MouseEvent) {
  event.preventDefault();
}

/**
 * An amount typed on screen keys (0–9, «00», ⌫) or the keyboard, in integer
 * halalas only, with quick amounts for what a customer is likely to hand
 * over. For cash at the till, a deposit, a counted drawer.
 *
 * The keyboard works wherever focus is in it: digits (Arabic-Indic too),
 * Backspace, and Delete to clear. Enter and Escape are left to the form or
 * sheet around it.
 */
export function NumPad({
  value,
  onValueChange,
  label,
  hint,
  error,
  mode = 'halalas',
  max = NUM_PAD_MAX,
  due,
  quickAmounts,
  name,
  id,
  autoFocus,
  className,
}: NumPadProps) {
  const strings = useDesignStrings();
  // After a quick amount, the next digit starts a new amount rather than add to it.
  const [fresh, setFresh] = useState(false);
  // What a screen reader hears after a tap on a key, whose focus is not on the amount.
  const [spoken, setSpoken] = useState('');
  const offered = quickAmounts ?? (due === undefined ? [] : roundUps(due, 4, max));
  const text = formatMoney(value, mode === 'riyals' ? 'never' : 'always').text;

  function change(next: number, { tapped }: { tapped: boolean }) {
    if (next !== value) onValueChange(next);
    setSpoken(tapped ? `${formatMoney(next, mode === 'riyals' ? 'never' : 'always').text} ${strings.currency}` : '');
  }

  function press(key: NumPadKey, { tapped = false, replace = false } = {}) {
    const typesDigits = key !== 'backspace' && key !== 'clear';
    const from = (fresh || replace) && typesDigits ? 0 : value;
    setFresh(false);
    change(replace && key === 'backspace' ? 0 : pressKey(from, key, mode, max), { tapped });
  }

  function pick(amount: number) {
    setFresh(true);
    change(amount, { tapped: true });
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.ctrlKey || event.metaKey || event.altKey || event.nativeEvent.isComposing) return;
    const digit = digitOf(event);
    const key: NumPadKey | null =
      digit ?? (event.key === 'Backspace' ? 'backspace' : event.key === 'Delete' ? 'clear' : null);
    if (key === null) return;
    event.preventDefault();
    // A selected amount is replaced, as in any field: select all, then type.
    const field = event.target instanceof HTMLInputElement ? event.target : null;
    const replace = field !== null && field.value !== '' && field.selectionStart === 0 && field.selectionEnd === field.value.length;
    press(key, { replace });
  }

  function onPaste(event: ClipboardEvent<HTMLInputElement>) {
    event.preventDefault();
    const amount = parseAmount(event.clipboardData.getData('text'), mode);
    if (amount !== null && amount <= max) {
      setFresh(false);
      change(amount, { tapped: false });
    }
  }

  return (
    // data-keyboard-entry: its keys type digits here, so a scanner's burst is not caught on the page (useWedgeScanner).
    <div onKeyDown={onKeyDown} className={cn('flex flex-col gap-4', className)} data-slot="num-pad" data-keyboard-entry="">
      <Field label={label} hint={hint} error={error} id={id}>
        <AmountDisplay text={text} max={max} mode={mode} autoFocus={autoFocus} onPaste={onPaste} onAmount={(amount) => change(amount, { tapped: false })} />
      </Field>

      {offered.length > 0 ? (
        <div role="group" aria-label={strings.numPad.quickAmounts} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {offered.map((amount, index) => (
            <Button
              key={amount}
              size="lg"
              aria-pressed={value === amount}
              onMouseDown={keepFocus}
              onClick={() => pick(amount)}
              className="h-auto min-h-13 flex-col gap-0 py-2 aria-pressed:border-transparent aria-pressed:bg-ink aria-pressed:text-panel"
            >
              {due !== undefined && quickAmounts === undefined && index === 0 ? (
                <span className="text-12 font-medium">{strings.numPad.exact}</span>
              ) : null}
              <Money halalas={amount} />
            </Button>
          ))}
        </div>
      ) : null}

      {/* A keypad reads the same in every language, like a phone's or a calculator's: never mirrored. */}
      <div role="group" aria-label={strings.numPad.keys} dir="ltr" className="grid grid-cols-3 gap-2">
        {KEYS.map((key) =>
          key === 'backspace' ? (
            <button
              key={key}
              type="button"
              aria-label={strings.numPad.backspace}
              onMouseDown={keepFocus}
              onClick={() => press(key, { tapped: true })}
              className={cn(buttonClasses({ size: 'lg' }), 'h-14')}
            >
              <Delete className="size-6" aria-hidden />
            </button>
          ) : (
            <button
              key={key}
              type="button"
              onMouseDown={keepFocus}
              onClick={() => press(key, { tapped: true })}
              className={cn(buttonClasses({ size: 'lg' }), 'h-14 text-20 tabular-nums')}
            >
              {key}
            </button>
          ),
        )}
      </div>
      <Button variant="quiet" block onMouseDown={keepFocus} onClick={() => press('clear', { tapped: true })}>
        {strings.numPad.clear}
      </Button>

      {name ? <input type="hidden" name={name} value={value} /> : null}
      <span className="sr-only" aria-live="polite">
        {spoken}
      </span>
    </div>
  );
}

/**
 * The amount, large, in a field of its own: focusable and labelled like any
 * field, typed into with the keys above, but with no on-screen keyboard of
 * its own (inputMode none). Its Riyal sign follows it as <Money>'s does.
 */
function AmountDisplay({
  text,
  max,
  mode,
  autoFocus,
  onPaste,
  onAmount,
}: {
  text: string;
  max: number;
  mode: NumPadMode;
  autoFocus?: boolean;
  onPaste: (event: ClipboardEvent<HTMLInputElement>) => void;
  onAmount: (amount: number) => void;
}) {
  const strings = useDesignStrings();
  const field = useFieldControl();
  const currencyId = useId();
  return (
    <div className="relative">
      <input
        {...field}
        aria-describedby={[field?.['aria-describedby'], currencyId].filter(Boolean).join(' ')}
        value={text}
        // Keys and paste are handled above; this catches the rest (dictation, a drop) when it is an amount.
        onChange={(event) => {
          const amount = parseAmount(event.target.value, mode);
          if (amount !== null && amount <= max) onAmount(amount);
        }}
        onPaste={onPaste}
        inputMode="none"
        autoComplete="off"
        autoFocus={autoFocus}
        spellCheck={false}
        className="h-16 w-full min-w-0 rounded-12 border border-line-strong bg-panel pe-12 ps-4 text-28 font-semibold text-ink tabular-nums transition-colors aria-invalid:border-bad"
      />
      <span className="pointer-events-none absolute inset-y-0 end-4 flex items-center text-ink">
        <RiyalSign size={22} strokeWidth={2.4} />
        <span id={currencyId} className="sr-only">
          {strings.currency}
        </span>
      </span>
    </div>
  );
}
