import { PackageOpen, Printer, ReceiptText } from 'lucide-react';
import { useMemo, useRef, useState, type RefObject } from 'react';
import {
  Button,
  Checkbox,
  DataTable,
  EmptyState,
  FilterBar,
  ImeiChip,
  inRange,
  Money,
  normalizeForSearch,
  normalizeQuery,
  resolvePreset,
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  StatusBadge,
  useCursorRows,
  useShopToday,
  useToast,
  type CursorSource,
  type TableColumn,
  type TableViewSchema,
} from '@/design';
import { useFormat } from '@/i18n';
import { makeLedger, saleMethods, saleStatuses, type Sale, type SaleMethod, type SaleStatus } from './demo-ledger';
import { Caption, Code, GallerySection, Panel } from './gallery-layout';

const statusOptions = (Object.keys(saleStatuses) as SaleStatus[]).map((value) => ({ value, label: saleStatuses[value].label }));
const methodOptions = (Object.keys(saleMethods) as SaleMethod[]).map((value) => ({ value, label: saleMethods[value] }));

/** The ledger's view: in the URL as ?q=…&sort=…&status=…&method=…&day=…. */
const ledgerSchema: TableViewSchema = {
  sortable: ['number', 'customer', 'device', 'day', 'status', 'total'],
  defaultSort: { id: 'number', desc: true },
  filters: [
    { type: 'period', id: 'day', label: 'التاريخ' },
    { type: 'options', id: 'status', label: 'الحالة', options: statusOptions },
    { type: 'options', id: 'method', label: 'طريقة الدفع', options: methodOptions },
  ],
};

const columns: readonly TableColumn<Sale>[] = [
  { id: 'number', header: 'الفاتورة', kind: 'text', value: (sale) => String(sale.number), width: 'minmax(7.5rem, 0.8fr)' },
  { id: 'customer', header: 'العميل', kind: 'text', value: (sale) => sale.customer },
  { id: 'phone', header: 'الجوال', kind: 'text', value: (sale) => sale.phone, hidden: true },
  { id: 'device', header: 'المنتج', kind: 'text', value: (sale) => sale.device, from: 'lg' },
  { id: 'imei', header: 'IMEI', kind: 'imei', value: (sale) => sale.imei, from: 'xl' },
  { id: 'day', header: 'التاريخ', kind: 'date', value: (sale) => sale.day },
  {
    id: 'status',
    header: 'الحالة',
    kind: 'status',
    value: (sale) => sale.status,
    status: (sale) => saleStatuses[sale.status],
  },
  { id: 'method', header: 'طريقة الدفع', kind: 'text', value: (sale) => sale.method, hidden: true, searchable: false },
  { id: 'total', header: 'الإجمالي', kind: 'money', value: (sale) => sale.total },
];

/** The phone row's second line: the day as the app's language writes it, and the status. */
function SaleWhen({ sale }: { sale: Sale }) {
  const format = useFormat();
  return `${format.date(sale.day)}، ${saleStatuses[sale.status].label}`;
}

const phone = {
  primary: (sale: Sale) => `فاتورة ${sale.number} · ${sale.customer}`,
  secondary: (sale: Sale) => <SaleWhen sale={sale} />,
  trailing: (sale: Sale) => <Money halalas={sale.total} decimals="always" />,
};

const rowLabel = (sale: Sale) => `الفاتورة ${sale.number}`;
const rowId = (sale: Sale) => sale.id;

