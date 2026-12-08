import { fireEvent, render, screen, within } from '@testing-library/react';
import { Plus } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithDesign, testStrings } from '@/test/render';
import { Button, IconButton } from './button';
import { EmptyState } from './empty-state';
import { ErrorState } from './error-state';
import { Field } from './field';
import { Input } from './input';
import { LifeLine } from './life-line';
import { Money } from './money';
import { MoneySurface } from './money-surface';
import { Spinner } from './spinner';

describe('Button', () => {
  it('is a plain button, not a submit button, unless asked', () => {
    renderWithDesign(<Button>احفظ</Button>);
    expect(screen.getByRole('button', { name: 'احفظ' }).getAttribute('type')).toBe('button');
  });

  it('runs its action when clicked', () => {
    const onClick = vi.fn();
    renderWithDesign(<Button onClick={onClick}>احفظ</Button>);
    fireEvent.click(screen.getByRole('button', { name: 'احفظ' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('while loading: keeps its name and focus, says it is busy, and ignores clicks', () => {
    const onClick = vi.fn();
    renderWithDesign(
      <Button loading onClick={onClick} icon={<Plus data-testid="icon" />}>
        احفظ
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'احفظ' });
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.hasAttribute('disabled')).toBe(false);
    expect(screen.queryByTestId('icon')).toBeNull();
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('held (aria-disabled): stays focusable, looks disabled, and ignores clicks', () => {
    const onClick = vi.fn();
    renderWithDesign(
      <Button aria-disabled onClick={onClick}>
        ابدأ البيع
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'ابدأ البيع' });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.getAttribute('aria-busy')).toBeNull();
    expect(button.hasAttribute('disabled')).toBe(false);
    expect(button.className).toContain('aria-disabled:not-aria-busy:opacity-50');
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('meets the 44px touch target, 52px when large', () => {
    renderWithDesign(
      <>
        <Button>عادي</Button>
        <Button size="lg">كبير</Button>
      </>,
    );
    expect(screen.getByRole('button', { name: 'عادي' }).classList).toContain('h-11');
    expect(screen.getByRole('button', { name: 'كبير' }).classList).toContain('h-13');
  });
});

describe('IconButton', () => {
  it('is named by its label, since it shows only an icon', () => {
    renderWithDesign(<IconButton label="المزيد" icon={<Plus />} />);
    const button = screen.getByRole('button', { name: 'المزيد' });
    expect(button.classList).toContain('size-11');
  });
});

describe('Field and Input', () => {
  it('wires the label, hint and error to the input', () => {
    renderWithDesign(
      <Field label="رقم الجوال" hint="10 أرقام تبدأ بـ05" error="رقم الجوال ناقص." required>
        <Input dir="ltr" inputMode="tel" />
      </Field>,
    );
    const input = screen.getByLabelText('رقم الجوال');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.hasAttribute('required')).toBe(true);
    const describedBy = (input.getAttribute('aria-describedby') ?? '').split(' ');
    const descriptions = describedBy.map((id) => document.getElementById(id)?.textContent);
    expect(descriptions).toEqual(['رقم الجوال ناقص.', '10 أرقام تبدأ بـ05']);
  });

  it('is valid and undescribed when it has neither hint nor error', () => {
    renderWithDesign(
      <Field label="الاسم">
        <Input />
      </Field>,
    );
    const input = screen.getByLabelText('الاسم');
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    expect(input.hasAttribute('aria-describedby')).toBe(false);
  });

  it('works on its own, outside a Field', () => {
    render(<Input aria-label="ابحث" />);
    expect(screen.getByRole('textbox', { name: 'ابحث' })).toBeDefined();
  });
});

describe('Money', () => {
  it('shows the amount left to right, with the Riyal sign and its spoken name', () => {
    const { container } = renderWithDesign(<Money halalas={634600} />);
    const money = container.querySelector('.money');
    expect(money?.querySelector('[dir="ltr"]')?.textContent).toBe('6,346');
    expect(money?.querySelector('svg')).not.toBeNull();
    expect(money?.textContent).toBe(`6,346${testStrings.currency}`);
  });

  it('marks a negative amount', () => {
    const { container } = renderWithDesign(<Money halalas={-10000} />);
    const money = container.querySelector<HTMLElement>('.money');
    expect(money?.dataset.negative).toBe('true');
    expect(money?.textContent).toContain('−100');
  });
});

describe('Spinner', () => {
  it('on its own is a status with a name', () => {
    renderWithDesign(<Spinner />);
    expect(screen.getByRole('status').textContent).toBe(testStrings.loading);
  });

  it('inside a busy button is decoration', () => {
    renderWithDesign(<Spinner decorative />);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('needs the DesignProvider for its words', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => render(<Spinner />)).toThrow('DesignProvider');
    vi.restoreAllMocks();
  });
});

describe('LifeLine', () => {
  const events = [
    { id: '1', label: 'شراء', title: 'شراء من عميل', date: '12 نوفمبر', dateTime: '2026-11-12', detail: 'سجّله فهد' },
    { id: '2', label: 'فحص', title: 'فحص', date: '12 نوفمبر', dateTime: '2026-11-12' },
  ];

  it('reads as a list that ends with the next step, and hides the track from screen readers', () => {
    const { container } = renderWithDesign(<LifeLine events={events} next={{ label: 'بيع', title: 'البيع', detail: 'لم يُبع بعد' }} />);
    const items = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual([
      'شراء من عميل12 نوفمبرسجّله فهد',
      'فحص12 نوفمبر',
      'البيعلم يُبع بعد',
    ]);
    expect(container.querySelector('time')?.getAttribute('datetime')).toBe('2026-11-12');
    const track = container.querySelector('[aria-hidden="true"]');
    expect(track?.textContent).toBe('شراءفحصبيع');
  });

  it('draws one square per step: filled for what happened, hollow for what is next', () => {
    const { container } = renderWithDesign(<LifeLine events={events} next={{ label: 'بيع', title: 'البيع' }} />);
    const squares = [...container.querySelectorAll('.rounded-pixel')];
    const hollow = squares.filter((square) => square.classList.contains('border-2'));
    expect(squares).toHaveLength(6); // 3 on the track, 3 in the list
    expect(hollow).toHaveLength(2);
  });

  it('ends at the last event once the device is sold', () => {
    renderWithDesign(<LifeLine events={events} />);
    expect(within(screen.getByRole('list')).getAllByRole('listitem')).toHaveLength(2);
  });

  it('keeps a long life’s track to seven steps: the first, «+n», and the last ones; the list keeps them all', () => {
    const long = Array.from({ length: 10 }, (_, index) => ({
      id: String(index),
      label: `حدث ${index + 1}`,
      title: `الحدث ${index + 1}`,
      date: '1 ديسمبر',
    }));
    const { container } = renderWithDesign(<LifeLine events={long} next={{ label: 'بيع', title: 'البيع' }} />);
    const track = container.querySelector('[data-slot="lifeline-track"]');
    // 11 steps: the first, +5, then events 7 to 10 and the sale.
    expect(track?.children).toHaveLength(7);
    expect(track?.textContent).toBe('حدث 1+5\u00a0حدث 7حدث 8حدث 9حدث 10بيع');
    expect(within(screen.getByRole('list')).getAllByRole('listitem')).toHaveLength(11);
  });
});

describe('EmptyState and ErrorState', () => {
  it('EmptyState says what is missing and offers the way forward', () => {
    render(<EmptyState title="لا فواتير اليوم" description="ستظهر هنا." action={<button type="button">بيع جديد</button>} />);
    expect(screen.getByRole('heading', { level: 2, name: 'لا فواتير اليوم' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'بيع جديد' })).toBeDefined();
  });

  it('ErrorState is announced and always says how to fix it', () => {
    render(<ErrorState headingLevel={3} title="تعذّر تحميل الفواتير" fix="تأكد من الاتصال، ثم أعد المحاولة." />);
    const alert = screen.getByRole('alert');
    expect(within(alert).getByRole('heading', { level: 3, name: 'تعذّر تحميل الفواتير' })).toBeDefined();
    expect(alert.textContent).toContain('أعد المحاولة');
  });
});

describe('MoneySurface', () => {
  it('marks its subtree as a money surface, so money: variants apply inside it', () => {
    const { container } = render(<MoneySurface aria-label="الدرج">٠</MoneySurface>);
    const surface = container.firstElementChild as HTMLElement;
    expect(surface.tagName).toBe('SECTION');
    expect(surface.dataset.surface).toBe('money');
    expect(surface.classList).toContain('bg-navy');
  });
});
