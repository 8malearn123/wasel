import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithDesign } from '@/test/render';
import { Button } from './button';
import { ConfirmDialog } from './confirm-dialog';
import { Stepper } from './stepper';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from './ui/sheet';
import { useToast } from './use-toast';

describe('ConfirmDialog', () => {
  function Shift({ onConfirm, destructive = false }: { onConfirm: () => void | Promise<unknown>; destructive?: boolean }) {
    return (
      <ConfirmDialog
        trigger={<Button>أقفل الوردية</Button>}
        title="أقفل وردية فهد؟"
        description="تعدّ الدرج بعد الإقفال، ولا تُفتح الوردية بعده."
        confirmLabel="أقفل الوردية"
        destructive={destructive}
        onConfirm={onConfirm}
      />
    );
  }

  it('is an alert dialog named by its question, described by its consequence', async () => {
    renderWithDesign(<Shift onConfirm={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'أقفل الوردية' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'أقفل وردية فهد؟' });
    expect(dialog.getAttribute('aria-describedby')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'أقفل الوردية' })).toBeDefined();
    expect(within(dialog).getByRole('button', { name: 'تراجع' })).toBeDefined();
  });

  it('starts on the action, or on «تراجع» when the action destroys something', async () => {
    const { unmount } = renderWithDesign(<Shift onConfirm={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'أقفل الوردية' }));
    let dialog = await screen.findByRole('alertdialog');
    await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'أقفل الوردية' })));
    unmount();

    renderWithDesign(<Shift destructive onConfirm={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'أقفل الوردية' }));
    dialog = await screen.findByRole('alertdialog');
    await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'تراجع' })));
    // Destructive is not orange: it is never the next action we push.
    expect(within(dialog).getByRole('button', { name: 'أقفل الوردية' }).className).not.toContain('bg-act');
  });

  it('stays open, and busy, while the action runs; stays open when it fails', async () => {
    let fail: (error: Error) => void = () => undefined;
    const onConfirm = vi.fn(
      () =>
        new Promise<void>((_, reject) => {
          fail = reject;
        }),
    );
    renderWithDesign(<Shift onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole('button', { name: 'أقفل الوردية' }));
    const dialog = await screen.findByRole('alertdialog');
    const confirm = within(dialog).getByRole('button', { name: 'أقفل الوردية' });
    fireEvent.click(confirm);
    expect(confirm.getAttribute('aria-busy')).toBe('true');
    // A second click while busy does nothing.
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await act(async () => {
      fail(new Error('offline'));
      await Promise.resolve();
    });
    expect(screen.getByRole('alertdialog')).toBeDefined();
    expect(confirm.hasAttribute('aria-busy')).toBe(false);
  });

  it('closes once the action is done', async () => {
    renderWithDesign(<Shift onConfirm={() => Promise.resolve()} />);
    fireEvent.click(screen.getByRole('button', { name: 'أقفل الوردية' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'أقفل الوردية' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  });

  it('dims what is under it when asked from a sheet, the sheet included', async () => {
    renderWithDesign(
      <Sheet defaultOpen>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>الوردية</SheetTitle>
          </SheetHeader>
          <Shift destructive onConfirm={() => undefined} />
        </SheetContent>
      </Sheet>,
    );
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'الوردية' })).getByRole('button', { name: 'أقفل الوردية' }));
    await screen.findByRole('alertdialog', { name: 'أقفل وردية فهد؟' });
    expect(document.querySelector('[data-slot="confirm-dialog-backdrop"]')).not.toBeNull();
  });
});

describe('Toast', () => {
  function Saver() {
    const toast = useToast();
    return (
      <>
        <Button onClick={() => toast.success('حُفظ')}>احفظ</Button>
        <Button onClick={() => toast.success('نُقل الجهاز')}>انقل</Button>
        <Button onClick={() => toast.error('تعذّر حفظ المنتج', 'تأكد من الاتصال، ثم احفظ مرة أخرى.')}>خطأ</Button>
      </>
    );
  }

  const visibleToasts = () => [...document.querySelectorAll('[data-slot="toast"]:not([data-limited])')];

  it('says the action is done, in the polite notifications region', async () => {
    renderWithDesign(<Saver />);
    fireEvent.click(screen.getByRole('button', { name: 'احفظ' }));
    const region = screen.getByRole('region', { name: 'الإشعارات' });
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(await within(region).findByText('حُفظ')).toBeDefined();
  });

  it('shows one at a time: a new toast replaces the last', async () => {
    renderWithDesign(<Saver />);
    fireEvent.click(screen.getByRole('button', { name: 'احفظ' }));
    fireEvent.click(screen.getByRole('button', { name: 'انقل' }));
    await screen.findByText('نُقل الجهاز');
    await waitFor(() => expect(visibleToasts()).toHaveLength(1));
    expect(visibleToasts()[0]?.textContent).toContain('نُقل الجهاز');
  });

  it('gives an error its fix, and keeps it until it is closed', () => {
    vi.useFakeTimers();
    try {
      renderWithDesign(<Saver />);
      fireEvent.click(screen.getByRole('button', { name: 'خطأ' }));
      act(() => {
        vi.advanceTimersByTime(60_000);
      });
      expect(screen.getByText('تعذّر حفظ المنتج')).toBeDefined();
      expect(screen.getByText('تأكد من الاتصال، ثم احفظ مرة أخرى.')).toBeDefined();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Stepper', () => {
  const steps = [
    { id: 'seller', title: 'بيانات البائع' },
    { id: 'device', title: 'الجهاز' },
    { id: 'check', title: 'الفحص' },
    { id: 'price', title: 'السعر والدفع' },
  ];

  it('marks the current step and says every step’s state in words', () => {
    renderWithDesign(<Stepper steps={steps} current={1} label="خطوات الشراء" />);
    const nav = screen.getByRole('navigation', { name: 'خطوات الشراء' });
    const items = within(nav).getAllByRole('listitem');
    expect(items.map((item) => item.getAttribute('data-state'))).toEqual(['done', 'current', 'upcoming', 'upcoming']);
    expect(items[1]?.getAttribute('aria-current')).toBe('step');
    expect(items[0]?.textContent).toContain('مكتملة');
    expect(items[2]?.textContent).toContain('لم تبدأ');
  });

  it('has the compact form for phones: «الخطوة 2 من 4» and the title', () => {
    renderWithDesign(<Stepper steps={steps} current={1} label="خطوات الشراء" />);
    expect(screen.getByText('الخطوة 2 من 4')).toBeDefined();
  });
});
