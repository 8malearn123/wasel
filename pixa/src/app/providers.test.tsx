import { useDirection } from '@base-ui/react/direction-provider';
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useDesignStrings } from '@/design';
import { setLanguage } from '@/i18n';
import { AppProviders } from './providers';

function DesignProbe() {
  const strings = useDesignStrings();
  const direction = useDirection();
  return <p data-testid="design">{[direction, strings.close, strings.currency, strings.loading].join(' | ')}</p>;
}

afterEach(async () => {
  await act(() => setLanguage('ar'));
  localStorage.clear();
});

describe('AppProviders', () => {
  it('give the design system its words and direction in the app’s language', async () => {
    render(
      <AppProviders>
        <DesignProbe />
      </AppProviders>,
    );
    expect(screen.getByTestId('design').textContent).toBe('rtl | أغلق | ريال | جارٍ التحميل');

    await act(() => setLanguage('en'));
    expect(screen.getByTestId('design').textContent).toBe('ltr | Close | riyals | Loading');
  });
});
