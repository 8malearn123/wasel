import { isUnitStatus, type UnitStatus } from '@/domain/statuses';
import { ADJUSTMENT_REASONS, isOneOf, type AdjustmentReason, type LifelineEntry } from './types';

/*
 * «سيرة الجهاز» in words: what each event of get_unit's lifeline says, the
 * document it points to, and whether that document opens here (D32: a
 * device's life is the shop's, but a document opens only in the member's
 * own branches). The page draws it with the design system's <LifeLine>.
 */

/** The kinds of event the page names; any other says what the device became. */
export const EVENT_KINDS = [
  'received',
  'updated',
  'imeiCorrected',
  'markedFaulty',
  'cleared',
  'writtenOff',
  'found',
  'sold',
  'other',
] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

const kindsByType: Readonly<Record<string, EventKind>> = {
  received: 'received',
  updated: 'updated',
  imei_corrected: 'imeiCorrected',
  marked_faulty: 'markedFaulty',
  cleared: 'cleared',
  written_off: 'writtenOff',
  found: 'found',
  sold: 'sold',
};

/** The document types that have a page, and where. The rest are shown by their number. */
const documentPaths: Readonly<Record<string, (id: string) => string>> = {
  goods_receipt: (id) => `/inventory/receiving/${encodeURIComponent(id)}`,
};

export const DOCUMENT_TYPES = ['goods_receipt', 'stock_adjustment', 'sale'] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export interface EventDocument {
  type: DocumentType | 'other';
  /** Its number: «GR-000004». */
  no: string;
  /** Its page, when it has one and the member may open it. */
  to: string | null;
  /** In a branch that is not the member's (D32): shown, with why it does not open. */
  otherBranch: boolean;
}

/** One event, as the page tells it. */
export interface EventStory {
  kind: EventKind;
  /** Where it happened. */
  branchId: string;
  /** What the device became, for an event this version does not know. */
  status: UnitStatus | null;
  document: EventDocument | null;
  /** Why stock moved (an adjustment's reason). */
  reason: AdjustmentReason | null;
  /** update_unit's changes. */
  price: { from: number | null; to: number | null } | null;
  grade: { from: string | null; to: string | null } | null;
  /** correct_unit_imei's: the number before and after, and why. */
  number: { before: string; after: string } | null;
  note: string | null;
  /** Who did it. */
  actor: string | null;
  /** What the device cost, at its receipt; null without cost.view. */
  cost: number | null;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

function amountOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** A change { from, to } in update_unit's details, or null when the field did not change. */
function change<T>(details: Record<string, unknown> | null, key: string, read: (value: unknown) => T): { from: T; to: T } | null {
  const entry = record(details?.[key]);
  return entry ? { from: read(entry.from), to: read(entry.to) } : null;
}

/** The number a correction changed: the first IMEI, else the second, else the serial. */
function numberChange(details: Record<string, unknown> | null): { before: string; after: string } | null {
  const before = record(details?.before);
  const after = record(details?.after);
  if (!before || !after) return null;
  for (const key of ['imei1', 'imei2', 'serial_no']) {
    const was = textOrNull(before[key]);
    const now = textOrNull(after[key]);
    if (was !== now) return { before: was ?? '', after: now ?? '' };
  }
  return null;
}

/**
 * What one lifeline event says. `isMine` tells the member's branches: a
 * document elsewhere is named, not linked (D32).
 */
export function eventStory(entry: LifelineEntry, isMine: (branchId: string) => boolean): EventStory {
  const details = record(entry.details);
  const kind = kindsByType[entry.type] ?? 'other';
  let document: EventDocument | null = null;
  if (entry.document && entry.document.no) {
    const type = isOneOf(DOCUMENT_TYPES, entry.document.type) ? entry.document.type : 'other';
    const mine = isMine(entry.branch_id);
    const path = documentPaths[entry.document.type];
    document = {
      type,
      no: entry.document.no,
      to: mine && path ? path(entry.document.id) : null,
      otherBranch: !mine,
    };
  }
  const reason = details?.reason;
  return {
    kind,
    branchId: entry.branch_id,
    status: isUnitStatus(entry.to_status) ? entry.to_status : null,
    document,
    reason: kind !== 'imeiCorrected' && isOneOf(ADJUSTMENT_REASONS, reason) ? reason : null,
    price: kind === 'updated' ? change(details, 'price', amountOrNull) : null,
    grade: kind === 'updated' ? change(details, 'grade', textOrNull) : null,
    number: kind === 'imeiCorrected' ? numberChange(details) : null,
    note: kind === 'imeiCorrected' ? textOrNull(reason) : null,
    actor: textOrNull(entry.actor),
    cost: kind === 'received' ? amountOrNull(entry.cost_delta) : null,
  };
}

/** Whether the lifeline ends with the hollow «بيع»: the device is the shop's to sell. */
export function awaitsSale(status: UnitStatus): boolean {
  return status === 'in_stock' || status === 'reserved';
}

/** Whether the device was ever sold: its IMEI is then never corrected (D33). */
export function everSold(lifeline: readonly LifelineEntry[]): boolean {
  return lifeline.some((entry) => entry.type === 'sold');
}
