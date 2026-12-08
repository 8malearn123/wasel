import type { StatusTone } from '@/design';

/**
 * The database's status codes (contracts 1.13 and 3). The app names them from
 * the catalog's `statuses`; the code itself never shows.
 */

/** A device unit's (contracts 3.9: `UnitStatus`). */
export const UNIT_STATUSES = [
  'in_stock',
  'reserved',
  'sold',
  'in_repair',
  'in_transfer',
  'faulty',
  'returned_to_supplier',
  'written_off',
] as const;

export type UnitStatus = (typeof UNIT_STATUSES)[number];

export function isUnitStatus(code: string): code is UnitStatus {
  return (UNIT_STATUSES as readonly string[]).includes(code);
}

/** A device's status as its badge colors it, in ⌘K and in the inventory alike (direction.md rule 3). */
export const UNIT_STATUS_TONES: Readonly<Record<UnitStatus, StatusTone>> = {
  in_stock: 'ok',
  reserved: 'wait',
  sold: 'neutral',
  in_repair: 'wait',
  in_transfer: 'wait',
  faulty: 'bad',
  returned_to_supplier: 'wait',
  written_off: 'neutral',
};

/**
 * A tax document's at ZATCA, its last attempt's (contracts 3.1:
 * `DocumentSummary.zatca_status`); `not_applicable` in a shop not registered
 * for VAT.
 */
export const ZATCA_STATUSES = [
  'queued',
  'signed',
  'simulated',
  'reported',
  'reported_with_warnings',
  'cleared',
  'cleared_with_warnings',
  'reported_without_clearance',
  'rejected',
  'not_applicable',
] as const;

export type ZatcaStatus = (typeof ZATCA_STATUSES)[number];

export function isZatcaStatus(code: string): code is ZatcaStatus {
  return (ZATCA_STATUSES as readonly string[]).includes(code);
}
