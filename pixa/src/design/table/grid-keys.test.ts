import { describe, expect, it } from 'vitest';
import { moveInGrid, type GridPosition } from './grid-keys';

// A header row and 100 data rows, 6 columns, 10 rows to a screen.
const size = { rows: 101, cols: 6, pageRows: 10 };
const at = (row: number, col: number): GridPosition => ({ row, col });
const move = (key: string, from: GridPosition, direction: 'rtl' | 'ltr' = 'rtl', mods: { ctrlKey?: boolean; metaKey?: boolean } = {}) =>
  moveInGrid({ key, ...mods }, from, size, direction);

describe('moveInGrid', () => {
  it('moves towards the end with ← in Arabic and with → in English', () => {
    expect(move('ArrowLeft', at(3, 2), 'rtl')).toEqual(at(3, 3));
    expect(move('ArrowRight', at(3, 2), 'rtl')).toEqual(at(3, 1));
    expect(move('ArrowRight', at(3, 2), 'ltr')).toEqual(at(3, 3));
    expect(move('ArrowLeft', at(3, 2), 'ltr')).toEqual(at(3, 1));
  });

  it('moves between rows, the header row included', () => {
    expect(move('ArrowDown', at(0, 1))).toEqual(at(1, 1));
    expect(move('ArrowUp', at(1, 1))).toEqual(at(0, 1));
  });

  it('stops at the edges instead of wrapping', () => {
    expect(move('ArrowUp', at(0, 0))).toEqual(at(0, 0));
    expect(move('ArrowDown', at(100, 5))).toEqual(at(100, 5));
    expect(move('ArrowLeft', at(4, 5), 'rtl')).toEqual(at(4, 5));
    expect(move('ArrowRight', at(4, 0), 'rtl')).toEqual(at(4, 0));
  });

  it('Home and End go to the ends of the row; with Ctrl or ⌘, to the ends of the grid', () => {
    expect(move('Home', at(7, 3))).toEqual(at(7, 0));
    expect(move('End', at(7, 3))).toEqual(at(7, 5));
    expect(move('Home', at(7, 3), 'rtl', { ctrlKey: true })).toEqual(at(0, 0));
    expect(move('End', at(7, 3), 'rtl', { metaKey: true })).toEqual(at(100, 5));
  });

  it('PageDown and PageUp move a screenful, PageUp stopping at the first data row once', () => {
    expect(move('PageDown', at(1, 2))).toEqual(at(11, 2));
    expect(move('PageDown', at(95, 2))).toEqual(at(100, 2));
    expect(move('PageUp', at(30, 2))).toEqual(at(20, 2));
    expect(move('PageUp', at(5, 2))).toEqual(at(1, 2));
    expect(move('PageUp', at(1, 2))).toEqual(at(0, 2));
  });

  it('ignores every other key', () => {
    expect(move('Enter', at(2, 2))).toBeNull();
    expect(move(' ', at(2, 2))).toBeNull();
    expect(move('a', at(2, 2))).toBeNull();
  });
});
