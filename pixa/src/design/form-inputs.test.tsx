import { fireEvent, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithDesign } from '@/test/render';
import { amountText, readAmount } from './amount-text';
import { Button } from './button';
import { ChipInput, type ChipInputProps } from './chip-input';
import { Field } from './field';
import { MoneyInput } from './money-input';
import { Notice } from './notice';
import { Panel } from './panel';
import { Select } from './select';

describe('readAmount and amountText', () => {
  it('reads riyals with up to two decimals, in Latin or Arabic digits, with or without separators', () => {
    expect(readAmount('')).toEqual({ kind: 'empty' });
    expect(readAmount('   ')).toEqual({ kind: 'empty' });
    expect(readAmount('3499')).toEqual({ kind: 'amount', halalas: 349900 });
    expect(readAmount(' 3,499.50 ')).toEqual({ kind: 'amount', halalas: 349950 });
    expect(readAmount('٣٤٩٩٫٥')).toEqual({ kind: 'amount', halalas: 349950 });
  });

  it('says what is not an amount, and what is over the limit of one', () => {
    expect(readAmount('12.345')).toEqual({ kind: 'invalid' });
    expect(readAmount('-5')).toEqual({ kind: 'invalid' });
    expect(readAmount('سعر')).toEqual({ kind: 'invalid' });
    expect(readAmount('100000')).toEqual({ kind: 'amount', halalas: 10_000_000 });
    expect(readAmount('100000.01')).toEqual({ kind: 'over', max: 10_000_000 });
    expect(readAmount('50', 1000)).toEqual({ kind: 'over', max: 1000 });
  });

  it('writes an amount for editing as it reads back: whole riyals bare, halalas after a point', () => {
    expect(amountText(349900)).toBe('3499');
    expect(amountText(349950)).toBe('3499.50');
    expect(amountText(5)).toBe('0.05');
    expect(amountText(0)).toBe('0');
    for (const halalas of [1, 99, 100, 123_456, 10_000_000]) {
      expect(readAmount(amountText(halalas))).toEqual({ kind: 'amount', halalas });
    }
  });
});

describe('MoneyInput', () => {
  it('is a decimal field typed left to right, described by its hint and then its currency', () => {
    renderWithDesign(
      <Field label="السعر" hint="يسري على ما يُباع بعد الحفظ.">
        <MoneyInput defaultValue="3499" />
      </Field>,
    );
    const input = screen.getByRole('textbox', { name: 'السعر' });
    expect(input.getAttribute('inputmode')).toBe('decimal');
    expect(input.getAttribute('dir')).toBe('ltr');
    const described = (input.getAttribute('aria-describedby') ?? '').split(' ');
    expect(described.map((id) => document.getElementById(id)?.textContent)).toEqual(['يسري على ما يُباع بعد الحفظ.', 'ريال']);
  });

  it('is marked invalid with its field’s error', () => {
    renderWithDesign(
      <Field label="السعر" error="اكتب السعر.">
        <MoneyInput defaultValue="" />
      </Field>,
    );
    expect(screen.getByRole('textbox', { name: 'السعر' }).getAttribute('aria-invalid')).toBe('true');
  });
});

describe('Select', () => {
  it('is the platform’s own picker, named by its field, invalid with its error', () => {
    renderWithDesign(
      <Field label="التصنيف" error="اختر تصنيفًا.">
        <Select defaultValue="b">
          <option value="a">جوالات</option>
          <option value="b">إكسسوارات</option>
        </Select>
      </Field>,
    );
    const select = screen.getByRole<HTMLSelectElement>('combobox', { name: 'التصنيف' });
    expect(select.value).toBe('b');
    expect(select.getAttribute('aria-invalid')).toBe('true');
    expect(select.className).toContain('h-11');
  });
});

function Chips(props: Partial<ChipInputProps>) {
  const [values, setValues] = useState<string[]>(props.values ? [...props.values] : []);
  return (
    <Field label="الألوان">
      <ChipInput label="الألوان" {...props} values={values} onValuesChange={setValues} />
    </Field>
  );
}

function chips(label = 'الألوان'): string[] {
  const list = screen.queryByRole('list', { name: label });
  return list ? within(list).getAllByRole('listitem').map((item) => item.textContent ?? '') : [];
}

