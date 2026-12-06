import { describe, expect, it } from 'vitest';
import { cn } from './utils';

describe('cn', () => {
  it('keeps a size and a color that share the text- prefix', () => {
    expect(cn('text-15', 'text-ink')).toBe('text-15 text-ink');
    expect(cn('text-13 text-ink-2', 'text-on-navy')).toBe('text-13 text-on-navy');
  });

  it('lets a later token of the same kind win', () => {
    expect(cn('text-13 text-ink', 'text-17')).toBe('text-ink text-17');
    expect(cn('bg-panel', 'bg-surface')).toBe('bg-surface');
    expect(cn('rounded-12', 'rounded-22')).toBe('rounded-22');
    expect(cn('font-medium', 'font-semibold')).toBe('font-semibold');
    expect(cn('max-w-prose', 'max-w-dialog')).toBe('max-w-dialog');
  });

  it('keeps PIXA’s custom variants apart from the plain class', () => {
    expect(cn('bg-panel money:bg-navy-2', 'bg-surface')).toBe('money:bg-navy-2 bg-surface');
  });

  it('drops falsy values, as clsx does', () => {
    expect(cn('p-4', false, null, undefined, 'gap-2')).toBe('p-4 gap-2');
  });
});
