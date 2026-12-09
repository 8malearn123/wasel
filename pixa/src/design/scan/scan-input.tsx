import { ScanBarcode } from 'lucide-react';
import { useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Field } from '../field';
import { Input, type InputProps } from '../input';
import { useDesignStrings } from '../strings';
import { classifyScan, type ScanEvent, type ScanSource } from './classify';
import { createWedgeDetector, type WedgeOptions } from './wedge';

export interface ScanInputProps extends Omit<InputProps, 'size' | 'value' | 'defaultValue' | 'onChange' | 'children'> {
  /** What the field is for: «امسح أو ابحث». */
  label: ReactNode;
  /** Read by screen readers only, when the icon and the placeholder say it. */
  hideLabel?: boolean;
  hint?: ReactNode;
  /**
   * A scan, or a code typed and ended with Enter: classified (IMEI, barcode,
   * text) and from its source. Fifteen digits that are not an IMEI never
   * reach it: the field says what to check instead.
   */
  onScan: (scan: ScanEvent) => void;
  /** Empties the field after each scan, ready for the next. True by default. */
  clearOnScan?: boolean;
  /**
   * The text in the field, for a screen that searches as one types (selling).
   * With it the field is controlled: `onValueChange` hears every change,
   * the emptying after a scan included, and the scan is heard after it, so
   * `onScan` may put the text back.
   */
  value?: string;
  onValueChange?: (value: string) => void;
  /** A button at the field's end: the camera reader, when it comes. */
  action?: ReactNode;
  /** The scanner's thresholds (./wedge.ts). */
  scanner?: WedgeOptions;
}

/**
 * The field a scanner types into: at the top of «البيع», on «الاستلام», in
 * the search. A scanner's burst is rebuilt from the keys' codes, so an Arabic
 * layout does not turn it into Arabic letters, and digits come out in ASCII.
 * Typing works as in any field, ended by Enter.
 */
export function ScanInput({
  label,
  hideLabel,
  hint,
  onScan,
  clearOnScan = true,
  value,
  onValueChange,
  action,
  scanner,
  id,
  className,
  onKeyDown,
  ...props
}: ScanInputProps) {
  const strings = useDesignStrings();
  const [ownText, setOwnText] = useState('');
  const text = value ?? ownText;
  const [invalid, setInvalid] = useState(false);
  const { minLength, maxAverageGapMs, maxGapMs, endKeys } = scanner ?? {};
  const ends = endKeys?.join('\n');
  const detector = useMemo(
    () => createWedgeDetector({ minLength, maxAverageGapMs, maxGapMs, endKeys: ends?.split('\n') }),
    [minLength, maxAverageGapMs, maxGapMs, ends],
  );

  function setText(next: string) {
    if (value === undefined) setOwnText(next);
    onValueChange?.(next);
  }

  function submit(raw: string, source: ScanSource) {
    const result = classifyScan(raw);
    if (result.value === '') return;
    if (result.kind === 'imei_invalid') {
      // Kept on screen, as read, so the digits can be checked against the box.
      setText(result.value);
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setText(clearOnScan ? '' : result.value);
    onScan({ result, source });
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const step = detector.push(event.nativeEvent);
    if (step.type === 'scan') {
      // What the scanner meant, from the keys' codes, not what the layout typed. Its end key is the
      // scan's, never the screen's own Enter.
      event.preventDefault();
      submit(step.text, 'scanner');
      return;
    }
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit(text, 'keyboard');
    }
  }

  return (
    <Field
      label={label}
      hideLabel={hideLabel}
      hint={hint}
      error={invalid ? `${strings.scan.imeiInvalid} ${strings.scan.imeiInvalidFix}` : undefined}
      announceError
      id={id}
      className={className}
    >
      <div className="relative">
        <ScanBarcode aria-hidden className="pointer-events-none absolute start-4 top-1/2 size-5 -translate-y-1/2 text-ink-2" />
        <Input
          {...props}
          size="lg"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setInvalid(false);
          }}
          onKeyDown={handleKeyDown}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="search"
          className={cn('ps-12', action ? 'pe-12' : undefined)}
        />
        {action ? <div className="absolute inset-y-0 end-1 flex items-center">{action}</div> : null}
      </div>
    </Field>
  );
}
