import { fireEvent, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { renderWithDesign } from '@/test/render';
import { ChoiceChips } from './choice-chips';

function Tenders({ initial = 'cash' as 'cash' | 'mada' | 'split' }) {
  const [mode, setMode] = useState(initial);
  return (
    <>
      <ChoiceChips
        label="طريقة الدفع"
        value={mode}
        onValueChange={setMode}
        options={[
          { value: 'cash', label: 'نقد' },
          { value: 'mada', label: 'مدى' },
          { value: 'split', label: 'قسّم الدفع', disabled: true },
        ]}
      />
      <output>{mode}</output>
    </>
  );
}

describe('ChoiceChips', () => {
  it('is a named group of radio buttons, one chosen', () => {
    renderWithDesign(<Tenders />);
    expect(screen.getByRole('group', { name: 'طريقة الدفع' })).toBeTruthy();
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'نقد' }).checked).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'مدى' }));
    expect(screen.getByRole('status').textContent).toBe('mada');
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'قسّم الدفع' }).disabled).toBe(true);
  });

  it('draws each chip at least 44px tall', () => {
    renderWithDesign(<Tenders />);
    const chip = screen.getByText('نقد');
    expect(chip.className).toContain('h-11');
  });
});
