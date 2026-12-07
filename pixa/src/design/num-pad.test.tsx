import { fireEvent, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { renderWithDesign } from '@/test/render';
import { NumPad, type NumPadProps } from './num-pad';

/** A NumPad that keeps its own amount, as a page would. */
function Till({ initial = 0, ...props }: Partial<NumPadProps> & { initial?: number }) {
  const [value, setValue] = useState(initial);
  return <NumPad label="المبلغ المستلم" value={value} onValueChange={setValue} {...props} />;
}

const amount = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'المبلغ المستلم' });
const keypad = () => screen.getByRole('group', { name: 'لوحة الأرقام' });
const tap = (...names: string[]) => {
  for (const name of names) fireEvent.click(within(keypad()).getByRole('button', { name }));
};
const quick = () => within(screen.getByRole('group', { name: 'مبالغ سريعة' })).getAllByRole('button');

describe('NumPad', () => {
  it('types on its keys as a till does: 1, 2, 5, 0 is 12.50', () => {
    renderWithDesign(<Till />);
    expect(amount().value).toBe('0.00');
    tap('1', '2', '5', '0');
    expect(amount().value).toBe('12.50');
  });

  it('has «00», a key that deletes the last digit, and «صفّر»', () => {
    renderWithDesign(<Till />);
    tap('1', '00');
    expect(amount().value).toBe('1.00');
    tap('امسح آخر رقم');
    expect(amount().value).toBe('0.10');
    fireEvent.click(screen.getByRole('button', { name: 'صفّر' }));
    expect(amount().value).toBe('0.00');
  });

  it('types whole riyals in riyals mode', () => {
    renderWithDesign(<Till mode="riyals" />);
    expect(amount().value).toBe('0');
    tap('1', '2', '5', '0');
    expect(amount().value).toBe('1,250');
  });

  it('keeps its keys in a phone’s order in Arabic too: not mirrored', () => {
    renderWithDesign(<Till />);
    expect(keypad().getAttribute('dir')).toBe('ltr');
    const names = within(keypad())
      .getAllByRole('button')
      .map((key) => key.getAttribute('aria-label') ?? key.textContent);
    expect(names).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', 'امسح آخر رقم']);
  });

  it('takes the keyboard: digits, Arabic-Indic ones too, Backspace, and Delete to clear', () => {
    renderWithDesign(<Till />);
    for (const key of ['1', '٢', '5', '0']) fireEvent.keyDown(amount(), { key });
    expect(amount().value).toBe('12.50');
    fireEvent.keyDown(amount(), { key: 'Backspace' });
    expect(amount().value).toBe('1.25');
    fireEvent.keyDown(amount(), { key: 'Delete' });
    expect(amount().value).toBe('0.00');
  });

  it('hears the keyboard on its keys too, and leaves Enter, Escape and shortcuts alone', () => {
    renderWithDesign(<Till />);
    const seven = within(keypad()).getByRole('button', { name: '7' });
    expect(fireEvent.keyDown(seven, { key: '9' })).toBe(false);
    expect(amount().value).toBe('0.09');
    expect(fireEvent.keyDown(seven, { key: 'Enter' })).toBe(true);
    expect(fireEvent.keyDown(amount(), { key: 'Escape' })).toBe(true);
    expect(fireEvent.keyDown(amount(), { key: 'v', metaKey: true })).toBe(true);
    expect(amount().value).toBe('0.09');
  });

  it('replaces a selected amount, as any field does', () => {
    renderWithDesign(<Till initial={1250} />);
    amount().setSelectionRange(0, amount().value.length);
    fireEvent.keyDown(amount(), { key: '7' });
    expect(amount().value).toBe('0.07');
  });

  it('ignores a key that would pass the limit', () => {
    renderWithDesign(<Till max={1000} />);
    tap('1', '0', '0', '0');
    expect(amount().value).toBe('10.00');
    tap('5');
    expect(amount().value).toBe('10.00');
  });

  it('offers the amount due, then the round amounts above it', () => {
    renderWithDesign(<Till due={8725} />);
    const offers = quick();
    expect(offers.map((offer) => offer.textContent)).toEqual([
      'بالضبط87.25ريال',
      '88ريال',
      '90ريال',
      '100ريال',
    ]);
    fireEvent.click(offers[2] as HTMLElement);
    expect(amount().value).toBe('90.00');
    expect(quick().map((offer) => offer.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true', 'false']);
  });

  it('starts a new amount on the first digit after a quick amount', () => {
    renderWithDesign(<Till due={8725} />);
    fireEvent.click(quick()[0] as HTMLElement);
    tap('5');
    expect(amount().value).toBe('0.05');
  });

  it('takes the amounts it is given to offer', () => {
    renderWithDesign(<Till quickAmounts={[5000, 10000]} />);
    expect(quick().map((offer) => offer.textContent)).toEqual(['50ريال', '100ريال']);
  });

  it('takes a pasted amount, and ignores what is not one', () => {
    renderWithDesign(<Till />);
    fireEvent.paste(amount(), { clipboardData: { getData: () => '1,234.50' } });
    expect(amount().value).toBe('1,234.50');
    fireEvent.paste(amount(), { clipboardData: { getData: () => 'IMEI 35' } });
    expect(amount().value).toBe('1,234.50');
  });

  it('tells a screen reader the amount after a tap, and the currency with the field', () => {
    renderWithDesign(<Till />);
    tap('5');
    expect(screen.getByText('0.05 ريال').getAttribute('aria-live')).toBe('polite');
    const described = amount().getAttribute('aria-describedby') ?? '';
    expect(described.split(' ').map((id) => document.getElementById(id)?.textContent)).toContain('ريال');
  });

  it('submits the amount in halalas with a form', () => {
    const { container } = renderWithDesign(<Till name="cash" initial={8725} />);
    expect(container.querySelector<HTMLInputElement>('input[type="hidden"][name="cash"]')?.value).toBe('8725');
  });

  it('shows its error like any field', () => {
    renderWithDesign(<Till error="المبلغ أقل من المستحق." />);
    expect(amount().getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('المبلغ أقل من المستحق.')).toBeDefined();
  });
});
