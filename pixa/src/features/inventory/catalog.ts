import type { Category, ProductKind, Tracking, Identity, Variant } from './types';

/*
 * The catalog's rules the screens share: the category tree, an option's
 * name on its product's page, and what a product of each kind is tracked by
 * (create_product: a device by its number, a service not at all).
 */

/** A category in the tree's order, with how deep it sits and the names above it. */
export interface CategoryNode extends Category {
  depth: number;
  /** Its name after its parents': «جوالات › آيفون». */
  path: string[];
}

/** «›», between a category and the one under it, in either language. */
export const PATH_SEPARATOR = ' › ';

/** «·», between facts on one line, in either language: «جهاز · آيفون · Apple». */
export const FACT_SEPARATOR = ' · ';

/**
 * The categories as a tree, parents first and each one's children under it,
 * by name. A category whose parent is not in the list (archived) sits at the
 * top; a loop the database would refuse cannot hang it.
 */
export function categoryTree(categories: readonly Category[]): CategoryNode[] {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const children = new Map<string | null, Category[]>();
  for (const category of categories) {
    const parent = category.parent_id !== null && byId.has(category.parent_id) ? category.parent_id : null;
    children.set(parent, [...(children.get(parent) ?? []), category]);
  }
  const out: CategoryNode[] = [];
  const seen = new Set<string>();
  const walk = (parent: string | null, depth: number, path: string[]) => {
    const kids = [...(children.get(parent) ?? [])].sort((a, b) => a.name.localeCompare(b.name, 'ar'));
    for (const kid of kids) {
      if (seen.has(kid.id)) continue;
      seen.add(kid.id);
      const node = { ...kid, depth, path: [...path, kid.name] };
      out.push(node);
      walk(kid.id, depth + 1, node.path);
    }
  };
  walk(null, 0, []);
  return out;
}

/** A category and every one above it, for a filter that finds what sits under a category. */
export function withAncestors(id: string | null, categories: ReadonlyMap<string, Category>): string[] {
  const out: string[] = [];
  let current = id === null ? undefined : categories.get(id);
  while (current && !out.includes(current.id)) {
    out.push(current.id);
    current = current.parent_id === null ? undefined : categories.get(current.parent_id);
  }
  return out;
}

/**
 * Every category under one, itself included: those a category may not be
 * moved under (save_category refuses a cycle).
 */
export function descendantsOf(id: string, categories: readonly Category[]): Set<string> {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const category of categories) {
      if (category.parent_id !== null && out.has(category.parent_id) && !out.has(category.id)) {
        out.add(category.id);
        grew = true;
      }
    }
  }
  return out;
}

/** An option's own name on its product's page: «256GB · أزرق», without the product's. Null when it has none. */
export function optionName(variant: Pick<Variant, 'storage' | 'color' | 'region'>, separator: string): string | null {
  const parts = [variant.storage, variant.color, variant.region].filter((part): part is string => Boolean(part));
  return parts.length > 0 ? parts.join(separator) : null;
}

/** What a product of a kind is tracked by: the database refuses any other (create_product, `kind`). */
export function trackingsFor(kind: ProductKind): readonly Tracking[] {
  switch (kind) {
    case 'device':
      return ['serialized'];
    case 'service':
      return ['none'];
    default:
      return ['quantity', 'serialized'];
  }
}

/** What each piece is known by, for a tracking: a device's IMEI, a part's serial number, nothing for counted stock. */
export function identitiesFor(kind: ProductKind, tracking: Tracking): readonly Identity[] {
  if (tracking !== 'serialized') return ['none'];
  return kind === 'device' ? ['imei', 'imei_dual', 'serial'] : ['serial'];
}

/** A TAC: the first 8 digits of an IMEI. */
export function isTac(value: string): boolean {
  return /^\d{8}$/.test(value);
}
