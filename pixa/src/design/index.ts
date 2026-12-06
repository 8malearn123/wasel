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
export { DesignProvider, type DesignProviderProps } from './provider';
export { useDesignStrings, type DesignStrings } from './strings';

// Formatting
export { formatMoney, MINUS, toHalalas, type MoneyDecimals } from './format-money';
export { formatImei, imeiDigits, isValidImei } from './format-imei';

// Components
export { Button, IconButton, type ButtonProps, type IconButtonProps } from './button';
export { buttonClasses, type ButtonSize, type ButtonVariant } from './button-classes';
export { EmptyState, type EmptyStateProps } from './empty-state';
export { ErrorState, type ErrorStateProps } from './error-state';
export { Field, type FieldProps } from './field';
export { useFieldControl, type FieldControlProps } from './field-context';
export { ImeiChip, type ImeiChipProps } from './imei-chip';
export { Input, type InputProps } from './input';
export { LifeLine, type LifeLineEvent, type LifeLineNext, type LifeLineProps } from './life-line';
export { Money, type MoneyProps } from './money';
export { MoneySurface, type MoneySurfaceProps } from './money-surface';
export { PageHeader, type PageHeaderProps } from './page-header';
export { RiyalSign, type RiyalSignProps } from './riyal-sign';
export { Spinner, type SpinnerProps } from './spinner';
export { StatGroup, StatTile, type StatGroupProps, type StatTileProps } from './stat-tile';
export { StatusBadge, type StatusBadgeProps } from './status-badge';
export { statusTones, type StatusTone } from './status-tone';

// Primitives (shadcn/ui on Base UI, restyled)
export * from './ui/dialog';
export * from './ui/dropdown-menu';
export * from './ui/tabs';
export * from './ui/tooltip';
