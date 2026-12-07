import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useShopToday } from './clock';
import { NowProvider } from './now-provider';

afterEach(() => {
  vi.useRealTimers();
});

function clock(now: number | Date) {
  return function Clock({ children }: { children: ReactNode }) {
    return <NowProvider now={now}>{children}</NowProvider>;
  };
}

describe('useShopToday', () => {
  it('takes the day of the trusted clock, in the shop’s time zone, not the device’s clock', () => {
    vi.useFakeTimers({ now: Date.parse('2026-11-30T09:00:00Z') });
    // 21:30 UTC is 00:30 the next day in Riyadh.
    const { result } = renderHook(() => useShopToday(), { wrapper: clock(Date.parse('2026-12-05T21:30:00Z')) });
    expect(result.current).toBe('2026-12-06');
  });

  it('follows the clock past midnight', () => {
    let now = new Date('2026-12-05T20:59:00Z');
    const { result, rerender } = renderHook(() => useShopToday(), {
      wrapper: ({ children }: { children: ReactNode }) => <NowProvider now={now}>{children}</NowProvider>,
    });
    expect(result.current).toBe('2026-12-05');
    now = new Date('2026-12-05T21:01:00Z');
    rerender();
    expect(result.current).toBe('2026-12-06');
  });

  it('prefers the day it is given', () => {
    const { result } = renderHook(() => useShopToday('2026-01-15'), { wrapper: clock(Date.parse('2026-12-05T21:30:00Z')) });
    expect(result.current).toBe('2026-01-15');
  });

  it('falls back to the device’s clock, read once when it mounts', () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-06T08:00:00Z') });
    const { result, rerender } = renderHook(() => useShopToday());
    expect(result.current).toBe('2026-12-06');
    vi.setSystemTime(Date.parse('2026-12-08T08:00:00Z'));
    rerender();
    expect(result.current).toBe('2026-12-06');
  });
});
