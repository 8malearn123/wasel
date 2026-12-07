import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setLanguage } from '@/i18n';
import { loadCatalog } from '@/i18n/catalogs';
import { LanguageSwitch } from './language-switch';
import { AppProviders } from './providers';

// The real loader, watched, so a test can make English fail to load once.
vi.mock('@/i18n/catalogs', { spy: true });

afterEach(async () => {
  await act(() => setLanguage('ar'));
  localStorage.clear();
});

function renderSwitch() {
  render(
    <AppProviders>
      <LanguageSwitch />
    </AppProviders>,
  );
}

describe('LanguageSwitch', () => {
  it('switches to English, and names the way back in Arabic', async () => {
    renderSwitch();
    fireEvent.click(screen.getByRole('button', { name: 'English' }));
    expect(await screen.findByRole('button', { name: 'العربية' })).toBeDefined();
    expect(document.documentElement.lang).toBe('en');
  });

  it('says what happened, and how to fix it, when English cannot load', async () => {
    vi.mocked(loadCatalog).mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module'));
    renderSwitch();
    fireEvent.click(screen.getByRole('button', { name: 'English' }));

    expect(await screen.findByText('تعذّر تغيير اللغة')).toBeDefined();
    expect(screen.getByText('تأكد من الاتصال، ثم أعد المحاولة.')).toBeDefined();
    // The page stays in Arabic, and the switch can be tried again.
    expect(document.documentElement.lang).toBe('ar');
    expect(screen.getByRole('button', { name: 'English' })).toBeDefined();
  });
});
