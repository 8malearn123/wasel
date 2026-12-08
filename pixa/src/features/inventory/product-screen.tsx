import { Archive, Pencil, Plus, RotateCcw } from 'lucide-react';
import { useCallback, useId, useMemo, useState, type ReactNode } from 'react';
import { useParams } from 'react-router';
import { useDocumentTitle } from '@/app/frame/frame-hooks';
import { PixaError, useRpcMutation, useRpcQuery } from '@/backend';
import {
  Button,
  ConfirmDialog,
  DataTable,
  Money,
  Notice,
  PageHeader,
  Panel,
  PermissionGate,
  StatusBadge,
  useAccess,
  useToast,
  type PhoneRow,
  type TableColumn,
  type TableViewSchema,
} from '@/design';
import { errorText, useI18n } from '@/i18n';
import { AddOptionsSheet } from './add-options-sheet';
import { FACT_SEPARATOR, optionName } from './catalog';
import { detailsInWords, useInventoryErrorText } from './errors';
import { OptionSheet } from './option-sheet';
import { ProductFormSheet } from './product-form-sheet';
import { RecordPending } from './record-state';
import { useBranches, type BranchName } from './shop';
import { isRecordId, type ProductDetail, type Variant } from './types';
import { useCategories } from './use-categories';
import { NameParts } from './name-parts';

/**
 * A product's page (/inventory/products/:id, get_product): what it is, its
 * options with their prices and stock in every branch (D32: lookups span
 * every branch), and its cost for cost.view. Its sheets edit it, add
 * options, open one, and archive it.
 */
export function ProductScreen() {
  const { id = '' } = useParams();
  const { t, language } = useI18n();
  const valid = isRecordId(id);
  const query = useRpcQuery<ProductDetail>('get_product', { product_id: id }, { enabled: valid });
  const queryError = useInventoryErrorText(query.error);
  useDocumentTitle(query.data?.product.name ?? t('screens.pages.product'));
  const back = { to: '/inventory/products', label: t('screens.inventory.products') };

  if (query.data) return <ProductPage detail={query.data} back={back} />;
  return (
    <RecordPending
      title={t('screens.pages.product')}
      back={back}
      error={valid ? queryError : errorText('not_found', { entity: 'product' }, language)}
      onRetry={valid && query.error?.key !== 'not_found' ? () => void query.refetch() : undefined}
    />
  );
}

type SheetState = { kind: 'edit' | 'add'; session: number } | { kind: 'option'; session: number; variantId: string } | null;

