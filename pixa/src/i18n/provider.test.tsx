import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useI18n } from './context';
import { I18nProvider } from './provider';
import { getLanguage, restoreLanguage, setLanguage } from './store';

function Probe() {
  const { direction, t, format } = useI18n();
  return (
    <p data-testid="probe" data-direction={direction}>
      {t('nav.inventory')} {format.time('2026-12-07T18:05:00Z')}
    </p>
  );
}

function renderProbe(timeZone?: string) {
  return render(
    <I18nProvider timeZone={timeZone}>
      <Probe />
    </I18nProvider>,
  );
}

const html = document.documentElement;

afterEach(async () => {
  vi.restoreAllMocks();
  await act(() => setLanguage('ar'));
  localStorage.clear();
});

describe('I18nProvider', () => {
  it('starts in Arabic, right to left', async () => {
    await restoreLanguage();
    renderProbe();
    expect(screen.getByTestId('probe').textContent).toBe('المخزون 9:05 م');
    expect(screen.getByTestId('probe').dataset.direction).toBe('rtl');
    expect([html.lang, html.dir]).toEqual(['ar', 'rtl']);
  });

  it('switches to English and back: the words, <html lang> and dir', async () => {
    renderProbe();

    await act(() => setLanguage('en'));
    expect(screen.getByTestId('probe').textContent).toBe('Inventory 9:05 PM');
    expect(screen.getByTestId('probe').dataset.direction).toBe('ltr');
    expect([html.lang, html.dir]).toEqual(['en', 'ltr']);

    await act(() => setLanguage('ar'));
    expect(screen.getByTestId('probe').textContent).toBe('المخزون 9:05 م');
    expect([html.lang, html.dir]).toEqual(['ar', 'rtl']);
  });

  it('remembers the choice as pixa2:lang, and restores it on the next visit', async () => {
    await act(() => setLanguage('en'));
    expect(localStorage.getItem('pixa2:lang')).toBe('en');

    await act(() => setLanguage('ar'));
    localStorage.setItem('pixa2:lang', 'en');
    await expect(restoreLanguage()).resolves.toBe('en');
    expect([html.lang, html.dir]).toEqual(['en', 'ltr']);
  });

  it('ignores a stored language it does not know', async () => {
    localStorage.setItem('pixa2:lang', 'fr');
    await expect(restoreLanguage()).resolves.toBe('ar');
  });

  it('follows a language picked in another tab', async () => {
    renderProbe();
    localStorage.setItem('pixa2:lang', 'en');
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'pixa2:lang', newValue: 'en' }));
    });
    expect(await screen.findByText('Inventory 9:05 PM')).toBeDefined();
    expect(getLanguage()).toBe('en');
  });

  it('still switches when the browser blocks storage', async () => {
    const blocked = () => {
      throw new DOMException('Storage is blocked', 'SecurityError');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);

    await expect(restoreLanguage()).resolves.toBe('ar');
    renderProbe();
    await act(() => setLanguage('en'));
    expect(screen.getByTestId('probe').textContent).toBe('Inventory 9:05 PM');
  });

  it('shows times in the shop’s own time zone', () => {
    renderProbe('Asia/Dubai');
    expect(screen.getByTestId('probe').textContent).toBe('المخزون 10:05 م');
  });

  it('is required by useI18n()', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => render(<Probe />)).toThrow(/I18nProvider/);
  });
});
