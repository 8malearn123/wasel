/**
 * PIXA's design system (plan 2.4). Import from '@/design', not from its files.
 * The rules it follows are in docs/design/direction.md; how to use it is in
 * ./README.md; every piece is shown at /v2/dev/ui.
 */

// Tokens, contrast and theme
export * from './tokens';
export { contrastRatio, formatRatio, luminance, meetsFloor } from './contrast';
export {
  applyThemeChoice,
  readThemeChoice,
  setThemeChoice,
  themeChoices,
  useResolvedTheme,
  useThemeChoice,
  type ThemeChoice,
} from './theme';
export { LOCALE } from './locale';

// Setup
export { useShopToday } from './clock';
export { NowProvider, type NowProviderProps } from './now-provider';
export { DesignProvider, type DesignProviderProps } from './provider';
export {
  useDesignStrings,
  type AccessStrings,
  type ChipStrings,
  type DesignFormat,
  type DesignStrings,
  type FilterStrings,
  type NumPadStrings,
  type ScanStrings,
  type StepperStrings,
  type TableStrings,
} from './strings';

// Formatting and input
export { amountText, readAmount, type AmountReading } from './amount-text';
export { formatMoney, MINUS, toHalalas, type MoneyDecimals } from './format-money';
export { formatImei, imeiDigits, isValidImei } from './format-imei';
export { isDigits, toAsciiDigits } from './digits';
export { minWidthQuery, useBreakpoint, useMediaQuery, type Breakpoint } from './use-media-query';

// Components
export { Button, IconButton, type ButtonProps, type IconButtonProps } from './button';
export { buttonClasses, type ButtonSize, type ButtonVariant } from './button-classes';
export { ChipInput, type ChipInputProps } from './chip-input';
export { ChoiceChips, type ChoiceChip, type ChoiceChipsProps } from './choice-chips';
export { ConfirmDialog, type ConfirmDialogProps } from './confirm-dialog';
export { EmptyState, type EmptyStateProps } from './empty-state';
export { ErrorState, type ErrorStateProps } from './error-state';
export { Field, type FieldProps } from './field';
export { useFieldControl, type FieldControlProps } from './field-context';
export { ImeiChip, type ImeiChipProps } from './imei-chip';
export { Input, type InputProps } from './input';
export { LifeLine, type LifeLineEvent, type LifeLineNext, type LifeLineProps } from './life-line';
export { Money, type MoneyProps } from './money';
export { MoneyInput, type MoneyInputProps } from './money-input';
export { MoneySurface, type MoneySurfaceProps } from './money-surface';
export { Notice, type NoticeProps } from './notice';
export { PageHeader, type PageHeaderProps } from './page-header';
export { Panel, type PanelProps } from './panel';
export { QrCode, type QrCodeProps } from './qr-code';
export { preloadQrCode, qrCodeReady } from './qr-loader';
export { RiyalSign, type RiyalSignProps } from './riyal-sign';
export { Select, type SelectProps } from './select';
export { Spinner, type SpinnerProps } from './spinner';
export { StatGroup, StatTile, type StatGroupProps, type StatTileProps } from './stat-tile';
export { StatusBadge, type StatusBadgeProps } from './status-badge';
export { statusTones, type StatusTone } from './status-tone';
export { Stepper, type StepperProps, type StepperStep } from './stepper';
export { useToast, type ToastAction, type ToastApi } from './use-toast';

// Amounts and scans: NumPad, ScanInput and the scanner anywhere on a page
export { NumPad, type NumPadProps } from './num-pad';
export { NUM_PAD_MAX, parseAmount, pressKey, quickAmounts, type NumPadKey, type NumPadMode } from './num-pad-math';
export { classifyScan, hasGtinCheckDigit, type ScanEvent, type ScanResult, type ScanSource } from './scan/classify';
export { charFromKey, type KeyStroke } from './scan/key-code';
export { ScanInput, type ScanInputProps } from './scan/scan-input';
export { takesTyping, useWedgeScanner, type WedgeScannerOptions } from './scan/use-wedge-scanner';
export { createWedgeDetector, WEDGE_DEFAULTS, type WedgeDetector, type WedgeKey, type WedgeOptions, type WedgeStep } from './scan/wedge';

// Access: what the member may do, and what the shop has
export { useAccess } from './access/access-context';
export { AccessProvider, type AccessProviderProps } from './access/access-provider';
export { AddonGate, type AddonGateProps } from './access/addon-gate';
export { AddonIcon } from './access/gate-parts';
export { MonthlyPrice, type MonthlyPriceProps } from './access/monthly-price';
export { PermissionGate, type ActionGrant, type HeldActionProps, type PermissionGateProps } from './access/permission-gate';
export { ReadOnlyNotice } from './access/read-only-notice';

// Lists: DataTable, FilterBar and the view in the URL
export { columnTracks, type CellValue, type ColumnKind, type TableColumn } from './table/columns';
export { DataTable, type DataTableProps, type DataTableSelection, type DataTableServer } from './table/data-table';
export { FilterBar, SEARCH_DEBOUNCE_MS, type FilterBarProps } from './table/filter-bar';
export { useGridCellTabIndex } from './table/grid-cell';
export { moveInGrid, type GridPosition, type GridSize } from './table/grid-keys';
export type { PhoneRow } from './table/list-view';
export {
  addDays,
  inRange,
  isIsoDate,
  periodPresets,
  resolvePreset,
  SAUDI_WEEK_START,
  startOfMonth,
  startOfWeek,
  type DateRange,
  type IsoDate,
  type PeriodPreset,
} from './table/period';
export { normalizeForSearch, normalizeQuery } from './table/search';
export { useCursorRows, type CursorPage, type CursorRows, type CursorSource } from './table/use-cursor-rows';
export { useTableView, type TableViewActions } from './table/use-table-view';
export {
  activeFilterCount,
  defaultView,
  isNarrowed,
  parseView,
  writeView,
  type FilterOption,
  type OptionsFilter,
  type PeriodFilter,
  type PeriodValue,
  type SortState,
  type TableFilter,
  type TableView,
  type TableViewSchema,
} from './table/view';

// Primitives (shadcn/ui on Base UI, restyled)
export * from './ui/checkbox';
export * from './ui/dialog';
export * from './ui/dropdown-menu';
export * from './ui/radio-group';
export * from './ui/sheet';
export * from './ui/tabs';
export * from './ui/tooltip';