function ProductPage({ detail, back }: { detail: ProductDetail; back: { to: string; label: string } }) {
  const { t, language } = useI18n();
  const toast = useToast();
  const access = useAccess();
  const categories = useCategories();
  const { product, stock } = detail;
  const [sheet, setSheet] = useState<SheetState>(null);
  const [session, setSession] = useState(0);
  const next = () => {
    setSession(session + 1);
    return session + 1;
  };
  const archive = useRpcMutation('archive_catalog_item');
  const separator = FACT_SEPARATOR;

  const setArchived = async (archived: boolean) => {
    try {
      await archive.mutateAsync({ entity: 'product', id: product.id, archived });
      toast.success(archived ? t('inventory.product.archive.done') : t('inventory.product.restore.done'));
    } catch (error) {
      const pixa = PixaError.from(error);
      const text = errorText(pixa.key, detailsInWords(pixa.details, t), language);
      toast.error(text.message, text.hint ?? '');
      throw error;
    }
  };

  const onHand = stock.reduce((sum, row) => sum + row.on_hand, 0);
  const counted = product.kind === 'device' ? t('counts.devices', { count: onHand }) : t('counts.items', { count: onHand });
  const eyebrow = [t(`inventory.kinds.${product.kind}`), categories.path(product.category_id), product.brand].filter(Boolean).join(separator);

  return (
    <>
      <PageHeader
        className="py-2"
        back={back}
        eyebrow={eyebrow}
        title={<span dir="auto">{product.name}</span>}
        description={product.tracking === 'none' ? undefined : t('inventory.product.inStock', { stock: counted })}
        actions={
          <>
            <PermissionGate permission="catalog.manage" command="update_product" feature="inventory">
              {(held) => (
                <Button icon={<Pencil />} {...held} onClick={() => setSheet({ kind: 'edit', session: next() })}>
                  {t('inventory.product.edit')}
                </Button>
              )}
            </PermissionGate>
            <PermissionGate permission="catalog.manage" command="archive_catalog_item" feature="inventory">
              {(held) =>
                product.archived ? (
                  <Button icon={<RotateCcw />} {...held} loading={archive.isPending} onClick={() => void setArchived(false).catch(() => undefined)}>
                    {t('inventory.product.restore.label')}
                  </Button>
                ) : (
                  <ConfirmDialog
                    trigger={
                      <Button icon={<Archive />} {...held}>
                        {t('inventory.product.archive.label')}
                      </Button>
                    }
                    title={t('inventory.product.archiveConfirm.title', { name: product.name })}
                    description={t('inventory.product.archiveConfirm.description')}
                    confirmLabel={t('inventory.product.archive.label')}
                    onConfirm={() => setArchived(true)}
                  />
                )
              }
            </PermissionGate>
          </>
        }
      />
      {product.archived ? <Notice tone="wait" title={t('inventory.product.archivedNotice')} /> : null}

      <OptionsSection
        detail={detail}
        onOpen={(variant) => setSheet({ kind: 'option', session: next(), variantId: variant.id })}
        onAdd={product.archived ? null : () => setSheet({ kind: 'add', session: next() })}
        showCost={access.can('cost.view')}
      />
      <ProductDetails detail={detail} />

      <ProductFormSheet
        mode={{ kind: 'edit', product }}
        session={sheet?.kind === 'edit' ? sheet.session : 0}
        open={sheet?.kind === 'edit'}
        onOpenChange={(open) => !open && setSheet(null)}
      />
      <AddOptionsSheet
        detail={detail}
        session={sheet?.kind === 'add' ? sheet.session : 0}
        open={sheet?.kind === 'add'}
        onOpenChange={(open) => !open && setSheet(null)}
      />
      <OptionSheet
        detail={detail}
        variantId={sheet?.kind === 'option' ? sheet.variantId : null}
        session={sheet?.kind === 'option' ? sheet.session : 0}
        open={sheet?.kind === 'option'}
        onOpenChange={(open) => !open && setSheet(null)}
      />
    </>
  );
}

/** The options' table keeps its sort in the address under its own prefix. */
const OPTION_PREFIX = 'o.';

/** The branches a product's stock is shown in: those with a row, then the shop's others, in the shop's order. */
function stockBranches(all: readonly BranchName[], stock: ProductDetail['stock']): BranchName[] {
  const held = new Set(stock.map((row) => row.branch_id));
  const listed = all.filter((branch) => held.has(branch.id) || all.length <= 4);
  // A branch with stock that the shop's list lacks (closed since): by its id's name, still counted.
  for (const id of held) if (!listed.some((branch) => branch.id === id)) listed.push({ id, name: '' });
  return listed;
}

