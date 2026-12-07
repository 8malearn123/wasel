/**
 * Keyboard movement in a data grid, after the WAI-ARIA APG data grid: the
 * grid is one Tab stop, and the arrow keys move between its cells. Row 0 is
 * the header row; rows 1… are the data rows.
 *
 *   ← → ↑ ↓          one cell (← moves towards the end in Arabic, as it looks)
 *   Home / End       first / last cell of the row
 *   Ctrl+Home / End  first cell of the first row / last cell of the last row
 *   PageUp / Down    a screenful of rows
 *
 * Movement stops at the edges; it does not wrap.
 */

export interface GridPosition {
  row: number;
  col: number;
}

export interface GridSize {
  /** Rows, the header row included. */
  rows: number;
  cols: number;
  /** Rows in a screenful, for PageUp and PageDown. */
  pageRows: number;
}

export interface GridKey {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
}

function clamp(value: number, max: number): number {
  return Math.min(Math.max(value, 0), Math.max(max, 0));
}

/** Where focus goes for a key, or null when the key does not move it. */
export function moveInGrid(event: GridKey, from: GridPosition, size: GridSize, direction: 'rtl' | 'ltr'): GridPosition | null {
  const lastRow = size.rows - 1;
  const lastCol = size.cols - 1;
  const ctrl = Boolean(event.ctrlKey || event.metaKey);
  const forward = direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
  const back = direction === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
  let to: GridPosition;
  switch (event.key) {
    case forward:
      to = { row: from.row, col: from.col + 1 };
      break;
    case back:
      to = { row: from.row, col: from.col - 1 };
      break;
    case 'ArrowDown':
      to = { row: from.row + 1, col: from.col };
      break;
    case 'ArrowUp':
      to = { row: from.row - 1, col: from.col };
      break;
    case 'Home':
      to = ctrl ? { row: 0, col: 0 } : { row: from.row, col: 0 };
      break;
    case 'End':
      to = ctrl ? { row: lastRow, col: lastCol } : { row: from.row, col: lastCol };
      break;
    case 'PageDown':
      to = { row: from.row + Math.max(size.pageRows, 1), col: from.col };
      break;
    case 'PageUp':
      // A screenful up, but not past the first data row unless already on it.
      to = { row: from.row > 1 ? Math.max(from.row - Math.max(size.pageRows, 1), 1) : 0, col: from.col };
      break;
    default:
      return null;
  }
  return { row: clamp(to.row, lastRow), col: clamp(to.col, lastCol) };
}
