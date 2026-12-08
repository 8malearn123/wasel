import { useQuery, type QueryKey } from '@tanstack/react-query';
import { FolderTree, Package, Plus } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { rpcKey, useActor, usePort, useShopScope, withShopScope, type PixaError } from '@/backend';
import {
  Button,
  DataTable,
  EmptyState,
  FilterBar,
  Money,
  PermissionGate,
  StatusBadge,
  useAccess,
  useTableView,
  type PhoneRow,
  type TableColumn,
  type TableFilter,
  type TableViewSchema,
} from '@/design';
import { useI18n, type Translate } from '@/i18n';
import { FACT_SEPARATOR, PATH_SEPARATOR } from './catalog';
import { CategoriesSheet } from './categories-sheet';
import { useInventoryErrorText } from './errors';
import { ProductFormSheet } from './product-form-sheet';
import { useBranches } from './shop';
import { PRODUCT_KINDS, type ListedProduct, type Paged } from './types';
import { useCategories } from './use-categories';

/** list_products' largest page: a shop's catalog comes in a few. */
const PAGE = 200;

/** A product as the list shows it: its figures worked out once. */
interface ProductRow {
  product: ListedProduct;
  /** Options on sale (the archived ones are left out unless the list shows the archive). */
  options: number;
  /** On hand in the branch the list counts, or in every branch; null for a service. */
  stock: number | null;
  /** The lowest price, and whether its options differ. */
  price: number | null;
  priceVaries: boolean;
  categoryPath: string | null;
}

function rowOf(product: ListedProduct, path: string | null): ProductRow {
  const selling = product.variants.filter((variant) => !variant.archived);
  const shown = selling.length > 0 ? selling : product.variants;
  const prices = shown.map((variant) => variant.price);
  const price = prices.length > 0 ? Math.min(...prices) : null;
  return {
    product,
    options: shown.length,
    stock: product.tracking === 'none' ? null : product.variants.reduce((sum, variant) => sum + variant.on_hand, 0),
    price,
    priceVaries: prices.some((value) => value !== price),
    categoryPath: path,
  };
}

/** A price, with «من» before the lowest of several. */
function PriceCell({ row, t }: { row: ProductRow; t: Translate }) {
  if (row.price === null) return null;
  return (
    <span className="inline-flex items-baseline gap-1">
      {row.priceVaries ? <span className="text-13 text-ink-2">{t('inventory.products.priceFrom')}</span> : null}
      <Money halalas={row.price} decimals="always" />
    </span>
  );
}

/**
 * «الأصناف»: the shop's catalog, from list_products, searched and filtered
 * here (a catalog fits in memory). Stock counts every branch unless one of
 * the member's own is picked (D32: lookups span every branch). The archive
 * shows on request. A row opens the product's page.
 */
