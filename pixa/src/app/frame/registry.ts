import {
  Award,
  Boxes,
  Building2,
  Calculator,
  ChartColumn,
  CirclePause,
  ClipboardList,
  ClipboardPen,
  Clock,
  CreditCard,
  FileText,
  Megaphone,
  Package,
  PackagePlus,
  Percent,
  Printer,
  Puzzle,
  Receipt,
  ReceiptText,
  ScanBarcode,
  ScrollText,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  SquareKanban,
  Store,
  Sun,
  Ticket,
  TrendingUp,
  Truck,
  Undo2,
  User,
  Users,
  UsersRound,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import type { ComponentType } from 'react';
import type { Params } from 'react-router';
import { isAddonKey } from '@/domain/access';
import type { SystemRole } from '@/domain/session';
import type { KeyWithoutParams } from '@/i18n';

/**
 * The screen registry (docs/design/ia.md, plan 2.5): every screen of PIXA,
 * once. The routes, the sidebar, the tab bar, «المزيد», the titles and ⌘K's
 * screens are all made from it (./routes.tsx, ./nav.ts); none of them lists
 * a screen again.
 *
 * Who sees a screen comes from the member's permissions and the shop's
 * features, never from a role's name (ia.md: «الواجهة تخفي فقط ما يرفضه
 * الخادم أصلًا»). Each screen needs the permissions of the queries it opens
 * with (contracts 6, the index).
 */

/** The eight sections of ia.md, then add-ons and settings, in their order. */
export const SECTIONS = [
  'today',
  'sell',
  'sales',
  'repairs',
  'inventory',
  'customers',
  'reports',
  'store',
  'addons',
  'settings',
] as const;

export type SectionKey = (typeof SECTIONS)[number];

/** How the frame lays out for a member: a built-in role, or `custom` (ia.md, «الأدوار»). */
export type LayoutRole = SystemRole | 'custom';

/**
 * - `section`: a section's own screen (`/today`), or its address when it only
 *   leads to its first tab (`/inventory`, `index: 'first-tab'`).
 * - `tab`: a screen inside a section, at most one level (ia.md rule 1).
 * - `page`: reached by search, a scan or a link, never from the menu (`/sales/:id`).
 */
export type ScreenKind = 'section' | 'tab' | 'page';

export interface ScreenDef {
  /** `inventory.stocktake`: unique. */
  id: string;
  /** Under /v2: `/inventory/stocktake`. */
  path: string;
  /** Its one name (ia.md rule 2): the menu, the title, the tab's title and search. */
  title: KeyWithoutParams;
  /** Where the name does not fit: the tab bar. */
  shortTitle?: KeyWithoutParams;
  section: SectionKey;
  kind: ScreenKind;
  icon: LucideIcon;
  /** It opens for a member who holds any of these (and all of `allOf`). None: any member. */
  anyOf?: readonly string[];
  allOf?: readonly string[];
  /** The feature it needs (contracts 2.1). An add-on's shows «+» to the owner until the shop adds it. */
  feature?: string;
  /** A section that only leads to its first tab the member can open. */
  index?: 'first-tab';
  /** The roles that start here (ia.md, «يبدأ في»). */
  startFor?: readonly LayoutRole[];
  /** `fullscreen`: no sidebar and no tab bar, one way out (ia.md rule 6). */
  layout?: 'fullscreen';
  /**
   * A record's page (a device, a product): the screen draws its own
   * PageHeader, titled by the record («iPhone 15 Pro») with the way back to
   * its list, and names the browser's tab (useDocumentTitle). The frame
   * draws no title and no section tabs around it.
   */
  recordPage?: true;
  /**
   * A page named by its address: an add-on's page is the add-on's name.
   * Null when the address names nothing, which is then not found.
   */
  paramTitle?: (params: Params) => KeyWithoutParams | null;
  /** The screen itself, loaded when first opened. Not built yet: the placeholder. */
  load?: () => Promise<ComponentType>;
}

const SALES_LEDGER = ['sales.view_all', 'pos.sell'];
const TRANSFERS = ['transfers.create', 'transfers.ship', 'transfers.receive'];

export const screens: readonly ScreenDef[] = [
  // اليوم: any member (`get_today`); each part shows by permission.
  {
    id: 'today',
    path: '/today',
    title: 'nav.today',
    section: 'today',
    kind: 'section',
    icon: Sun,
    startFor: ['owner', 'manager'],
    load: async () => (await import('@/features/today/today-screen')).TodayScreen,
  },

  // البيع: full screen at every size.
  {
    id: 'sell',
    path: '/sell',
    title: 'nav.sell',
    section: 'sell',
    kind: 'section',
    icon: ScanBarcode,
    anyOf: ['pos.sell'],
    feature: 'pos',
    startFor: ['cashier'],
    layout: 'fullscreen',
    load: () => import('@/features/sell/sell-screen').then((module) => module.SellScreen),
  },
  {
    id: 'sell.parked',
    path: '/sell/parked',
    title: 'screens.sell.parked',
    section: 'sell',
    kind: 'tab',
    icon: CirclePause,
    anyOf: ['pos.sell'],
    feature: 'pos',
    layout: 'fullscreen',
    load: () => import('@/features/sell/parked-screen').then((module) => module.ParkedScreen),
  },
  { id: 'sell.shift', path: '/sell/shift', title: 'screens.sell.shift', section: 'sell', kind: 'tab', icon: Clock, anyOf: ['shift.open', 'shift.review'], feature: 'pos', layout: 'fullscreen' },

  // المبيعات: one ledger. A cashier sees their shift's documents (`pos.sell`), the others all (`sales.view_all`).
  { id: 'sales', path: '/sales', title: 'nav.sales', section: 'sales', kind: 'section', icon: ReceiptText, index: 'first-tab' },
  { id: 'sales.invoices', path: '/sales/invoices', title: 'screens.sales.invoices', section: 'sales', kind: 'tab', icon: ReceiptText, anyOf: SALES_LEDGER, feature: 'pos' },
  { id: 'sales.returns', path: '/sales/returns', title: 'screens.sales.returns', section: 'sales', kind: 'tab', icon: Undo2, anyOf: SALES_LEDGER, feature: 'pos' },
  { id: 'sales.storeOrders', path: '/sales/store-orders', title: 'screens.sales.storeOrders', section: 'sales', kind: 'tab', icon: ShoppingBag, anyOf: SALES_LEDGER, feature: 'online_store' },
  { id: 'sales.repairInvoices', path: '/sales/repair-invoices', title: 'screens.sales.repairInvoices', section: 'sales', kind: 'tab', icon: FileText, anyOf: SALES_LEDGER, feature: 'repairs' },
  { id: 'sales.document', path: '/sales/:id', title: 'screens.pages.invoice', section: 'sales', kind: 'page', icon: ReceiptText, anyOf: SALES_LEDGER, feature: 'pos' },

  // الصيانة: the add-on.
  { id: 'repairs', path: '/repairs', title: 'nav.repairs', section: 'repairs', kind: 'section', icon: Wrench, index: 'first-tab' },
  { id: 'repairs.tickets', path: '/repairs/tickets', title: 'screens.repairs.tickets', section: 'repairs', kind: 'tab', icon: Ticket, anyOf: ['repairs.view'], feature: 'repairs' },
  {
    id: 'repairs.board',
    path: '/repairs/board',
    title: 'screens.repairs.board',
    section: 'repairs',
    kind: 'tab',
    icon: SquareKanban,
    anyOf: ['repairs.view'],
    feature: 'repairs',
    startFor: ['technician'],
  },
  { id: 'repairs.warranties', path: '/repairs/warranties', title: 'screens.repairs.warranties', section: 'repairs', kind: 'tab', icon: ShieldCheck, anyOf: ['repairs.view'], feature: 'repairs' },
  { id: 'repairs.ticket', path: '/repairs/:id', title: 'screens.pages.ticket', section: 'repairs', kind: 'page', icon: Ticket, anyOf: ['repairs.view'], feature: 'repairs' },

  // المخزون. التحويلات with «فرع إضافي».
  { id: 'inventory', path: '/inventory', title: 'nav.inventory', section: 'inventory', kind: 'section', icon: Package, index: 'first-tab' },
  {
    id: 'inventory.products',
    path: '/inventory/products',
    title: 'screens.inventory.products',
    section: 'inventory',
    kind: 'tab',
    icon: Package,
    anyOf: ['catalog.view'],
    feature: 'inventory',
    load: async () => (await import('@/features/inventory/products-screen')).ProductsScreen,
  },
  {
    id: 'inventory.devices',
    path: '/inventory/devices',
    title: 'screens.inventory.devices',
    section: 'inventory',
    kind: 'tab',
    icon: Smartphone,
    anyOf: ['inventory.view'],
    feature: 'inventory',
    load: async () => (await import('@/features/inventory/devices-screen')).DevicesScreen,
  },
  {
    id: 'inventory.receiving',
    path: '/inventory/receiving',
    title: 'screens.inventory.receiving',
    section: 'inventory',
    kind: 'tab',
    icon: PackagePlus,
    anyOf: ['inventory.view', 'inventory.receive'],
    feature: 'inventory',
  },
  { id: 'inventory.stocktake', path: '/inventory/stocktake', title: 'screens.inventory.stocktake', section: 'inventory', kind: 'tab', icon: ClipboardList, anyOf: ['stocktake.count'], feature: 'inventory' },
  { id: 'inventory.suppliers', path: '/inventory/suppliers', title: 'screens.inventory.suppliers', section: 'inventory', kind: 'tab', icon: Truck, anyOf: ['suppliers.view'], feature: 'purchasing' },
  {
    id: 'inventory.purchaseOrders',
    path: '/inventory/purchase-orders',
    title: 'screens.inventory.purchaseOrders',
    section: 'inventory',
    kind: 'tab',
    icon: ClipboardPen,
    anyOf: ['purchasing.order', 'suppliers.view'],
    feature: 'purchasing',
  },
  { id: 'inventory.transfers', path: '/inventory/transfers', title: 'screens.inventory.transfers', section: 'inventory', kind: 'tab', icon: Boxes, anyOf: TRANSFERS, feature: 'transfers' },
  {
    id: 'inventory.unit',
    path: '/inventory/units/:id',
    title: 'screens.pages.device',
    section: 'inventory',
    kind: 'page',
    icon: Smartphone,
    anyOf: ['inventory.view'],
    feature: 'inventory',
    recordPage: true,
    load: async () => (await import('@/features/inventory/unit-screen')).UnitScreen,
  },
  {
    id: 'inventory.product',
    path: '/inventory/products/:id',
    title: 'screens.pages.product',
    section: 'inventory',
    kind: 'page',
    icon: Package,
    anyOf: ['catalog.view'],
    feature: 'inventory',
    recordPage: true,
    load: async () => (await import('@/features/inventory/product-screen')).ProductScreen,
  },
  // A goods receipt, from a device's lifeline. Its screen comes with receiving (M1, the second PR).
  { id: 'inventory.receipt', path: '/inventory/receiving/:id', title: 'screens.pages.receipt', section: 'inventory', kind: 'page', icon: PackagePlus, anyOf: ['inventory.view'], feature: 'inventory' },

  // العملاء. الولاء والحملات with «الولاء والتسويق».
  { id: 'customers', path: '/customers', title: 'nav.customers', section: 'customers', kind: 'section', icon: Users, anyOf: ['customers.view'], feature: 'customers' },
  { id: 'customers.loyalty', path: '/customers/loyalty', title: 'screens.customers.loyalty', section: 'customers', kind: 'tab', icon: Award, anyOf: ['customers.view'], feature: 'loyalty' },
  { id: 'customers.campaigns', path: '/customers/campaigns', title: 'screens.customers.campaigns', section: 'customers', kind: 'tab', icon: Megaphone, anyOf: ['campaigns.manage'], feature: 'campaigns' },
  { id: 'customers.customer', path: '/customers/:id', title: 'screens.pages.customer', section: 'customers', kind: 'page', icon: User, anyOf: ['customers.view'], feature: 'customers' },

  // التقارير. المالية with «المحاسبة».
  { id: 'reports', path: '/reports', title: 'nav.reports', section: 'reports', kind: 'section', icon: ChartColumn, index: 'first-tab', startFor: ['accountant'] },
  { id: 'reports.salesProfit', path: '/reports/sales', title: 'screens.reports.salesProfit', section: 'reports', kind: 'tab', icon: TrendingUp, anyOf: ['reports.view'], feature: 'reports' },
  { id: 'reports.vat', path: '/reports/vat', title: 'screens.reports.vat', section: 'reports', kind: 'tab', icon: Percent, anyOf: ['reports.vat'], feature: 'reports' },
  {
    id: 'reports.inventoryValuation',
    path: '/reports/inventory-valuation',
    title: 'screens.reports.inventoryValuation',
    section: 'reports',
    kind: 'tab',
    icon: Boxes,
    allOf: ['reports.view', 'cost.view'],
    feature: 'reports',
  },
  { id: 'reports.shifts', path: '/reports/shifts', title: 'screens.reports.shifts', section: 'reports', kind: 'tab', icon: Clock, anyOf: ['reports.view', 'shift.review'], feature: 'reports' },
  { id: 'reports.finance', path: '/reports/finance', title: 'screens.reports.finance', section: 'reports', kind: 'tab', icon: Calculator, anyOf: ['accounting.view'], feature: 'accounting' },

  // المتجر الإلكتروني: the add-on.
  { id: 'store', path: '/store', title: 'nav.store', shortTitle: 'navShort.store', section: 'store', kind: 'section', icon: Store, index: 'first-tab' },
  { id: 'store.storefront', path: '/store/storefront', title: 'screens.store.storefront', section: 'store', kind: 'tab', icon: Store, anyOf: ['store.manage'], feature: 'online_store' },
  { id: 'store.orders', path: '/store/orders', title: 'screens.store.orders', section: 'store', kind: 'tab', icon: ShoppingBag, anyOf: ['orders.view'], feature: 'online_store' },
  { id: 'store.shipping', path: '/store/shipping', title: 'screens.store.shipping', section: 'store', kind: 'tab', icon: Truck, anyOf: ['store.manage'], feature: 'shipping' },

  // الإضافات: the owner's. Each add-on has its page, at /addons/<key>, where «+» leads.
  {
    id: 'addons',
    path: '/addons',
    title: 'nav.addons',
    section: 'addons',
    kind: 'section',
    icon: Puzzle,
    anyOf: ['billing.manage'],
    load: async () => (await import('@/features/addons/addons-screen')).AddonsScreen,
  },
  {
    id: 'addons.bill',
    path: '/addons/bill',
    title: 'screens.addons.monthlyBill',
    section: 'addons',
    kind: 'tab',
    icon: Receipt,
    anyOf: ['billing.manage'],
    load: async () => (await import('@/features/addons/bill-screen')).BillScreen,
  },
  {
    id: 'addons.addon',
    path: '/addons/:addon',
    title: 'nav.addons',
    section: 'addons',
    kind: 'page',
    icon: Puzzle,
    anyOf: ['billing.manage'],
    paramTitle: ({ addon }) => (addon !== undefined && isAddonKey(addon) ? `addons.${addon}` : null),
    load: async () => (await import('@/features/addons/addon-screen')).AddonScreen,
  },

  // الإعدادات. «الطباعة والأجهزة» is this device's, so every member has it.
  { id: 'settings', path: '/settings', title: 'nav.settings', section: 'settings', kind: 'section', icon: Settings, index: 'first-tab' },
  {
    id: 'settings.shop',
    path: '/settings/shop',
    title: 'screens.settings.shop',
    section: 'settings',
    kind: 'tab',
    icon: Store,
    anyOf: ['shop.settings'],
    load: async () => (await import('@/features/settings/shop-settings-screen')).ShopSettingsScreen,
  },
  { id: 'settings.branches', path: '/settings/branches', title: 'screens.settings.branches', section: 'settings', kind: 'tab', icon: Building2, anyOf: ['branches.manage', 'shop.settings'] },
  {
    id: 'settings.team',
    path: '/settings/team',
    title: 'screens.settings.team',
    section: 'settings',
    kind: 'tab',
    icon: UsersRound,
    anyOf: ['team.manage', 'roles.manage'],
    feature: 'team',
    load: async () => (await import('@/features/team/team-screen')).TeamScreen,
  },
  { id: 'settings.subscription', path: '/settings/subscription', title: 'screens.settings.subscription', section: 'settings', kind: 'tab', icon: CreditCard, anyOf: ['billing.manage'] },
  { id: 'settings.printing', path: '/settings/printing', title: 'screens.settings.printing', section: 'settings', kind: 'tab', icon: Printer },
  { id: 'settings.receipt', path: '/settings/receipt', title: 'screens.settings.receipt', section: 'settings', kind: 'tab', icon: ScrollText, anyOf: ['shop.settings'] },
];

const byId = new Map(screens.map((screen) => [screen.id, screen]));

export function screenById(id: string): ScreenDef | undefined {
  return byId.get(id);
}

/** A section's own entry. */
export function sectionScreen(section: SectionKey): ScreenDef {
  const screen = screens.find((candidate) => candidate.section === section && candidate.kind === 'section');
  if (!screen) throw new Error(`PIXA: the registry has no section «${section}».`);
  return screen;
}

/** The section's screens a member can move between: its own (unless it only leads on), then its tabs. */
export function sectionTabs(section: SectionKey): readonly ScreenDef[] {
  return screens.filter(
    (screen) => screen.section === section && (screen.kind === 'tab' || (screen.kind === 'section' && screen.index === undefined)),
  );
}
