import type { ApiName } from './api.generated';
import type { Change } from './port';

/**
 * Which queries a committed command makes stale (plan 3.4). After a command
 * commits, in this tab or another, the hooks refetch the queries it names.
 * A command not listed refetches every query: always right, only slower.
 * Add a row when a command changes less than everything.
 */
export const INVALIDATES: Readonly<Partial<Record<ApiName, readonly ApiName[]>>> = {
  // The till reads the shop's name, numbers and settings (the receipt, VAT, prices) and the member's limits.
  update_shop_profile: ['get_shop', 'get_session', 'get_pos_context', 'price_cart', 'list_sellables', 'search_sellables'],
  update_settings: ['get_shop', 'get_pos_context', 'price_cart', 'list_sellables', 'search_sellables'],
  create_role: ['list_roles'],
  update_role: ['list_roles', 'get_session', 'get_pos_context', 'price_cart', 'list_approvers'],
  delete_role: ['list_roles'],
  create_attachment: ['get_shop'],
  // The catalog (M1). update_product and save_variant are left out: a name or
  // a price shows wherever a product is named, so they refetch everything.
  // What the till sells is the catalog too: a new product, or one archived.
  create_product: [
    'list_products',
    'get_product',
    'search_global',
    'check_imei',
    'get_stock_levels',
    'get_label_data',
    'list_sellables',
    'search_sellables',
  ],
  archive_catalog_item: [
    'list_products',
    'get_product',
    'list_categories',
    'search_global',
    'check_imei',
    'get_stock_levels',
    'get_label_data',
    'list_sellables',
    'search_sellables',
    'price_cart',
  ],
  save_category: ['list_categories'],
  // A device (M1): its price, grade and notes, or its numbers; the till sells a used one at its own.
  update_unit: ['list_units', 'get_unit', 'search_global', 'list_sellables', 'search_sellables', 'price_cart'],
  correct_unit_imei: ['list_units', 'get_unit', 'search_global', 'check_imei', 'list_sellables', 'search_sellables'],
  // Selling (M2).
  open_shift: ['get_pos_context', 'get_shift', 'list_shifts', 'get_today'],
  park_cart: ['list_parked_carts'],
  discard_parked_cart: ['list_parked_carts'],
};

/** The queries a change makes stale, or 'all'. */
export function staleAfter(change: Change): readonly ApiName[] | 'all' {
  if (change.name === '*') return 'all';
  return INVALIDATES[change.name] ?? 'all';
}