function SaleSheet({ sale, onClose }: { sale: Sale | null; onClose: () => void }) {
  const toast = useToast();
  const format = useFormat();
  return (
    <Sheet open={sale !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent>
        {sale ? (
          <>
            <SheetHeader>
              <SheetTitle>{`فاتورة ${sale.number}`}</SheetTitle>
              <SheetDescription>{`${sale.customer}، ${format.date(sale.day)}`}</SheetDescription>
            </SheetHeader>
            <SheetBody>
              <dl className="flex flex-col">
                <div className="flex items-center justify-between gap-4 border-b border-line py-3">
                  <dt className="text-13 text-ink-2">المنتج</dt>
                  <dd className="text-15 font-medium">{sale.device}</dd>
                </div>
                {sale.imei ? (
                  <div className="flex flex-col gap-2 border-b border-line py-3">
                    <dt className="text-13 text-ink-2">IMEI</dt>
                    <dd>
                      <ImeiChip imei={sale.imei} size="lg" />
                    </dd>
                  </div>
                ) : null}
                <div className="flex items-center justify-between gap-4 border-b border-line py-3">
                  <dt className="text-13 text-ink-2">الحالة</dt>
                  <dd>
                    <StatusBadge tone={saleStatuses[sale.status].tone}>{saleStatuses[sale.status].label}</StatusBadge>
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 border-b border-line py-3">
                  <dt className="text-13 text-ink-2">طريقة الدفع</dt>
                  <dd className="text-15">{saleMethods[sale.method]}</dd>
                </div>
                <div className="flex items-baseline justify-between gap-4 py-3">
                  <dt className="text-15">الإجمالي</dt>
                  <dd className="text-28 font-semibold">
                    <Money halalas={sale.total} />
                  </dd>
                </div>
              </dl>
            </SheetBody>
            <SheetFooter>
              <Button icon={<Printer />} onClick={() => toast.success('طُبع الإيصال')}>
                اطبع الإيصال
              </Button>
            </SheetFooter>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function Ledger() {
  const toast = useToast();
  const today = useShopToday();
  const sales = useMemo(() => makeLedger(2000, today), [today]);
  const [open, setOpen] = useState<Sale | null>(null);
  return (
    <GallerySection
      id="data-table"
      title="DataTable و FilterBar"
      description="2,000 فاتورة في الذاكرة، والبحث والترتيب والفلاتر في الرابط. من 768px جدول برأس ثابت، وتحته قائمة صفوف بلا تمرير جانبي. الأسهم تتنقل بين الخلايا، ومفتاح المسافة يحدد الصف، ومفتاح Enter يفتحه."
    >
      <FilterBar
        schema={ledgerSchema}
        searchLabel="ابحث في الفواتير"
        searchPlaceholder="رقم الفاتورة، أو العميل، أو الجوال، أو IMEI"
      />
      <DataTable
        label="فواتير المبيعات"
        data={sales}
        columns={columns}
        schema={ledgerSchema}
        getRowId={rowId}
        rowLabel={rowLabel}
        phone={phone}
        onRowOpen={setOpen}
        selection={{
          actions: (rows, clear) => (
            <Button
              icon={<Printer />}
              onClick={() => {
                toast.success(rows.length === 1 ? 'طُبع الإيصال' : 'طُبعت الإيصالات');
                clear();
              }}
            >
              اطبع الإيصالات
            </Button>
          ),
        }}
        empty={<EmptyState headingLevel={3} icon={<ReceiptText />} title="لا توجد فواتير بعد" />}
      />
      <SaleSheet sale={open} onClose={() => setOpen(null)} />
    </GallerySection>
  );
}

/** The long ledger's view, under its own keys so it does not share the first table's. */
const serverSchema: TableViewSchema = {
  prefix: 'srv-',
  sortable: ['number', 'customer', 'day', 'total'],
  defaultSort: { id: 'number', desc: true },
  filters: [
    { type: 'period', id: 'day', label: 'التاريخ' },
    { type: 'options', id: 'status', label: 'الحالة', options: statusOptions },
  ],
};

const serverColumns = columns.filter((column) => ['number', 'customer', 'day', 'status', 'total', 'phone'].includes(column.id));

/**
 * A pretend server: 10,000 invoices, searched, filtered and sorted there, 50
 * at a time after 500ms. Its clock is the shop's today (useShopToday()), as a
 * real server's would be.
 */
function useFakeServer(failNextRef: RefObject<boolean>): CursorSource<Sale> {
  const today = useShopToday();
  return useMemo(() => {
    const all = makeLedger(10_000, today, 7);
    return async ({ view, cursor, limit, signal }) => {
      await new Promise((resolve, reject) => {
        const timer = window.setTimeout(resolve, 500);
        signal.addEventListener('abort', () => {
          window.clearTimeout(timer);
          reject(new DOMException('aborted', 'AbortError'));
        });
      });
      if (cursor && failNextRef.current) {
        failNextRef.current = false;
        throw new Error('network');
      }
      const query = normalizeQuery(view.q);
      const statuses = view.options.status;
      const period = view.periods.day;
      const range = period
        ? period.preset === 'custom'
          ? { from: period.from ?? null, to: period.to ?? null }
          : resolvePreset(period.preset, today)
        : null;
      let rows = all.filter(
        (sale) =>
          (!query || normalizeForSearch(`${sale.number}\n${sale.customer}\n${sale.phone}`).includes(query)) &&
          (!statuses?.length || statuses.includes(sale.status)) &&
          (!range || inRange(sale.day, range)),
      );
      const sort = view.sort ?? { id: 'number', desc: true };
      const key = (sale: Sale): string | number =>
        sort.id === 'customer' ? sale.customer : sort.id === 'day' ? sale.day : sort.id === 'total' ? sale.total : sale.number;
      rows = [...rows].sort((a, b) => {
        const x = key(a);
        const y = key(b);
        const order = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'ar');
        return sort.desc ? -order : order;
      });
      const start = cursor ? Number(cursor) : 0;
      const items = rows.slice(start, start + limit);
      return { items, next_cursor: start + limit < rows.length ? String(start + limit) : null };
    };
  }, [failNextRef, today]);
}

function ServerLedger() {
  const failNextRef = useRef(false);
  const [failing, setFailing] = useState(false);
  const source = useFakeServer(failNextRef);
  const rows = useCursorRows(['gallery-ledger'], serverSchema, source);
  return (
    <GallerySection
      id="server-mode"
      title="الوضع الخادمي"
      description="لسجل المبيعات الطويل: الخادم يبحث ويرتب ويرشّح، والصفوف تصل 50 في كل صفحة بمؤشر (Paged<T>)، والصفحة التالية تُطلب قرب النهاية."
    >
      <Panel>
        <label className="-ms-3 flex items-center gap-1 text-15">
          <Checkbox
            checked={failing}
            onCheckedChange={(checked) => {
              failNextRef.current = checked;
              setFailing(checked);
            }}
          />
          اجعل الصفحة التالية تفشل، لرؤية إعادة المحاولة
        </label>
        <Caption>
          <Code>useCursorRows(key, schema, source)</Code> يعطي <Code>data</Code> و<Code>status</Code> و
          <Code>server</Code> للجدول.
        </Caption>
      </Panel>
      <FilterBar schema={serverSchema} searchLabel="ابحث في السجل" searchPlaceholder="رقم الفاتورة، أو العميل، أو الجوال" />
      <DataTable
        label="سجل المبيعات"
        data={rows.data}
        columns={serverColumns}
        schema={serverSchema}
        getRowId={rowId}
        rowLabel={rowLabel}
        phone={phone}
        status={rows.status}
        error={{ title: 'تعذّر تحميل السجل', fix: 'تأكد من الاتصال بالإنترنت، ثم أعد المحاولة.' }}
        onRetry={rows.retry}
        server={rows.server}
        empty={<EmptyState headingLevel={3} icon={<ReceiptText />} title="لا توجد فواتير بعد" />}
      />
    </GallerySection>
  );
}

const stateSchema: TableViewSchema = { prefix: 'state-', sortable: [], filters: [] };
const noSales: Sale[] = [];

function States() {
  return (
    <GallerySection
      id="table-states"
      title="حالات الجدول"
      description="مؤشر تحميل واحد قبل أول صف، والخطأ يقول ما حدث وكيف يُصلح، والفراغ يدل على الخطوة الأولى."
    >
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <DataTable
          label="يحمّل"
          data={noSales}
          columns={columns}
          schema={stateSchema}
          getRowId={rowId}
          rowLabel={rowLabel}
          phone={phone}
          status="loading"
        />
        <DataTable
          label="تعذّر التحميل"
          data={noSales}
          columns={columns}
          schema={stateSchema}
          getRowId={rowId}
          rowLabel={rowLabel}
          phone={phone}
          status="error"
          error={{ title: 'تعذّر تحميل الفواتير', fix: 'تأكد من الاتصال بالإنترنت، ثم أعد المحاولة.' }}
          onRetry={() => undefined}
        />
        <DataTable
          label="فارغ"
          data={noSales}
          columns={columns}
          schema={stateSchema}
          getRowId={rowId}
          rowLabel={rowLabel}
          phone={phone}
          empty={
            <EmptyState
              headingLevel={3}
              icon={<PackageOpen />}
              title="لا توجد فواتير اليوم"
              description="تظهر هنا فواتير اليوم حين تبيع أول منتج."
              action={<Button variant="primary">بيع جديد</Button>}
            />
          }
        />
      </div>
    </GallerySection>
  );
}

/**
 * DataTable and FilterBar on 2,000 rows in memory. On its own page: the
 * table scrolls with the page, so anything under it would sit 112,000px down.
 */
export function ListsDemo() {
  return <Ledger />;
}

/** The table's states, then server mode, whose rows grow at the foot of the page. */
export function ServerListsDemo() {
  return (
    <>
      <States />
      <ServerLedger />
    </>
  );
}
