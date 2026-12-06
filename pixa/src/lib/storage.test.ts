import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createStorage, local, session } from './storage';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe('storage', () => {
  it('always writes under the pixa2: prefix', () => {
    expect(local.set('theme', 'dark')).toBe(true);
    expect(localStorage.getItem('pixa2:theme')).toBe('dark');
    expect(localStorage.getItem('theme')).toBeNull();
    expect(local.get('theme')).toBe('dark');

    local.remove('theme');
    expect(localStorage.getItem('pixa2:theme')).toBeNull();
  });

  it('never lists or clears v1 keys', () => {
    localStorage.setItem('wasel-theme', 'dark');
    local.set('a', '1');
    local.set('b', '2');

    expect(local.keys().sort()).toEqual(['a', 'b']);
    local.clear();
    expect(local.keys()).toEqual([]);
    expect(localStorage.getItem('wasel-theme')).toBe('dark');
  });

  it('keeps localStorage and sessionStorage apart', () => {
    session.set('draft', 'x');
    expect(sessionStorage.getItem('pixa2:draft')).toBe('x');
    expect(local.get('draft')).toBeNull();
  });

  it('returns JSON only when it parses and matches the schema', () => {
    const schema = z.object({ step: z.number() });

    expect(local.setJSON('wizard', { step: 2 })).toBe(true);
    expect(local.getJSON('wizard', schema)).toEqual({ step: 2 });

    localStorage.setItem('pixa2:wizard', '{not json');
    expect(local.getJSON('wizard', schema)).toBeNull();

    local.setJSON('wizard', { step: 'two' });
    expect(local.getJSON('wizard', schema)).toBeNull();

    expect(local.getJSON('missing', schema)).toBeNull();
    expect(local.setJSON('nothing', undefined)).toBe(false);
  });

  it('degrades to no-ops when the browser blocks storage', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    const blocked = createStorage('local');

    expect(blocked.set('x', '1')).toBe(false);
    expect(blocked.get('x')).toBeNull();
    expect(blocked.keys()).toEqual([]);
    expect(() => {
      blocked.remove('x');
      blocked.clear();
    }).not.toThrow();
  });
});
