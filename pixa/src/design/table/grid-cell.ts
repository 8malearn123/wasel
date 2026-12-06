import { createContext, useContext } from 'react';

/**
 * A data grid is one Tab stop (WAI-ARIA APG): only the active cell, or the
 * button inside it, can be reached with Tab; the arrow keys reach the rest.
 * DataTable tells each cell's controls their tabIndex through this context.
 */
export const GridCellContext = createContext<0 | -1 | undefined>(undefined);

/**
 * The tabIndex a control inside a grid cell takes: 0 in the active cell, -1
 * elsewhere, and undefined outside a grid (the control keeps its own). A
 * column's custom `cell` that holds a button or a link uses it, and sets the
 * column's `interactive`:
 *
 *   const tabIndex = useGridCellTabIndex();
 *   return <a href={…} tabIndex={tabIndex}>…</a>;
 */
export function useGridCellTabIndex(): 0 | -1 | undefined {
  return useContext(GridCellContext);
}
