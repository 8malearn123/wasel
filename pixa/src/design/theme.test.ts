import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { applyThemeChoice, readThemeChoice, setThemeChoice, themeColors, useThemeChoice } from './theme';

const root = document.documentElement;

afterEach(() => {
  localStorage.clear();
  root.removeAttribute('data-theme');
  document.head.innerHTML = '';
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

  it('turns the browser’s own surfaces with the page: the canvas and the toolbar color', () => {
    // index.html's metas.
    document.head.innerHTML = `
      <meta name="color-scheme" content="light dark" />
      <meta name="theme-color" content="${themeColors.light}" media="(prefers-color-scheme: light)" />
      <meta name="theme-color" content="${themeColors.dark}" media="(prefers-color-scheme: dark)" />`;
    const scheme = () => document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')?.content;
    const toolbar = () => [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')].map((meta) => meta.content);

    setThemeChoice('dark');
    expect(scheme()).toBe('dark');
    expect(toolbar()).toEqual([themeColors.dark, themeColors.dark]);

    setThemeChoice('light');
    expect(scheme()).toBe('light');
    expect(toolbar()).toEqual([themeColors.light, themeColors.light]);

    setThemeChoice('system');
    expect(scheme()).toBe('light dark');
    expect(toolbar()).toEqual([themeColors.light, themeColors.dark]);
  });

  it('tells every useThemeChoice when the choice changes', () => {
    const { result } = renderHook(() => useThemeChoice());
    expect(result.current[0]).toBe('system');
    act(() => result.current[1]('dark'));
    expect(result.current[0]).toBe('dark');
    expect(root.getAttribute('data-theme')).toBe('dark');
  });
});
