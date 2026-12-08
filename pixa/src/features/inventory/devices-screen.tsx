import { Smartphone } from 'lucide-react';
import { useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router';
import { rpcKey, useActor, usePort, useShopScope, withShopScope, type RpcParams } from '@/backend';
import {
  DataTable,
  EmptyState,
  FilterBar,
  formatImei,
  ImeiChip,
  Money,
  Notice,
  toAsciiDigits,
  useAccess,
  useCursorRows,
  useTableView,
  type CursorSource,
  type PhoneRow,
  type TableColumn,
  type TableFilter,
  type TableViewSchema,
} from '@/design';
import { UNIT_STATUS_TONES, UNIT_STATUSES } from '@/domain/statuses';
import { businessDayOf, useI18n } from '@/i18n';
import { FACT_SEPARATOR } from './catalog';
import { useInventoryErrorText } from './errors';
import { useBranches } from './shop';
import { CONDITIONS, type ListedUnit, type Paged } from './types';
import { NameParts } from './name-parts';

/** list_units searches from 4 characters of an IMEI or a serial number. */
const MIN_QUERY = 4;

/** The search as list_units takes it: Latin digits, trimmed. */
function queryOf(q: string): string {
  return toAsciiDigits(q).trim();
}

/**
 * «الأجهزة»: every device of the shop, each by its number, newest first
 * (list_units, in pages). A lookup, so every branch by default (D32); the
 * branch filter narrows to one of the member's own, the only ones the
 * database takes. A row opens the device's page.
 */
export function DevicesScreen() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const access = useAccess();
  const branches = useBranches();
  const showCost = access.can('cost.view');
  const separator = FACT_SEPARATOR;

  const schema = useMemo<TableViewSchema>(() => {
    const filters: TableFilter[] = [
      {
        type: 'options',
        id: 'status',
        label: t('inventory.devices.filters.status'),
        options: UNIT_STATUSES.map((status) => ({ value: status, label: t(`statuses.unit.${status}`) })),
      },
    ];
    // One branch in the shop: nothing to filter by.
    if (branches.all.length > 1) {
      filters.push({
        type: 'options',
        id: 'branch',
        label: t('inventory.devices.filters.branch'),
        options: branches.mine.map((branch) => ({ value: branch.id, label: branch.name })),
        single: { all: t('inventory.devices.filters.allBranches') },
      });
    }
    filters.push({
      type: 'options',
      id: 'condition',
      label: t('inventory.devices.filters.condition'),
      options: CONDITIONS.map((condition) => ({ value: condition, label: t(`inventory.conditions.${condition}`) })),
      single: { all: t('inventory.devices.filters.anyCondition') },
    });
    return { sortable: [], filters };
  }, [t, branches.all.length, branches.mine]);

  const port = usePort();
  const scope = useShopScope();
  const actor = useActor();
  const key = useMemo(() => rpcKey('list_units', withShopScope('list_units', {}, scope), actor), [scope, actor]);
  const source = useCallback<CursorSource<ListedUnit>>(
    async ({ view, cursor, limit }) => {
      const q = queryOf(view.q);
      // Too short to search: nothing asked, and the screen says why.
      if (q.length > 0 && q.length < MIN_QUERY) return { items: [], next_cursor: null };
      const status = view.options.status;
      const condition = view.options.condition?.[0];
      const params: RpcParams = {
        // Every branch unless one is picked (D32).
        branch_id: view.options.branch?.[0] ?? null,
        page: cursor === null ? { limit } : { limit, cursor },
        ...(status ? { status: [...status] } : {}),
        ...(condition ? { condition } : {}),
        ...(q ? { q } : {}),
      };
      return (await port.rpc<Paged<ListedUnit>>('list_units', withShopScope('list_units', params, scope))).data;
    },
    [port, scope],
  );
  const rows = useCursorRows(key, schema, source, { networkMode: port.networkMode });
  const error = useInventoryErrorText(rows.error);
  const [view] = useTableView(schema);
  const query = queryOf(view.q);
  const tooShort = query.length > 0 && query.length < MIN_QUERY;

  const statusOf = useCallback(
    (row: ListedUnit) => ({ tone: UNIT_STATUS_TONES[row.status], label: t(`statuses.unit.${row.status}`) }),
    [t],
  );

  const columns = useMemo<TableColumn<ListedUnit>[]>(() => {
    const list: TableColumn<ListedUnit>[] = [
      {
        id: 'number',
        header: t('inventory.devices.columns.number'),
        kind: 'imei',
        sortable: false,
        value: (row) => row.imei1 ?? row.serial_no,
        // A device without an IMEI (a serialized part) by its serial number.
        cell: (row) =>
          row.imei1 ? (
            <ImeiChip imei={row.imei1} className="bg-transparent" />
          ) : (
            <span dir="ltr" className="truncate tabular-nums">
              {row.serial_no}
            </span>
          ),
        interactive: (row) => row.imei1 !== null,
      },
      {
        id: 'device',
        header: t('inventory.devices.columns.device'),
        kind: 'text',
        sortable: false,
        value: (row) => row.label,
        cell: (row) => (
          <span className="truncate">
            <NameParts text={row.label} />
          </span>
        ),
        width: 'minmax(12rem, 3fr)',
      },
      {
        id: 'status',
        header: t('inventory.devices.columns.status'),
        kind: 'status',
        sortable: false,
        value: (row) => row.status,
        status: statusOf,
      },
      {
        id: 'price',
        header: t('inventory.devices.columns.price'),
        kind: 'money',
        sortable: false,
        value: (row) => row.price,
      },
    ];
    // Where it is, in a shop of several branches, as the table has room (the phone's rows say it too).
    if (branches.all.length > 1) {
      list.splice(3, 0, {
        id: 'branch',
        header: t('inventory.devices.columns.branch'),
        kind: 'text',
        sortable: false,
        value: (row) => branches.name(row.branch_id),
        width: 'minmax(8rem, 1fr)',
        from: 'lg',
      });
    }
    list.push({
      id: 'received',
      header: t('inventory.devices.columns.received'),
      kind: 'date',
      sortable: false,
      value: (row) => businessDayOf(row.created_at),
      from: 'xl',
    });
    if (showCost) {
      list.push({
        id: 'cost',
        header: t('inventory.devices.columns.cost'),
        kind: 'money',
        sortable: false,
        value: (row) => row.cost,
        from: 'xl',
      });
    }
    return list;
  }, [t, branches, showCost, statusOf]);

  const phone = useMemo<PhoneRow<ListedUnit>>(
    () => ({
      primary: (row) => <NameParts text={row.label} />,
      // As the gallery's lists: its status in words, then its number and where it is; its price at the end.
      secondary: (row) => (
        <>
          {statusOf(row).label}
          {separator}
          <span dir="ltr" className="tabular-nums">
            {row.imei1 ? formatImei(row.imei1) : row.serial_no}
          </span>
          {branches.all.length > 1 ? `${separator}${branches.name(row.branch_id)}` : null}
        </>
      ),
      trailing: (row) => <Money halalas={row.price} decimals="always" />,
    }),
    [branches, separator, statusOf],
  );

  return (
    <div className="flex flex-col gap-4">
      <FilterBar
        schema={schema}
        searchLabel={t('inventory.devices.search')}
        searchPlaceholder={t('inventory.devices.searchPlaceholder')}
      />
      {tooShort ? (
        <Notice title={t('inventory.devices.shortQuery')} />
      ) : (
        <DataTable
          label={t('screens.inventory.devices')}
          data={rows.data}
          columns={columns}
          schema={schema}
          getRowId={(row) => row.id}
          rowLabel={(row) => `${row.label}${separator}${row.imei1 ?? row.serial_no ?? ''}`}
          phone={phone}
          onRowOpen={(row) => void navigate(`/inventory/units/${row.id}`)}
          status={rows.status}
          error={error ? { title: error.message, fix: error.hint ?? '' } : undefined}
          onRetry={rows.retry}
          server={rows.server}
          empty={
            <EmptyState
              headingLevel={2}
              icon={<Smartphone />}
              title={t('inventory.devices.empty.title')}
              description={t('inventory.devices.empty.description')}
            />
          }
        />
      )}
    </div>
  );
}
