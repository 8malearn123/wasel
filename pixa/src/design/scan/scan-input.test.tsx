import { fireEvent, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithDesign } from '@/test/render';
import type { ScanEvent } from './classify';
import { ScanInput } from './scan-input';
import { useWedgeScanner, type WedgeScannerOptions } from './use-wedge-scanner';

/** What an Arabic (Mac) layout makes of a scanner's digit keys. */
const arabicDigit = (digit: string) => String.fromCharCode(0x0660 + Number(digit));

/**
 * Fires `text` at `target` as a scanner would, one key every `gapMs`, then
 * the end key; returns whether the end key's default went through. Event
 * times come from Date.now() in jsdom, so the clock is moved key by key.
 */
function scan(target: Element, text: string, { gapMs = 8, arabic = false, end = 'Enter' } = {}): boolean {
  let now = Date.now() + 1_000;
  for (const char of text) {
    vi.setSystemTime(now);
    const code = /\d/.test(char) ? `Digit${char}` : `Key${char.toUpperCase()}`;
    fireEvent.keyDown(target, { key: arabic && /\d/.test(char) ? arabicDigit(char) : char, code, shiftKey: char !== char.toLowerCase() });
    now += gapMs;
  }
  vi.setSystemTime(now);
  return fireEvent.keyDown(target, { key: end, code: end });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('ScanInput', () => {
  const field = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'امسح أو ابحث' });

  it('hears a scanner and rebuilds what it read from the keys, on an Arabic layout too', () => {
    const onScan = vi.fn<(scan: ScanEvent) => void>();
    renderWithDesign(<ScanInput label="امسح أو ابحث" onScan={onScan} />);
    expect(scan(field(), '352093124182253', { arabic: true })).toBe(false);
    expect(onScan).toHaveBeenCalledWith({ result: { kind: 'imei', value: '352093124182253' }, source: 'scanner' });
  });

  it('takes a code typed by hand, ended with Enter', () => {
    const onScan = vi.fn<(scan: ScanEvent) => void>();
    renderWithDesign(<ScanInput label="امسح أو ابحث" onScan={onScan} />);
    fireEvent.change(field(), { target: { value: '4006381333931' } });
    expect(fireEvent.keyDown(field(), { key: 'Enter', code: 'Enter' })).toBe(false);
    expect(onScan).toHaveBeenCalledWith({
      result: { kind: 'barcode', value: '4006381333931', format: 'ean13' },
      source: 'keyboard',
    });
    expect(field().value).toBe('');
  });

  it('says what to check when 15 digits are not an IMEI, and keeps them on screen', () => {
    const onScan = vi.fn<(scan: ScanEvent) => void>();
    renderWithDesign(<ScanInput label="امسح أو ابحث" onScan={onScan} />);
    scan(field(), '352093124182254');
    expect(onScan).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe(
      'رقم IMEI غير صحيح. أحد أرقامه خطأ. قارنه بالرقم على العلبة، أو اطلب ‎*#06#‎ على الجهاز.',
    );
    expect(field().getAttribute('aria-invalid')).toBe('true');
    expect(field().value).toBe('352093124182254');
    fireEvent.change(field(), { target: { value: '35209312418225' } });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps the scan in the field when asked', () => {
    renderWithDesign(<ScanInput label="امسح أو ابحث" onScan={() => undefined} clearOnScan={false} />);
    scan(field(), 'F2LXK10');
    expect(field().value).toBe('F2LXK10');
  });

  it('keeps a scanner’s end key for the scan, before the screen’s own keys', () => {
    // The till pays on Enter in its empty field: a burst's Enter is the scan's, whatever the field holds.
    const onScan = vi.fn<(scan: ScanEvent) => void>();
    const onKeyDown = vi.fn((event: { key: string; preventDefault: () => void }) => {
      if (event.key === 'Enter') event.preventDefault();
    });
    renderWithDesign(<ScanInput label="امسح أو ابحث" onScan={onScan} onKeyDown={onKeyDown} />);
    scan(field(), '4006381333931');
    expect(onScan).toHaveBeenCalledWith({ result: { kind: 'barcode', value: '4006381333931', format: 'ean13' }, source: 'scanner' });
    expect(onKeyDown.mock.calls.some(([event]) => event.key === 'Enter')).toBe(false);
    // Typed by hand, the screen's handler hears Enter first.
    fireEvent.keyDown(field(), { key: 'Enter', code: 'Enter' });
    expect(onKeyDown.mock.calls.some(([event]) => event.key === 'Enter')).toBe(true);
    expect(onScan).toHaveBeenCalledTimes(1);
  });

  it('ignores Enter on an empty field', () => {
    const onScan = vi.fn<(scan: ScanEvent) => void>();
    renderWithDesign(<ScanInput label="امسح أو ابحث" onScan={onScan} />);
    fireEvent.keyDown(field(), { key: 'Enter', code: 'Enter' });
    expect(onScan).not.toHaveBeenCalled();
  });

  it('lets a screen hold the text, to search as one types, and put a scan back', () => {
    function Search({ onScan }: { onScan: (scan: ScanEvent) => void }) {
      const [text, setText] = useState('');
      return (
        <>
          <ScanInput
            label="امسح أو ابحث"
            value={text}
            onValueChange={setText}
            onScan={(event) => {
              onScan(event);
              // Nothing found: the screen keeps what was typed, to correct it.
              if (event.result.kind === 'text') setText(event.result.value);
            }}
          />
          <output>{text}</output>
        </>
      );
    }
    const onScan = vi.fn<(scan: ScanEvent) => void>();
    renderWithDesign(<Search onScan={onScan} />);
    fireEvent.change(field(), { target: { value: 'شاحن' } });
    expect(screen.getByRole('status').textContent).toBe('شاحن');
    fireEvent.keyDown(field(), { key: 'Enter', code: 'Enter' });
    expect(onScan).toHaveBeenCalledWith({ result: { kind: 'text', value: 'شاحن' }, source: 'keyboard' });
    expect(field().value).toBe('شاحن');
    fireEvent.change(field(), { target: { value: '4006381333931' } });
    fireEvent.keyDown(field(), { key: 'Enter', code: 'Enter' });
    expect(field().value).toBe('');
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('can hide its label from sight, not from screen readers', () => {
    renderWithDesign(<ScanInput label="امسح أو ابحث" hideLabel placeholder="امسح الباركود أو الـIMEI" onScan={() => undefined} />);
    expect(screen.getByText('امسح أو ابحث').className).toContain('sr-only');
    expect(field().placeholder).toBe('امسح الباركود أو الـIMEI');
  });
});

function Page({ onScan, ...options }: WedgeScannerOptions & { onScan: (scan: ScanEvent) => void }) {
  useWedgeScanner(onScan, options);
  return (
    <>
      <button type="button">اطبع الإيصال</button>
      <input aria-label="ملاحظة" />
      <div data-keyboard-entry="">
        <button type="button">7</button>
      </div>
    </>
  );
}

describe('useWedgeScanner', () => {
  it('hears a scan anywhere on the page, and keeps its Enter from the page', () => {
    const onScan = vi.fn<(scan: ScanEvent) => void>();
    renderWithDesign(<Page onScan={onScan} />);
    expect(scan(document.body, '4006381333931')).toBe(false);
    expect(onScan).toHaveBeenCalledWith({
      result: { kind: 'barcode', value: '4006381333931', format: 'ean13' },
      source: 'scanner',
    });
  });

  it('keeps the scanner’s Enter from pressing the focused button', () => {
    const onScan = vi.fn<(scan: ScanEvent) => void>();
    renderWithDesign(<Page onScan={onScan} />);
    expect(scan(screen.getByRole('button', { name: 'اطبع الإيصال' }), '352093124182253', { end: 'Tab' })).toBe(false);
    expect(onScan).toHaveBeenCalledOnce();
  });

  it('leaves typing alone: in a text field, in a part that takes keys itself, or too slow for a scanner', () => {
    const onScan = vi.fn<(scan: ScanEvent) => void>();
    renderWithDesign(<Page onScan={onScan} />);
    expect(scan(screen.getByRole('textbox', { name: 'ملاحظة' }), '4006381333931')).toBe(true);
    expect(scan(screen.getByRole('button', { name: '7' }), '4006381333931')).toBe(true);
    expect(scan(document.body, '4006381333931', { gapMs: 150 })).toBe(true);
    expect(onScan).not.toHaveBeenCalled();
  });

  it('listens only while enabled', () => {
    const onScan = vi.fn<(scan: ScanEvent) => void>();
    const { rerender } = renderWithDesign(<Page onScan={onScan} enabled={false} />);
    scan(document.body, '4006381333931');
    expect(onScan).not.toHaveBeenCalled();
    rerender(<Page onScan={onScan} />);
    scan(document.body, '4006381333931');
    expect(onScan).toHaveBeenCalledOnce();
  });

  it('takes its thresholds', () => {
    const onScan = vi.fn<(scan: ScanEvent) => void>();
    renderWithDesign(<Page onScan={onScan} minLength={14} />);
    scan(document.body, '4006381333931');
    expect(onScan).not.toHaveBeenCalled();
    scan(document.body, '352093124182253');
    expect(onScan).toHaveBeenCalledOnce();
  });
});
