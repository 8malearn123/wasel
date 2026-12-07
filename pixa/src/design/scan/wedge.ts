import { charFromKey, type KeyStroke } from './key-code';

/**
 * A barcode scanner in keyboard mode (a «wedge») types what it read as key
 * presses, far faster than a person, then Enter or Tab. These thresholds tell
 * the two apart.
 */
export interface WedgeOptions {
  /** The fewest characters in a scan; a shorter burst is typing. 6 by default. */
  minLength?: number;
  /**
   * The longest average time between the keys of a scan, the end key
   * included. 50ms by default: a scanner sends a key every 2–30ms, and even a
   * fast typist averages over 80ms.
   */
  maxAverageGapMs?: number;
  /** The longest single pause inside a scan; after a longer one it starts over. 100ms by default. */
  maxGapMs?: number;
  /** The keys (`event.key`) that end a scan. Enter and Tab by default, the scanners' two usual suffixes. */
  endKeys?: readonly string[];
}

export const WEDGE_DEFAULTS: Readonly<Required<WedgeOptions>> = {
  minLength: 6,
  maxAverageGapMs: 50,
  maxGapMs: 100,
  endKeys: ['Enter', 'Tab'],
};

export interface WedgeKey extends KeyStroke {
  /** When the key went down (`event.timeStamp`, in ms): the browser's time, not the handler's. */
  timeStamp: number;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  repeat?: boolean;
  isComposing?: boolean;
}

/**
 * - `char`: one more character of a burst that may be a scan.
 * - `scan`: an end key closed a scan; `text` is rebuilt from the keys' codes.
 * - `none`: the key is not part of a scan.
 */
export type WedgeStep = { type: 'char' } | { type: 'scan'; text: string } | { type: 'none' };

export interface WedgeDetector {
  /** Feeds one keydown. */
  push(key: WedgeKey): WedgeStep;
  /** Forgets the burst so far. */
  reset(): void;
}

/** Keys pressed with a character, not instead of one: a scanner holds Shift for capitals. */
const MODIFIERS = new Set(['Shift', 'CapsLock', 'Control', 'Alt', 'AltGraph', 'Meta']);

export function createWedgeDetector(options: WedgeOptions = {}): WedgeDetector {
  // Option by option: one passed as undefined keeps its default.
  const minLength = options.minLength ?? WEDGE_DEFAULTS.minLength;
  const maxAverageGapMs = options.maxAverageGapMs ?? WEDGE_DEFAULTS.maxAverageGapMs;
  const maxGapMs = options.maxGapMs ?? WEDGE_DEFAULTS.maxGapMs;
  const endKeys = options.endKeys ?? WEDGE_DEFAULTS.endKeys;
  let chars: string[] = [];
  let firstAt = 0;
  let lastAt = 0;
  const reset = () => {
    chars = [];
  };

  return {
    reset,
    push(key) {
      if (MODIFIERS.has(key.key)) return { type: 'char' };
      // A shortcut, a key held down, or an input method at work: a person.
      if (key.ctrlKey || key.metaKey || key.altKey || key.repeat || key.isComposing) {
        reset();
        return { type: 'none' };
      }
      const pause = key.timeStamp - lastAt;
      if (endKeys.includes(key.key)) {
        const text = chars.join('');
        const isScan =
          chars.length >= minLength && pause <= maxGapMs && (key.timeStamp - firstAt) / chars.length <= maxAverageGapMs;
        reset();
        return isScan ? { type: 'scan', text } : { type: 'none' };
      }
      const char = charFromKey(key);
      if (char === null) {
        reset();
        return { type: 'none' };
      }
      if (chars.length === 0 || pause > maxGapMs) {
        chars = [];
        firstAt = key.timeStamp;
      }
      chars.push(char);
      lastAt = key.timeStamp;
      return { type: 'char' };
    },
  };
}
