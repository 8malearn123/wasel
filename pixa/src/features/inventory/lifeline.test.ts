import { describe, expect, it } from 'vitest';
import { awaitsSale, eventStory, everSold } from './lifeline';
import type { LifelineEntry } from './types';

const OLAYA = 'b1';
const MALAZ = 'b2';
const mine = (branchId: string) => branchId === OLAYA;

function entry(patch: Partial<LifelineEntry>): LifelineEntry {
  return {
    at: '2026-12-01T09:00:00+00:00',
    type: 'received',
    from_status: null,
    to_status: 'in_stock',
    branch_id: OLAYA,
    document: null,
    actor: null,
    cost_delta: null,
    details: null,
    ...patch,
  };
}

describe('eventStory', () => {
  it('links a receipt of the member’s own branch, with who received it and what it cost', () => {
    const story = eventStory(
      entry({ document: { type: 'goods_receipt', id: 'gr-1', no: 'GR-000002' }, actor: 'نورة', cost_delta: 320000 }),
      mine,
    );
    expect(story).toMatchObject({
      kind: 'received',
      branchId: OLAYA,
      document: { type: 'goods_receipt', no: 'GR-000002', to: '/inventory/receiving/gr-1', otherBranch: false },
      actor: 'نورة',
      cost: 320000,
    });
  });

  it('names a document of another branch without a link, and says it is another branch’s (D32)', () => {
    const story = eventStory(
      entry({ branch_id: MALAZ, document: { type: 'goods_receipt', id: 'gr-4', no: 'GR-000004' } }),
      mine,
    );
    expect(story.document).toEqual({ type: 'goods_receipt', no: 'GR-000004', to: null, otherBranch: true });
  });

  it('names a document that has no page here by its number, and links none', () => {
    const story = eventStory(
      entry({
        type: 'marked_faulty',
        to_status: 'faulty',
        document: { type: 'stock_adjustment', id: 'adj-2', no: 'ADJ-000002' },
        details: { reason: 'mark_faulty' },
      }),
      mine,
    );
    expect(story).toMatchObject({
      kind: 'markedFaulty',
      reason: 'mark_faulty',
      document: { type: 'stock_adjustment', no: 'ADJ-000002', to: null, otherBranch: false },
    });
  });

  it('reads update_unit’s price and grade changes', () => {
    const story = eventStory(
      entry({ type: 'updated', details: { price: { from: 189900, to: 179900 }, grade: { from: 'A', to: null } } }),
      mine,
    );
    expect(story).toMatchObject({ kind: 'updated', price: { from: 189900, to: 179900 }, grade: { from: 'A', to: null } });
  });

  it('reads a correction: the number before and after, and why, as a note rather than a reason', () => {
    const story = eventStory(
      entry({
        type: 'imei_corrected',
        details: {
          before: { imei1: '354911243010006', imei2: null, serial_no: null },
          after: { imei1: '354911243010014', imei2: null, serial_no: null },
          reason: 'خطأ في المسح',
        },
      }),
      mine,
    );
    expect(story).toMatchObject({
      kind: 'imeiCorrected',
      number: { before: '354911243010006', after: '354911243010014' },
      note: 'خطأ في المسح',
      reason: null,
    });
  });

  it('tells an event this version does not know by what the device became', () => {
    const story = eventStory(entry({ type: 'repair_started', to_status: 'in_repair' }), mine);
    expect(story).toMatchObject({ kind: 'other', status: 'in_repair', document: null });
  });

  it('keeps a stocktake’s reason, and drops one it does not know', () => {
    expect(eventStory(entry({ type: 'written_off', to_status: 'written_off', details: { reason: 'lost' } }), mine).reason).toBe('lost');
    expect(eventStory(entry({ type: 'found', details: { reason: 'misplaced' } }), mine).reason).toBeNull();
  });
});

describe('awaitsSale and everSold', () => {
  it('draws the hollow sale while the device is the shop’s to sell', () => {
    expect(awaitsSale('in_stock')).toBe(true);
    expect(awaitsSale('reserved')).toBe(true);
    for (const status of ['sold', 'faulty', 'in_repair', 'written_off', 'returned_to_supplier', 'in_transfer'] as const) {
      expect(awaitsSale(status)).toBe(false);
    }
  });

  it('knows a device sold once, even back in stock after a return (D33)', () => {
    expect(everSold([entry({})])).toBe(false);
    expect(everSold([entry({}), entry({ type: 'sold', to_status: 'sold' }), entry({ type: 'returned', to_status: 'in_stock' })])).toBe(true);
  });
});
