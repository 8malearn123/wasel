import { Check, Copy } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { IconButton } from './button';
import { formatImei, imeiDigits } from './format-imei';
import { useDesignStrings } from './strings';
import { useGridCellTabIndex } from './table/grid-cell';

export interface ImeiChipProps {
  /** The IMEI, with or without spaces. Copies as digits only. */
  imei: string;
  /** A small caption above the number, usually «IMEI». */
  label?: ReactNode;
  /** md: inline, 15px digits. lg: a full-width row, 20px digits (the device page). */
  size?: 'md' | 'lg';
  className?: string;
}

type CopyState = 'idle' | 'copied' | 'failed';

/** How long «copied» stays before the copy button comes back. */
const RESET_MS = 2000;

/**
 * An IMEI in its printed groups, left to right inside Arabic text, with a
 * copy button. When the browser refuses the clipboard, it selects the number
 * so it can be copied by hand, and says so.
 */
export function ImeiChip({ imei, label, size = 'md', className }: ImeiChipProps) {
  const strings = useDesignStrings();
  // In a DataTable cell, the copy button is reached with the arrow keys, not Tab.
  const tabIndex = useGridCellTabIndex();
  const [state, setState] = useState<CopyState>('idle');
  const numberRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (state === 'idle') return undefined;
    const timer = window.setTimeout(() => setState('idle'), RESET_MS);
    return () => window.clearTimeout(timer);
  }, [state]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(imeiDigits(imei));
      setState('copied');
    } catch {
      const number = numberRef.current;
      if (number) window.getSelection()?.selectAllChildren(number);
      setState('failed');
    }
  }

  const announcement = state === 'copied' ? strings.copied : state === 'failed' ? strings.copyFailed : '';

  return (
    <div
      className={cn(
        'items-center gap-1 rounded-12 bg-panel ps-3 money:bg-navy-2',
        size === 'lg' ? 'flex w-full justify-between py-1 ps-4' : 'inline-flex',
        className,
      )}
    >
      <span className="flex min-w-0 flex-col">
        {label ? <span className="text-12 text-ink-2 money:text-on-navy-2">{label}</span> : null}
        <span
          className={cn(
            'font-medium text-ink tabular-nums money:text-on-navy',
            size === 'lg' ? 'text-20 leading-heading' : 'text-15',
          )}
        >
          <span ref={numberRef} dir="ltr" className="tracking-digits">
            {formatImei(imei)}
          </span>
        </span>
      </span>
      <IconButton
        label={state === 'copied' ? strings.copied : strings.copy}
        icon={state === 'copied' ? <Check size={20} /> : <Copy size={20} />}
        tabIndex={tabIndex}
        onClick={() => void copy()}
      />
      <span aria-live="polite" className="sr-only">
        {announcement}
      </span>
    </div>
  );
}
