import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusBadge } from './status-badge';
import { statusToneClasses, statusTones, type StatusTone } from './status-tone';
import { contrastPairs } from './tokens';

/** Each tone's text and background roles (direction.md rule 3: status color on its own tint). */
const expected: Record<StatusTone, { fg: string; bg: string }> = {
  ok: { fg: 'ok', bg: 'ok-tint' },
  wait: { fg: 'wait', bg: 'wait-tint' },
  bad: { fg: 'bad', bg: 'bad-tint' },
  neutral: { fg: 'ink-2', bg: 'surface' },
};

describe('StatusBadge', () => {
  it.each(statusTones)('draws the %s tone in its color on its tint', (tone) => {
    render(<StatusBadge tone={tone}>الحالة</StatusBadge>);
    const badge = screen.getByText('الحالة');
    const { fg, bg } = expected[tone];
    expect(badge.dataset.tone).toBe(tone);
    expect(badge.classList).toContain(`text-${fg}`);
    expect(badge.classList).toContain(`bg-${bg}`);
  });

  it.each(statusTones)('uses a measured contrast pair for the %s tone', (tone) => {
    const { fg, bg } = expected[tone];
    expect(contrastPairs.some((pair) => pair.fg === fg && pair.bg === bg && pair.kind === 'text')).toBe(true);
  });

  it('maps every tone and nothing else', () => {
    expect(Object.keys(statusToneClasses).sort()).toEqual([...statusTones].sort());
  });

  it('says the status in words, not only in color', () => {
    render(<StatusBadge tone="bad">نفد</StatusBadge>);
    expect(screen.getByText('نفد').textContent).toBe('نفد');
  });

  it('never grows past 13px, and lets a page adjust it', () => {
    render(
      <StatusBadge tone="ok" className="text-12">
        متوفر
      </StatusBadge>,
    );
    const badge = screen.getByText('متوفر');
    expect(badge.classList).toContain('text-12');
    expect(badge.classList).not.toContain('text-13');
    expect(badge.classList).toContain('text-ok');
  });
});
