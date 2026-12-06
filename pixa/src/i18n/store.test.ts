import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadCatalog } from './catalogs';
import { getLanguage, restoreLanguage, setLanguage } from './store';

// The real loader, watched, so a test can make English fail to load once.
vi.mock('./catalogs', { spy: true });

const load = vi.mocked(loadCatalog);
const offline = () => new TypeError('Failed to fetch dynamically imported module');

afterEach(async () => {
  await setLanguage('ar');
  localStorage.clear();
});

describe('the language store', () => {
  it('loads English only when it is picked', async () => {
    load.mockClear();
    await restoreLanguage();
    expect(load).not.toHaveBeenCalledWith('en');
    await setLanguage('en');
    expect(load).toHaveBeenCalledWith('en');
  });

  it('opens in Arabic when English cannot load', async () => {
    localStorage.setItem('pixa2:lang', 'en');
    // As index.html left it before the first paint.
    document.documentElement.lang = 'en';
    document.documentElement.dir = 'ltr';
    load.mockRejectedValueOnce(offline());

    await expect(restoreLanguage()).resolves.toBe('ar');
    expect(getLanguage()).toBe('ar');
    expect(document.documentElement.lang).toBe('ar');
    expect(document.documentElement.dir).toBe('rtl');
  });

  it('changes nothing when a switch cannot load English', async () => {
    load.mockRejectedValueOnce(offline());
    await expect(setLanguage('en')).rejects.toThrow(TypeError);
    expect(getLanguage()).toBe('ar');
    expect(localStorage.getItem('pixa2:lang')).toBeNull();
  });

  it('lets the last of two quick choices win, whichever loads first', async () => {
    await Promise.all([setLanguage('en'), setLanguage('ar')]);
    expect(getLanguage()).toBe('ar');
    await Promise.all([setLanguage('ar'), setLanguage('en')]);
    expect(getLanguage()).toBe('en');
    expect(localStorage.getItem('pixa2:lang')).toBe('en');
  });
});
