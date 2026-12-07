import { useEffect, useEffectEvent } from 'react';
import { classifyScan, type ScanEvent } from './classify';
import { createWedgeDetector, type WedgeOptions } from './wedge';

/** Input types that hold no typed text: a scan may arrive while one has focus. */
const NOT_TEXT = new Set(['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit']);

/** The mark of a part that takes typed keys itself, as <NumPad> does: what is typed there is its own. */
const KEYBOARD_ENTRY = 'data-keyboard-entry';

/**
 * Where a person types: a text input, a textarea, a select, editable
 * content, or a part marked `data-keyboard-entry` (a <NumPad>).
 */
export function takesTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.closest(`[${KEYBOARD_ENTRY}]`)) return true;
  if (target instanceof HTMLInputElement) return !NOT_TEXT.has(target.type);
  return target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || target.isContentEditable;
}

export interface WedgeScannerOptions extends WedgeOptions {
  /** Listens only while true: off while a sheet with its own <ScanInput> is open, say. True by default. */
  enabled?: boolean;
}

/**
 * Hears a barcode scanner in keyboard mode anywhere on the page, but in a
 * text field: a fast burst of keys ended by Enter or Tab (./wedge.ts). The
 * end key is kept from the page, so no button is pressed and focus stays,
 * and `onScan` gets what was scanned, classified, from the source
 * `scanner`.
 *
 * Typing in a field, or in a <NumPad>, is left alone: a field that takes
 * scans is a <ScanInput>, which hears them itself. What a scan opens is the caller's
 * to decide; nothing here navigates.
 */
export function useWedgeScanner(onScan: (scan: ScanEvent) => void, options: WedgeScannerOptions = {}): void {
  const { enabled = true, minLength, maxAverageGapMs, maxGapMs, endKeys } = options;
  const report = useEffectEvent((text: string) => onScan({ result: classifyScan(text), source: 'scanner' }));
  // The end keys as one value, so a new array with the same keys does not restart the listener.
  const ends = endKeys?.join('\n');

  useEffect(() => {
    if (!enabled) return;
    const detector = createWedgeDetector({ minLength, maxAverageGapMs, maxGapMs, endKeys: ends?.split('\n') });
    const onKeyDown = (event: KeyboardEvent) => {
      if (takesTyping(event.target)) {
        detector.reset();
        return;
      }
      const step = detector.push(event);
      if (step.type !== 'scan') return;
      // The scanner's Enter or Tab is not the person's: it must not press the focused button or move focus.
      event.preventDefault();
      event.stopPropagation();
      report(step.text);
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [enabled, minLength, maxAverageGapMs, maxGapMs, ends]);
}
