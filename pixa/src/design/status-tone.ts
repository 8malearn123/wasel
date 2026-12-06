/**
 * The four status tones (direction.md rule 3: status colors only for status,
 * always on their tint):
 * - ok: healthy, in stock, done.
 * - wait: waiting, running low.
 * - bad: error, sold out, refused.
 * - neutral: off, or nothing to flag («غير مفعّلة»).
 */
export const statusTones = ['ok', 'wait', 'bad', 'neutral'] as const;
export type StatusTone = (typeof statusTones)[number];

export const statusToneClasses: Record<StatusTone, string> = {
  ok: 'bg-ok-tint text-ok',
  wait: 'bg-wait-tint text-wait',
  bad: 'bg-bad-tint text-bad',
  neutral: 'bg-surface text-ink-2',
};
