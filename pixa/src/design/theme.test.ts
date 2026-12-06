import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { applyThemeChoice, readThemeChoice, setThemeChoice, useThemeChoice } from './theme';

const root = document.documentElement;

afterEach(() => {
  localStorage.clear();
  root.removeAttribute('data-theme');
});

describe('theme choice', () => {
  it('follows the system until a theme is chosen', () => {
    expect(readThemeChoice()).toBe('system');
    applyThemeChoice(readThemeChoice());
    expect(root.hasAttribute('data-theme')).toBe(false);
  });

  it('sets data-theme on <html> and remembers the choice under v2’s prefix', () => {
    setThemeChoice('dark');
    expect(root.getAttribute('data-theme')).toBe('dark');
    expect(localStorage.getItem('pixa2:theme')).toBe('dark');
    expect(readThemeChoice()).toBe('dark');
  });

  it('forgets the choice when going back to the system', () => {
    setThemeChoice('light');
    setThemeChoice('system');
    expect(root.hasAttribute('data-theme')).toBe(false);
    expect(localStorage.getItem('pixa2:theme')).toBeNull();
  });

  it('ignores a stored value it does not know', () => {
    localStorage.setItem('pixa2:theme', 'sepia');
    expect(readThemeChoice()).toBe('system');
  });

  it('tells every useThemeChoice when the choice changes', () => {
    const { result } = renderHook(() => useThemeChoice());
    expect(result.current[0]).toBe('system');
    act(() => result.current[1]('dark'));
    expect(result.current[0]).toBe('dark');
    expect(root.getAttribute('data-theme')).toBe('dark');
  });
});
