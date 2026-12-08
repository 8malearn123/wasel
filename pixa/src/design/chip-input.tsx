import { Plus, X } from 'lucide-react';
import { useRef, useState, type ClipboardEvent, type HTMLAttributes, type KeyboardEvent } from 'react';
import { cn } from '@/lib/utils';
import { Button, IconButton } from './button';
import { Input } from './input';
import { useDesignStrings } from './strings';

/** What separates values typed or pasted together: a comma (Latin or Arabic), a semicolon (either), a line, a tab. */
const SEPARATORS = /[,\u060C\u061B;\n\t]+/;

export interface ChipInputProps {
  /** The values, in the order they were added. */
  values: readonly string[];
  onValuesChange: (values: string[]) => void;
  /** The values' list, for screen readers: «الألوان». */
  label: string;
  /** Offered with one press each until added: «128GB», «256GB». */
  suggestions?: readonly string[];
  /**
   * Cleans one typed value; it is trimmed first. Null refuses it: the text
   * stays in the field to be fixed, and `onRefuse` hears it.
   */
  normalize?: (value: string) => string | null;
  onRefuse?: (value: string) => void;
  /** The most values it takes; it stops offering more there. */
  max?: number;
  placeholder?: string;
  inputMode?: HTMLAttributes<HTMLInputElement>['inputMode'];
  /** `ltr` for codes typed left to right. */
  dir?: 'ltr' | 'auto';
  className?: string;
}

/** «،», which an Arabic keyboard types. */
const ARABIC_COMMA = '\u060C';

/** Folds case, so «Black» and «black» are one value. */
const sameValue = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'accent' }) === 0;

/**
 * A few short values typed one after another: the colors of a new phone,
 * its storages, its TAC codes. Enter, a comma or «أضف» adds what is typed,
 * and a list pasted with commas or lines adds each. Each value is a chip
 * with its remove button; Backspace in the empty field removes the last.
 * `suggestions` add with one press. A value already there is not added
 * twice, whatever its case.
 *
 * Inside a <Field>, the text field takes the label, hint and error.
 */
export function ChipInput({
  values,
  onValuesChange,
  label,
  suggestions = [],
  normalize,
  onRefuse,
  max,
  placeholder,
  inputMode,
  dir = 'auto',
  className,
}: ChipInputProps) {
  const strings = useDesignStrings();
  const [text, setText] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const full = max !== undefined && values.length >= max;

  /** Adds the pieces it can; returns the first refused, to stay in the field. */
  function add(pieces: readonly string[]): string {
    const next = [...values];
    let refused = '';
    for (const piece of pieces) {
      const trimmed = piece.trim();
      if (trimmed === '') continue;
      const value = normalize ? normalize(trimmed) : trimmed;
      if (value === null) {
        if (refused === '') refused = trimmed;
        onRefuse?.(trimmed);
        continue;
      }
      if (max !== undefined && next.length >= max) break;
      if (!next.some((kept) => sameValue(kept, value))) next.push(value);
    }
    if (next.length !== values.length) onValuesChange(next);
    return refused;
  }

  function commit() {
    setText(add(text.split(SEPARATORS)));
  }

  function remove(value: string) {
    onValuesChange(values.filter((kept) => kept !== value));
    inputRef.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter' || event.key === ',' || event.key === ARABIC_COMMA) {
      event.preventDefault();
      commit();
    } else if (event.key === 'Backspace' && text === '' && values.length > 0) {
      event.preventDefault();
      onValuesChange(values.slice(0, -1));
    }
  }

  function onPaste(event: ClipboardEvent<HTMLInputElement>) {
    const pasted = event.clipboardData.getData('text');
    if (!SEPARATORS.test(pasted)) return;
    event.preventDefault();
    setText(add(`${text}${pasted}`.split(SEPARATORS)));
  }

  const offered = suggestions.filter((suggestion) => !values.some((value) => sameValue(value, suggestion)));

  return (
    <div data-slot="chip-input" className={cn('flex flex-col gap-2', className)}>
      <div className="flex gap-2">
        <Input
          ref={inputRef}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          placeholder={placeholder}
          inputMode={inputMode}
          dir={dir}
          enterKeyHint="enter"
          autoComplete="off"
          disabled={full}
        />
        <Button icon={<Plus />} onClick={commit} disabled={full}>
          {strings.chips.add}
        </Button>
      </div>
      {values.length > 0 ? (
        <ul aria-label={label} className="flex flex-wrap gap-2">
          {values.map((value) => (
            <li key={value} className="flex h-11 items-center rounded-12 bg-surface ps-3 text-15 text-ink">
              <span dir="auto">{value}</span>
              <IconButton label={strings.chips.remove(value)} icon={<X />} onClick={() => remove(value)} />
            </li>
          ))}
        </ul>
      ) : null}
      {offered.length > 0 && !full ? (
        <div role="group" aria-label={strings.chips.suggestions(label)} className="flex flex-wrap gap-2">
          {offered.map((suggestion) => (
            <Button key={suggestion} variant="quiet" icon={<Plus />} onClick={() => add([suggestion])}>
              <span dir="auto">{suggestion}</span>
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