describe('ChipInput', () => {
  it('adds what is typed with Enter, a comma or an Arabic comma, and never the same value twice, whatever its case', () => {
    renderWithDesign(<Chips />);
    const input = screen.getByRole<HTMLInputElement>('textbox', { name: 'الألوان' });
    fireEvent.change(input, { target: { value: 'Black' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.change(input, { target: { value: 'أزرق' } });
    fireEvent.keyDown(input, { key: '،' });
    fireEvent.change(input, { target: { value: 'black' } });
    fireEvent.keyDown(input, { key: ',' });
    expect(chips()).toEqual(['Black', 'أزرق']);
    expect(input.value).toBe('');
  });

  it('adds each value of a list typed or pasted with commas, and «أضف» adds what is typed', () => {
    renderWithDesign(<Chips />);
    const input = screen.getByRole('textbox', { name: 'الألوان' });
    fireEvent.paste(input, { clipboardData: { getData: () => 'أسود، أبيض\nذهبي' } });
    expect(chips()).toEqual(['أسود', 'أبيض', 'ذهبي']);
    fireEvent.change(input, { target: { value: 'بنفسجي، أخضر' } });
    fireEvent.click(screen.getByRole('button', { name: 'أضف' }));
    expect(chips()).toEqual(['أسود', 'أبيض', 'ذهبي', 'بنفسجي', 'أخضر']);
  });

  it('removes a value by its button, or the last with Backspace in the empty field', () => {
    renderWithDesign(<Chips values={['أسود', 'أبيض', 'ذهبي']} />);
    fireEvent.click(screen.getByRole('button', { name: 'احذف «أبيض»' }));
    expect(chips()).toEqual(['أسود', 'ذهبي']);
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'الألوان' }), { key: 'Backspace' });
    expect(chips()).toEqual(['أسود']);
  });

  it('offers its suggestions until they are added', () => {
    renderWithDesign(<Chips label="السعات" suggestions={['128GB', '256GB']} />);
    const offered = screen.getByRole('group', { name: 'اقتراحات السعات' });
    fireEvent.click(within(offered).getByRole('button', { name: '256GB' }));
    expect(chips('السعات')).toEqual(['256GB']);
    expect(within(offered).queryByRole('button', { name: '256GB' })).toBeNull();
  });

  it('keeps a value its normalize refuses in the field, and says so', () => {
    const onRefuse = vi.fn();
    renderWithDesign(<Chips normalize={(value) => (/^\d{8}$/.test(value) ? value : null)} onRefuse={onRefuse} />);
    const input = screen.getByRole<HTMLInputElement>('textbox', { name: 'الألوان' });
    fireEvent.change(input, { target: { value: '35491124, 1234' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(chips()).toEqual(['35491124']);
    expect(input.value).toBe('1234');
    expect(onRefuse).toHaveBeenCalledWith('1234');
  });

  it('stops at its most values', () => {
    renderWithDesign(<Chips max={2} values={['أسود']} />);
    const input = screen.getByRole<HTMLInputElement>('textbox', { name: 'الألوان' });
    fireEvent.change(input, { target: { value: 'أبيض، ذهبي' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(chips()).toEqual(['أسود', 'أبيض']);
    expect(input.disabled).toBe(true);
  });
});

describe('Panel', () => {
  it('is a section named by its heading, with its actions beside it', () => {
    renderWithDesign(
      <Panel title="سيرة الجهاز" actions={<Button>اطبع</Button>}>
        <p>…</p>
      </Panel>,
    );
    const section = screen.getByRole('region', { name: 'سيرة الجهاز' });
    expect(within(section).getByRole('heading', { level: 2, name: 'سيرة الجهاز' })).toBeDefined();
    expect(within(section).getByRole('button', { name: 'اطبع' })).toBeDefined();
  });

  it('takes an h3 inside another section', () => {
    renderWithDesign(<Panel title="المخزون" headingLevel={3} />);
    expect(screen.getByRole('heading', { level: 3, name: 'المخزون' })).toBeDefined();
  });
});

describe('Notice', () => {
  it('says what happened and how to fix it, read out at once when it is an alert', () => {
    renderWithDesign(<Notice tone="bad" alert title="عدّل شخص آخر هذا السجل قبلك." description="حدّث الصفحة وأعد التعديل." />);
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe('عدّل شخص آخر هذا السجل قبلك.حدّث الصفحة وأعد التعديل.');
    expect(alert.getAttribute('data-tone')).toBe('bad');
  });

  it('is not announced when it only informs', () => {
    renderWithDesign(<Notice title="يُصحَّح الرقم في فرع الجهاز." />);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('يُصحَّح الرقم في فرع الجهاز.').closest('[data-slot="notice"]')?.getAttribute('data-tone')).toBe('neutral');
  });
});