function OptionsSection({
  detail,
  onOpen,
  onAdd,
  showCost,
}: {
  detail: ProductDetail;
  onOpen: (variant: Variant) => void;
  onAdd: (() => void) | null;
  showCost: boolean;
}) {
  const { t } = useI18n();
  const branches = useBranches();
  const headingId = useId();
  const { product, variants, stock } = detail;
  const tracked = product.tracking !== 'none';
  const separator = FACT_SEPARATOR;

  const onHandOf = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of stock) map.set(`${row.variant_id}:${row.branch_id}`, row.on_hand);
    return (variantId: string, branchId: string) => map.get(`${variantId}:${branchId}`) ?? 0;
  }, [stock]);
  const shownBranches = useMemo(() => (tracked ? stockBranches(branches.all, stock) : []), [tracked, branches.all, stock]);

  const schema = useMemo<TableViewSchema>(
    () => ({
      prefix: OPTION_PREFIX,
      sortable: ['option', 'sku', 'price', 'cost', ...shownBranches.map((_, index) => `stock${index}`)],
      filters: [],
    }),
    [shownBranches],
  );

  const name = useCallback((variant: Variant) => optionName(variant, separator) ?? t('inventory.product.onlyOption'), [t, separator]);
  const columns = useMemo<TableColumn<Variant>[]>(() => {
    const list: TableColumn<Variant>[] = [
      {
        id: 'option',
        header: t('inventory.product.columns.option'),
        kind: 'text',
        value: name,
        cell: (variant) => (
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate">
              <NameParts text={name(variant)} />
            </span>
            {variant.archived ? <StatusBadge tone="neutral">{t('inventory.option.archived')}</StatusBadge> : null}
          </span>
        ),
        width: 'minmax(12rem, 3fr)',
      },
      {
        id: 'sku',
        header: t('inventory.product.columns.sku'),
        kind: 'text',
        value: (variant) => variant.sku,
        cell: (variant) => (
          <span dir="ltr" className="truncate">
            {variant.sku}
          </span>
        ),
        width: 'minmax(8rem, 1fr)',
        from: 'lg',
      },
      { id: 'price', header: t('inventory.product.columns.price'), kind: 'money', value: (variant) => variant.price },
    ];
    shownBranches.forEach((branch, index) => {
      list.push({
        id: `stock${index}`,
        header: branch.name,
        kind: 'number',
        value: (variant) => onHandOf(variant.id, branch.id),
        // Room for the branch's name over its figures.
        width: 'minmax(7.5rem, 1fr)',
        // Beyond the third branch, as the table has room.
        from: index < 3 ? undefined : 'xl',
      });
    });
    if (showCost) {
      list.push({ id: 'cost', header: t('inventory.product.columns.cost'), kind: 'money', value: (variant) => variant.avg_cost, from: 'lg' });
    }
    return list;
  }, [t, name, shownBranches, onHandOf, showCost]);

  const phone = useMemo<PhoneRow<Variant>>(
    () => ({
      primary: (variant) => (
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate">
            <NameParts text={name(variant)} />
          </span>
          {variant.archived ? <StatusBadge tone="neutral">{t('inventory.option.archived')}</StatusBadge> : null}
        </span>
      ),
      secondary: tracked
        ? (variant) =>
            shownBranches
              .map((branch) => t('inventory.product.branchStock', { branch: branch.name, count: onHandOf(variant.id, branch.id) }))
              .join(separator)
        : undefined,
      trailing: (variant) => <Money halalas={variant.price} decimals="always" />,
    }),
    [t, name, separator, tracked, shownBranches, onHandOf],
  );

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 id={headingId} className="text-17 font-semibold text-ink">
          {t('inventory.product.options')}
        </h2>
        {onAdd ? (
          <PermissionGate permission="catalog.manage" command="save_variant" feature="inventory">
            {(held) => (
              <Button variant="primary" icon={<Plus />} {...held} onClick={onAdd}>
                {t('inventory.product.addOptions')}
              </Button>
            )}
          </PermissionGate>
        ) : null}
      </div>
      <DataTable
        label={t('inventory.product.options')}
        data={variants}
        columns={columns}
        schema={schema}
        getRowId={(variant) => variant.id}
        rowLabel={name}
        phone={phone}
        onRowOpen={onOpen}
      />
    </section>
  );
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-line py-2 last:border-b-0">
      <dt className="text-13 text-ink-2">{label}</dt>
      <dd className="min-w-0 text-15 text-ink">{children}</dd>
    </div>
  );
}

function ProductDetails({ detail }: { detail: ProductDetail }) {
  const { t } = useI18n();
  const categories = useCategories();
  const { product } = detail;
  const category = categories.path(product.category_id);
  return (
    <div className="@container">
      <Panel title={t('inventory.product.details')}>
        <dl className="grid gap-x-8 @prose:grid-cols-2">
          <DetailRow label={t('inventory.product.fields.kind')}>{t(`inventory.kinds.${product.kind}`)}</DetailRow>
          {product.brand ? (
            <DetailRow label={t('inventory.product.fields.brand')}>
              <span dir="auto">{product.brand}</span>
            </DetailRow>
          ) : null}
          {product.model ? (
            <DetailRow label={t('inventory.product.fields.model')}>
              <span dir="auto">{product.model}</span>
            </DetailRow>
          ) : null}
          <DetailRow label={t('inventory.product.fields.category')}>{category ?? t('inventory.products.noCategory')}</DetailRow>
          <DetailRow label={t('inventory.product.fields.tracking')}>{t(`inventory.tracking.${product.tracking}`)}</DetailRow>
          <DetailRow label={t('inventory.product.fields.warranty')}>
            {t('inventory.product.warrantyMonths', { count: product.warranty_months ?? 0 })}
          </DetailRow>
          {product.tac_codes.length > 0 ? (
            <DetailRow label={t('inventory.product.fields.tac')}>
              <span dir="ltr" className="tabular-nums">
                {product.tac_codes.join(', ')}
              </span>
            </DetailRow>
          ) : null}
        </dl>
      </Panel>
    </div>
  );
}