export function ProductsScreen() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const access = useAccess();
  const branches = useBranches();
  const categories = useCategories();
  const [sheet, setSheet] = useState<'create' | 'categories' | null>(null);
  const [session, setSession] = useState(0);
  const open = (kind: 'create' | 'categories') => {
    setSession(session + 1);
    setSheet(kind);
  };

  const schema = useMemo<TableViewSchema>(() => {
    const filters: TableFilter[] = [
      {
        type: 'options',
        id: 'kind',
        label: t('inventory.products.filters.kind'),
        options: PRODUCT_KINDS.map((kind) => ({ value: kind, label: t(`inventory.kindGroups.${kind}`) })),
      },
    ];
    if (categories.tree.length > 0) {
      filters.push({
        type: 'options',
        id: 'category',
        label: t('inventory.products.filters.category'),
        options: categories.tree.map((node) => ({ value: node.id, label: node.path.join(PATH_SEPARATOR) })),
      });
    }
    if (branches.all.length > 1) {
      filters.push({
        type: 'options',
        id: 'branch',
        label: t('inventory.products.filters.stockIn'),
        options: branches.mine.map((branch) => ({ value: branch.id, label: branch.name })),
        single: { all: t('inventory.products.filters.allBranches') },
      });
    }
    filters.push({
      type: 'options',
      id: 'show',
      label: t('inventory.products.filters.show'),
      options: [{ value: 'archived', label: t('inventory.products.filters.archived') }],
      single: { all: t('inventory.products.filters.current') },
    });
    return {
      sortable: ['name', 'category', 'kind', 'options', 'stock', 'price'],
      defaultSort: { id: 'name', desc: false },
      filters,
    };
  }, [t, categories.tree, branches.all.length, branches.mine]);

  // What the database is asked: the archive or not, and stock in which branch. The rest is filtered here.
  const [view] = useTableView(schema);
  const archived = view.options.show?.[0] === 'archived';
  const branchId = view.options.branch?.[0] ?? null;
  const port = usePort();
  const scope = useShopScope();
  const actor = useActor();
  const input = withShopScope('list_products', { archived, branch_id: branchId }, scope);
  const key: QueryKey = rpcKey('list_products', input, actor);
  const now = port.actor();
  const query = useQuery<ListedProduct[], PixaError>({
    // The demo's adapter needs no network, the server's does (Adapter.networkMode).
    networkMode: port.networkMode,
    queryKey: key,
    queryFn: async () => {
      const items: ListedProduct[] = [];
      let cursor: string | null = null;
      do {
        const page: Paged<ListedProduct> = (
          await port.rpc<Paged<ListedProduct>>('list_products', {
            ...input,
            page: cursor === null ? { limit: PAGE } : { limit: PAGE, cursor },
          })
        ).data;
        items.push(...page.items);
        cursor = page.next_cursor;
      } while (cursor !== null);
      return items;
    },
    // Asked only as this screen's member (src/backend/README.md, «The actor»).
    enabled: actor === null || now === null || now === actor,
    // The last list stays while another branch's stock, or the archive, loads: never another member's.
    placeholderData: (previous, previousQuery) => (previousQuery?.queryKey[3] === actor ? previous : undefined),
  });
  const error = useInventoryErrorText(query.error);

  const rows = useMemo(
    () => (query.data ?? []).map((product) => rowOf(product, categories.path(product.category_id))),
    [query.data, categories],
  );

  const columns = useMemo<TableColumn<ProductRow>[]>(() => {
    const branchIds = branches.mine.map((branch) => branch.id);
    return [
      {
        id: 'name',
        header: t('inventory.products.columns.name'),
        kind: 'text',
        value: (row) => row.product.name,
        cell: (row) => (
          <span className="flex min-w-0 items-center gap-2">
            <span dir="auto" className="truncate">
              {row.product.name}
            </span>
            {row.product.archived ? <StatusBadge tone="neutral">{t('inventory.products.archived')}</StatusBadge> : null}
          </span>
        ),
        width: 'minmax(12rem, 3fr)',
      },
      {
        id: 'category',
        header: t('inventory.products.columns.category'),
        kind: 'text',
        value: (row) => row.categoryPath,
        filterValues: (row) => categories.ancestors(row.product.category_id),
        width: 'minmax(9rem, 2fr)',
      },
      {
        id: 'kind',
        header: t('inventory.products.columns.kind'),
        kind: 'text',
        value: (row) => t(`inventory.kinds.${row.product.kind}`),
        filterValues: (row) => [row.product.kind],
        searchable: false,
        from: 'lg',
        width: 'minmax(7rem, 1fr)',
      },
      {
        id: 'options',
        header: t('inventory.products.columns.options'),
        kind: 'number',
        value: (row) => row.options,
        searchable: false,
        from: 'xl',
        // Room for the header over its figures.
        width: 'minmax(7rem, 1fr)',
      },
      {
        id: 'stock',
        header: t('inventory.products.columns.stock'),
        kind: 'number',
        value: (row) => row.stock,
        searchable: false,
        width: 'minmax(7rem, 1fr)',
      },
      {
        id: 'price',
        header: t('inventory.products.columns.price'),
        kind: 'money',
        value: (row) => row.price,
        cell: (row) => <PriceCell row={row} t={t} />,
      },
      // Searched, never shown: the brand and model, and every option's name, SKU and barcode.
      {
        id: 'brand',
        header: t('inventory.product.fields.brand'),
        kind: 'text',
        hidden: true,
        value: (row) => [row.product.brand, row.product.model].filter(Boolean).join(' '),
      },
      {
        id: 'codes',
        header: t('inventory.product.columns.sku'),
        kind: 'text',
        hidden: true,
        value: (row) => row.product.variants.flatMap((variant) => [variant.label, variant.sku, variant.barcode]).filter(Boolean).join('\n'),
      },
      // The filters the database applies (stock in a branch, the archive): every row it sent matches.
      {
        id: 'branch',
        header: t('inventory.products.filters.stockIn'),
        kind: 'text',
        hidden: true,
        searchable: false,
        value: () => null,
        filterValues: () => branchIds,
      },
      {
        id: 'show',
        header: t('inventory.products.filters.show'),
        kind: 'text',
        hidden: true,
        searchable: false,
        value: () => null,
        filterValues: () => ['archived'],
      },
    ];
  }, [t, categories, branches.mine]);

  const stockWords = useCallback(
    (row: ProductRow) =>
      row.stock === null
        ? null
        : t('inventory.product.inStock', {
            stock: row.product.kind === 'device' ? t('counts.devices', { count: row.stock }) : t('counts.items', { count: row.stock }),
          }),
    [t],
  );

  const phone = useMemo<PhoneRow<ProductRow>>(
    () => ({
      primary: (row) => (
        <span className="flex min-w-0 items-center gap-2">
          <span dir="auto" className="truncate">
            {row.product.name}
          </span>
          {row.product.archived ? <StatusBadge tone="neutral">{t('inventory.products.archived')}</StatusBadge> : null}
        </span>
      ),
      secondary: (row) =>
        [row.categoryPath ?? t(`inventory.kinds.${row.product.kind}`), stockWords(row)].filter(Boolean).join(FACT_SEPARATOR),
      trailing: (row) => <PriceCell row={row} t={t} />,
    }),
    [t, stockWords],
  );

  const addButton = (
    <PermissionGate permission="catalog.manage" command="create_product" feature="inventory">
      {(held) => (
        <Button variant="primary" icon={<Plus />} {...held} onClick={() => open('create')}>
          {t('inventory.products.add')}
        </Button>
      )}
    </PermissionGate>
  );

  return (
    <div className="flex flex-col gap-4">
      {access.can('catalog.manage') ? (
        <div className="flex flex-wrap items-start justify-end gap-2">
          <PermissionGate permission="catalog.manage" command="save_category" feature="inventory">
            {(held) => (
              <Button icon={<FolderTree />} {...held} onClick={() => open('categories')}>
                {t('inventory.products.categories')}
              </Button>
            )}
          </PermissionGate>
          {addButton}
        </div>
      ) : null}
      <FilterBar schema={schema} searchLabel={t('inventory.products.search')} searchPlaceholder={t('inventory.products.searchPlaceholder')} />
      <DataTable
        label={t('screens.inventory.products')}
        data={rows}
        columns={columns}
        schema={schema}
        getRowId={(row) => row.product.id}
        rowLabel={(row) => row.product.name}
        phone={phone}
        onRowOpen={(row) => void navigate(`/inventory/products/${row.product.id}`)}
        status={query.isPending ? 'loading' : query.isError ? 'error' : 'ready'}
        error={error ? { title: error.message, fix: error.hint ?? '' } : undefined}
        onRetry={() => void query.refetch()}
        empty={
          <EmptyState
            headingLevel={2}
            icon={<Package />}
            title={t('inventory.products.empty.title')}
            description={t('inventory.products.empty.description')}
          />
        }
      />
      <ProductFormSheet
        mode={{ kind: 'create' }}
        session={session}
        open={sheet === 'create'}
        onOpenChange={(next) => !next && setSheet(null)}
        onCreated={(productId) => void navigate(`/inventory/products/${productId}`)}
      />
      <CategoriesSheet session={session} open={sheet === 'categories'} onOpenChange={(next) => !next && setSheet(null)} />
    </div>
  );
}
