import { Check, Minus } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import {
  AccessProvider,
  AddonGate,
  Button,
  Money,
  MonthlyPrice,
  PermissionGate,
  ReadOnlyNotice,
  StatusBadge,
  useAccess,
  type StatusTone,
} from '@/design';
import { OWNER_PERMISSION } from '@/domain/access';
import { demoAddons, demoSession, type Persona, type ShopState } from './access-fixtures';
import { Caption, Code, GallerySection, Panel } from './gallery-layout';

const personas: readonly { value: Persona; label: string }[] = [
  { value: 'owner', label: 'المالك' },
  { value: 'cashier', label: 'الكاشير' },
];

const shopStates: readonly { value: ShopState; label: string }[] = [
  { value: 'full', label: 'يعمل' },
  { value: 'repairs_ended', label: 'انتهت الصيانة' },
  { value: 'read_only', label: 'وضع القراءة' },
];

/** Radio buttons drawn as chips, as the theme switch: who looks, and how the shop stands. */
function Choice<Value extends string>({
  legend,
  name,
  options,
  value,
  onChange,
}: {
  legend: string;
  name: string;
  options: readonly { value: Value; label: string }[];
  value: Value;
  onChange: (value: Value) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-13 font-medium text-ink">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <label key={option.value} className="relative">
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              className="peer sr-only"
            />
            <span className="inline-flex h-11 cursor-pointer items-center rounded-12 border border-line bg-panel px-4 text-15 font-medium text-ink-2 transition-colors select-none peer-checked:border-transparent peer-checked:bg-ink peer-checked:text-panel peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus">
              {option.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** What useAccess() answers, for the frame's menu and for screens. */
function AccessAnswers() {
  const access = useAccess();
  const rows: [ReactNode, boolean][] = [
    [<Code key="owner">isOwner</Code>, access.isOwner],
    [<Code key="sell">{"can('pos.sell')"}</Code>, access.can('pos.sell')],
    [<Code key="cost">{"can('cost.view')"}</Code>, access.can('cost.view')],
    [<Code key="repairs">{"entitled('repairs')"}</Code>, access.entitled('repairs')],
    [<Code key="had">{"everHad('repairs')"}</Code>, access.everHad('repairs')],
  ];
  const pair = 'flex items-center justify-between gap-3 rounded-12 border border-line px-3 py-2';
  return (
    <dl className="grid gap-2 text-15 sm:grid-cols-2 lg:grid-cols-3">
      <div className={pair}>
        <dt>
          <Code>mode</Code>
        </dt>
        <dd>
          <Code>{`'${access.mode}'`}</Code>
        </dd>
      </div>
      {rows.map(([label, yes], index) => (
        <div key={index} className={pair}>
          <dt>{label}</dt>
          <dd className={yes ? 'text-ok' : 'text-ink-2'}>
            {yes ? <Check size={18} aria-label="نعم" /> : <Minus size={18} aria-label="لا" />}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const tickets: readonly { number: number; device: string; customer: string; status: string; tone: StatusTone; ready: boolean }[] = [
  { number: 412, device: 'iPhone 15 Pro، تغيير شاشة', customer: 'نورة القحطاني', status: 'جاهز للتسليم', tone: 'ok', ready: true },
  { number: 415, device: 'Galaxy S26 Ultra، بطارية', customer: 'فهد الدوسري', status: 'ينتظر القطعة', tone: 'wait', ready: false },
];

/** «الصيانة»'s board, as a module would put it inside an AddonGate. */
function RepairsBoard() {
  return (
    <div className="flex flex-col gap-4">
      <PermissionGate permission="repairs.intake" command="create_repair_ticket" feature="repairs">
        {(held) => (
          <Button variant="primary" className="self-start" {...held}>
            استلم جهازًا للصيانة
          </Button>
        )}
      </PermissionGate>
      <ul className="flex flex-col gap-2">
        {tickets.map((ticket) => (
          <li key={ticket.number} className="flex flex-wrap items-center gap-3 rounded-12 border border-line p-3">
            <div className="flex min-w-0 flex-1 basis-48 flex-col">
              <p className="text-15 font-semibold">{ticket.device}</p>
              <p className="text-13 text-ink-2">
                {ticket.customer}، التذكرة {ticket.number}
              </p>
            </div>
            <StatusBadge tone={ticket.tone}>{ticket.status}</StatusBadge>
            {ticket.ready ? (
              <PermissionGate permission="repairs.deliver" command="deliver_repair" feature="repairs">
                {(held) => <Button {...held}>سلّم الجهاز</Button>}
              </PermissionGate>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Actions() {
  return (
    <div className="flex flex-col gap-4">
      <PermissionGate permission="pos.sell" command="complete_sale" feature="pos">
        {(held) => (
          <Button variant="primary" className="self-start" {...held}>
            ابدأ البيع
          </Button>
        )}
      </PermissionGate>
      <PermissionGate permission="returns.create" command="create_return" feature="returns">
        {(held, grant) => (
          <div className="flex flex-wrap items-center gap-3">
            <Button {...held}>أرجع الفاتورة 1284</Button>
            {grant.approval ? <StatusBadge tone="wait">بموافقة مدير</StatusBadge> : null}
          </div>
        )}
      </PermissionGate>
      <PermissionGate permission="inventory.adjust" command="adjust_stock" feature="inventory">
        {(held) => (
          <Button className="self-start" {...held}>
            سوِّ المخزون
          </Button>
        )}
      </PermissionGate>
    </div>
  );
}

/**
 * /v2/dev/ui/access: the gates, in the states the screenshots need. Who looks
 * and how the shop stands live in the URL (`?as=cashier&shop=read_only`).
 */
export function AccessDemo() {
  const [params, setParams] = useSearchParams();
  const persona: Persona = params.get('as') === 'cashier' ? 'cashier' : 'owner';
  const shop: ShopState = shopStates.find((state) => state.value === params.get('shop'))?.value ?? 'full';
  const session = useMemo(() => demoSession(persona, shop), [persona, shop]);
  const addons = useMemo(() => demoAddons(persona, shop), [persona, shop]);
  const choose = (key: string, value: string) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.set(key, value);
        return next;
      },
      { replace: true },
    );

  return (
    <AccessProvider session={session} addons={addons}>
      <div className="flex flex-col gap-12">
        <ReadOnlyNotice />
        <GallerySection
          id="access"
          title="AccessProvider وuseAccess"
          description="الإطار يعطيه جلسة get_session وإضافات list_addons، والشاشات تسأله. الخادم يقرر كل أمر، والواجهة تخفي ما سيرفضه فقط. المالك يُعرف بصلاحية billing.manage، فلا يُقرأ اسم الدور."
        >
          <Panel>
            <div className="flex flex-wrap gap-6">
              <Choice legend="من يرى" name="as" options={personas} value={persona} onChange={(value) => choose('as', value)} />
              <Choice legend="المحل" name="shop" options={shopStates} value={shop} onChange={(value) => choose('shop', value)} />
            </div>
            <AccessAnswers />
            <Caption>
              محل بالباقة وإضافة «الصيانة». في وضع القراءة لا يُستحق شيء، فالاستعلامات تعمل والأوامر تتوقف إلا المسموحة (D17).
              وأعلى الصفحة <Code>{'<ReadOnlyNotice>'}</Code>: يضعه الإطار مرة في كل شاشة، فيه السبب وطريق الدفع للمالك.
            </Caption>
          </Panel>
        </GallerySection>

        <GallerySection
          id="addon-gate"
          title="AddonGate"
          description="ما يحتاج ميزة. المالك يرى الإضافة: اسمها، وما تفتحه، وسعرها من list_addons، و«أضف» إلى صفحتها. والموظف يرى أنها غير مفعّلة، بلا أسعار. وإذا انتهت إضافة بقيت بياناتها للقراءة تحت تنبيه."
        >
          <div className="grid gap-4 lg:grid-cols-2">
            <Panel>
              <AddonGate feature="repairs" headingLevel={3}>
                <RepairsBoard />
              </AddonGate>
              <Caption>
                <Code>{'<AddonGate feature="repairs">'}</Code>: المحل عنده «الصيانة». جرّب «انتهت الصيانة»: التسليم يبقى، والاستلام يتوقف.
              </Caption>
            </Panel>
            <Panel>
              <AddonGate feature="accounting" headingLevel={3}>
                <p className="text-15">
                  قيد وردية أمس: <Money halalas={685_000} className="font-semibold" />
                </p>
              </AddonGate>
              <Caption>
                <Code>{'<AddonGate feature="accounting">'}</Code>: المحل لم يضف «المحاسبة». السعر قبل الضريبة، وبجانبه شاملًا
                الضريبة، كلاهما كما يعيده الخادم (D13).
              </Caption>
            </Panel>
          </div>
        </GallerySection>

        <GallerySection
          id="monthly-price"
          title="MonthlyPrice"
          description="سعر من أسعار PIXA كما يقرره D13: قبل الضريبة، وبجانبه شاملًا الضريبة، وكلاهما من الخادم: الشاشة لا تحسب مالًا. للمالك وحده، فالموظف لا تصله أسعار."
        >
          <PermissionGate
            permission={OWNER_PERMISSION}
            fallback={
              <Panel>
                <p className="text-15 text-ink">لا أسعار للكاشير.</p>
                <Caption>
                  الخادم لا يرسل الأسعار إلا لمن عنده <Code>billing.manage</Code>، والشاشات تخفيها بـ
                  <Code>{'<PermissionGate permission="billing.manage">'}</Code>.
                </Caption>
              </Panel>
            }
          >
            <div className="grid gap-4 md:grid-cols-2">
              <Panel title="في صف أو تنبيه">
                <MonthlyPrice net={4_900} withVat={5_635} />
                <MonthlyPrice net={9_900} withVat={11_385} per="لكل فرع شهريًا، قبل الضريبة" />
                <Caption>
                  <Code>size="md"</Code>، و<Code>per</Code> لما يُباع بالكمية، مثل «فرع إضافي».
                </Caption>
              </Panel>
              <Panel title="في عرض أو صفحة إضافة">
                <MonthlyPrice net={4_900} withVat={5_635} size="lg" />
                <MonthlyPrice net={4_900} withVat={null} />
                <Caption>
                  <Code>size="lg"</Code> يتصدر العرض. وبلا السعر شاملًا الضريبة (<Code>{'withVat={null}'}</Code>) يظهر الصافي
                  وحده.
                </Caption>
              </Panel>
            </div>
          </PermissionGate>
        </GallerySection>

        <GallerySection
          id="permission-gate"
          title="PermissionGate"
          description="بلا الصلاحية لا يظهر شيء. ومع الأمر الذي ينفذه، يُمسك الزر حين لا يستطيع المحل تنفيذه الآن: معطّل ويبقى في التركيز، وتحته السبب في سطر. وطريق الخروج مرة في الشاشة، لا تحت كل زر."
        >
          <div className="grid gap-4 md:grid-cols-2">
            <Panel title="أفعال">
              <Actions />
              <Caption>
                الكاشير لا يرى «سوِّ المخزون»، ويرى «أرجع» بموافقة مدير. في وضع القراءة يتوقف البيع، ويبقى الإرجاع.
              </Caption>
            </Panel>
            <Panel title="ما يُرى">
              <p className="flex items-baseline justify-between text-15">
                سعر البيع <Money halalas={539_900} className="font-semibold" />
              </p>
              <PermissionGate permission="cost.view">
                <p className="flex items-baseline justify-between text-15">
                  التكلفة <Money halalas={463_000} className="font-semibold" />
                </p>
              </PermissionGate>
              <Caption>
                <Code>{'<PermissionGate permission="cost.view">'}</Code>: الكاشير لا يرى التكلفة.
              </Caption>
            </Panel>
          </div>
        </GallerySection>
      </div>
    </AccessProvider>
  );
}
