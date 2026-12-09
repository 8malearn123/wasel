import { useState } from 'react';
import { ArrowLeftRight, Clock, Ellipsis, Pencil, Printer, ReceiptText, RotateCw, Share2, User } from 'lucide-react';
import {
  Button,
  buttonClasses,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  ErrorState,
  IconButton,
  ImeiChip,
  LifeLine,
  Money,
  MoneySurface,
  Notice,
  Panel as RecordPanel,
  Spinner,
  StatGroup,
  StatTile,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  type LifeLineEvent,
} from '@/design';
import { cn } from '@/lib/utils';
import { Caption, Code, GallerySection, Panel } from './gallery-layout';

/** The drawer on «اليوم» (the board's today screen). */
function Drawer() {
  return (
    <MoneySurface aria-labelledby="drawer-title" className="flex flex-col">
      <h3 id="drawer-title" className="text-15 font-normal text-on-navy-2">
        مبيعات اليوم
      </h3>
      <p className="mt-1 text-40 font-semibold">
        <Money halalas={1842000} />
      </p>
      <p className="text-13 text-on-navy-up">أعلى من أمس بـ12%</p>
      <StatGroup columns={3} className="mt-4 border-t border-navy-3 pt-4">
        <StatTile label="الفواتير" value="23" />
        <StatTile label="الربح" value={<Money halalas={231000} />} />
        <StatTile label="في الدرج" value={<Money halalas={685000} />} />
      </StatGroup>
      <p className="mt-4 flex items-center gap-2 text-13 text-on-navy-2">
        <Clock size={16} />
        وردية فهد مفتوحة منذ 9:02 ص
      </p>
    </MoneySurface>
  );
}

const cart = [
  { name: 'iPhone 17 Pro Max', sub: '256GB، فضي', imei: '354918276630142', halalas: 534900 },
  { name: 'AirPods Pro 3', sub: 'Apple', halalas: 99900 },
  { name: 'لزقة شاشة زجاج × 2', sub: 'iPhone 17 Pro Max، 49 للقطعة', halalas: 9800 },
] as const;

/** The sale's ticket: the cart, its total and the payment (the board's iPad sale). */
function Ticket() {
  return (
    <MoneySurface aria-labelledby="ticket-title" className="flex flex-col gap-4">
      <h3 id="ticket-title" className="sr-only">
        السلة
      </h3>
      <div className="flex items-center gap-3 rounded-12 bg-navy-2 py-1 ps-3">
        <User />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="text-15 font-semibold">عبدالله</span>
          <span dir="ltr" className="self-start text-13 text-on-navy-2 tabular-nums">
            05•• ••• 471
          </span>
        </div>
        <Button variant="quiet">تغيير</Button>
      </div>
      <ul className="flex flex-col">
        {cart.map((line) => (
          <li key={line.name} className="flex items-start gap-3 border-b border-navy-3 py-3">
            <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
              <span className="text-15 font-semibold">{line.name}</span>
              <span className="text-13 text-on-navy-2">{line.sub}</span>
              {'imei' in line ? <ImeiChip imei={line.imei} /> : null}
            </div>
            <Money halalas={line.halalas} className="font-semibold" />
          </li>
        ))}
      </ul>
      <dl className="flex flex-col gap-1 text-15 text-on-navy-2">
        <div className="flex justify-between gap-4">
          <dt>المجموع</dt>
          <dd>
            <Money halalas={644600} />
          </dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt>خصم، وافق عليه عبدالرحمن</dt>
          <dd>
            <Money halalas={-10000} />
          </dd>
        </div>
        <div className="mt-2 flex items-baseline justify-between gap-4 text-on-navy">
          <dt className="text-17">الإجمالي</dt>
          <dd className="text-40 font-semibold">
            <Money halalas={634600} />
          </dd>
        </div>
      </dl>
      <p className="-mt-3 text-13 text-on-navy-2">
        يشمل ضريبة القيمة المضافة 15%: <Money halalas={82774} />
      </p>
      <Tabs defaultValue="mada">
        <TabsList aria-label="طريقة الدفع" className="grid grid-cols-3">
          <TabsTrigger value="cash" className="justify-center">
            نقد
          </TabsTrigger>
          <TabsTrigger value="mada" className="justify-center">
            مدى
          </TabsTrigger>
          <TabsTrigger value="split" className="justify-center">
            تقسيم الدفع
          </TabsTrigger>
        </TabsList>
        <TabsContent value="cash" className="text-13 text-on-navy-2">
          اكتب المبلغ المستلم، ويظهر الباقي.
        </TabsContent>
        <TabsContent value="mada" className="text-13 text-on-navy-2">
          ادفع بالبطاقة على جهاز مدى، ثم أكّد هنا.
        </TabsContent>
        <TabsContent value="split" className="text-13 text-on-navy-2">
          قسّم الإجمالي بين النقد والبطاقة.
        </TabsContent>
      </Tabs>
      <Button variant="primary" size="lg" block>
        ادفع <Money halalas={634600} />
      </Button>
    </MoneySurface>
  );
}

function MoneySurfaces() {
  return (
    <GallerySection
      id="money-surface"
      title="سطح المال"
      description="الكحلي للمال وحده: الدرج، والسلة، والإجمالي، وفاتورة الاشتراك. وفي الشاشة سطح واحد فقط، وهنا اثنان للعرض. داخله تتحول الأزرار والتبويبات والأرقام إلى ألوانها على الكحلي."
    >
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Drawer />
        <Ticket />
      </div>
    </GallerySection>
  );
}

function PageParts() {
  return (
    <GallerySection
      id="page"
      title="أجزاء الصفحة"
      description="PageHeader في أعلى هذه الصفحة: العنوان في البداية، وأفعال الصفحة في النهاية."
    >
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Panel title="EmptyState">
          <EmptyState
            headingLevel={3}
            icon={<ReceiptText />}
            title="لا توجد فواتير اليوم"
            description="تظهر هنا فواتير اليوم حين تبيع أول منتج."
            action={<Button variant="primary">بيع جديد</Button>}
          />
        </Panel>
        <Panel title="ErrorState">
          <ErrorState
            headingLevel={3}
            title="تعذّر تحميل الفواتير"
            fix="تأكد من الاتصال بالإنترنت، ثم أعد المحاولة."
            action={<Button icon={<RotateCw />}>أعد المحاولة</Button>}
          />
        </Panel>
        <Panel title="Spinner" className="md:col-span-2 xl:col-span-1">
          <div className="flex items-center gap-6">
            <Spinner size="sm" />
            <Spinner size="md" />
            <Spinner size="lg" />
          </div>
          <Caption>
            مؤشر التحميل الوحيد، بحالة <Code>role=&quot;status&quot;</Code> واسم يُقرأ. ويقف مع «تقليل الحركة».
          </Caption>
        </Panel>
      </div>
    </GallerySection>
  );
}

function RecordParts() {
  return (
    <GallerySection
      id="record"
      title="أقسام السجل والتنبيهات"
      description="صفحة السجل (جهاز، صنف، فاتورة) أقسام على لوحات: لكل قسم عنوانه وأفعاله. والتنبيه رسالة داخل الصفحة أو الورقة بلون حالته."
    >
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <RecordPanel title="التفاصيل" actions={<Button icon={<Pencil />}>عدّل</Button>}>
          <dl className="flex flex-col">
            <div className="flex min-h-11 items-center justify-between gap-4 border-b border-line py-2">
              <dt className="text-13 text-ink-2">جديد أو مستعمل</dt>
              <dd className="text-15 text-ink">مستعمل، الدرجة A</dd>
            </div>
            <div className="flex min-h-11 items-center justify-between gap-4 py-2">
              <dt className="text-13 text-ink-2">صحة البطارية</dt>
              <dd className="text-15 text-ink">87%</dd>
            </div>
          </dl>
          <Caption>
            Panel قسم باسم عنوانه لقارئ الشاشة (<Code>h2</Code>، و<Code>headingLevel=&#123;3&#125;</Code> داخل قسم آخر)، وأفعاله في نهاية
            سطر العنوان.
          </Caption>
        </RecordPanel>
        <Panel title="Notice">
          <Notice title="يُصحَّح الرقم في فرع الجهاز: انتقل إلى فرع الملز لتصحيحه." />
          <Notice tone="wait" title="هذا الصنف مؤرشف." description="لا يظهر في البيع ولا في الاستلام حتى تعيده." />
          <Notice
            tone="bad"
            alert
            title="عدّل شخص آخر هذا السجل قبلك."
            description="حدّث الصفحة وأعد التعديل."
            action={<Button icon={<RotateCw />}>حدّث</Button>}
          />
          <Caption>
            <Code>neutral</Code> لما يُعرف قبل الفعل، و<Code>wait</Code> لما يوقف الصفحة، و<Code>bad</Code> لما فشل بعد فعل، مع{' '}
            <Code>alert</Code> فيُقرأ فور ظهوره. أخطاء الصفحة نفسها لـErrorState، وأخطاء الحقل لـField.
          </Caption>
        </Panel>
      </div>
    </GallerySection>
  );
}

const life: readonly LifeLineEvent[] = [
  {
    id: 'buy',
    label: 'شراء',
    title: 'شراء من عميل',
    date: '12 نوفمبر',
    dateTime: '2026-11-12',
    detail: (
      <>
        بـ<Money halalas={210000} />، سجّله فهد. رقم هوية البائع محفوظ.
      </>
    ),
  },
  {
    id: 'check',
    label: 'فحص',
    title: 'فحص',
    date: '12 نوفمبر',
    dateTime: '2026-11-12',
    detail: 'البطارية 87%، والشاشة أصلية، وFace ID يعمل.',
  },
  {
    id: 'repair',
    label: 'صيانة',
    title: 'صيانة',
    date: '14 نوفمبر',
    dateTime: '2026-11-14',
    detail: (
      <>
        تغيير البطارية في التذكرة 388، بتكلفة <Money halalas={18000} />.
      </>
    ),
  },
  {
    id: 'transfer',
    label: 'تحويل',
    title: 'تحويل',
    date: '20 نوفمبر',
    dateTime: '2026-11-20',
    detail: 'من فرع النسيم إلى فرع العليا، التحويل 51.',
  },
  {
    id: 'list',
    label: 'عرض',
    title: 'عرض للبيع',
    date: '21 نوفمبر',
    dateTime: '2026-11-21',
    detail: (
      <>
        بسعر <Money halalas={279900} />.
      </>
    ),
  },
];

function DeviceLife() {
  return (
    <GallerySection
      id="lifeline"
      title="سيرة الجهاز"
      description="العنصر المميز الوحيد: كل حدث مربع ممتلئ من مربعات الشعار، والخطوة القادمة مربع فارغ. والمربعات لسيرة الجهاز وحدها."
    >
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Panel title="iPhone 15 Pro، مستعمل">
          <LifeLine events={life} next={{ label: 'بيع', title: 'البيع', detail: 'لم يُبع بعد' }} />
        </Panel>
        <Panel title="حياة طويلة">
          <LifeLine
            events={[
              ...life,
              ...life.map((event) => ({ ...event, id: `${event.id}-again`, date: '2 ديسمبر', dateTime: '2026-12-02' })),
            ]}
            next={{ label: 'بيع', title: 'البيع', detail: 'لم يُبع بعد' }}
          />
          <Caption>أكثر من 7 خطوات: المسار يرسم الأولى، ثم «+n»، ثم الأخيرة. والقائمة تحته فيها كل حدث.</Caption>
        </Panel>
        <Panel title="بعد البيع">
          <LifeLine
            events={[
              ...life.slice(0, 2),
              {
                id: 'sale',
                label: 'بيع',
                title: 'بيع',
                date: '3 ديسمبر',
                dateTime: '2026-12-03',
                detail: 'في الفاتورة 1284، بضمان سنة.',
              },
            ]}
          />
        </Panel>
      </div>
    </GallerySection>
  );
}

const STATUSES = ['في المخزون', 'محجوز', 'في الصيانة', 'معطوب'] as const;

/** DropdownMenuCheckboxItem: several of a list, ticked in one go. */
function StatusPicks() {
  const [picked, setPicked] = useState<readonly string[]>(['في المخزون']);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={buttonClasses()}>الحالة: {picked.length > 0 ? picked.join('، ') : 'الكل'}</DropdownMenuTrigger>
      <DropdownMenuContent>
        {STATUSES.map((status) => (
          <DropdownMenuCheckboxItem
            key={status}
            checked={picked.includes(status)}
            onCheckedChange={(checked) => setPicked((now) => (checked ? [...now, status] : now.filter((item) => item !== status)))}
          >
            {status}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function FloatingLayers() {
  return (
    <GallerySection
      id="floating"
      title="الطبقات العائمة"
      description="من shadcn/ui على Base UI، بألوان PIXA: الظل الوحيد، والزاوية 22 للأوراق، والتركيز يدخل ويبقى ويعود."
    >
      <div className="grid gap-4 md:grid-cols-3">
        <Panel title="Dialog">
          <Dialog>
            <DialogTrigger className={cn(buttonClasses(), 'self-start')}>أقفل الوردية</DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>أقفل وردية فهد؟</DialogTitle>
                <DialogDescription>
                  تعدّ الدرج بعد الإقفال، ولا تُفتح الوردية بعده. في الدرج الآن <Money halalas={685000} />.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <DialogClose className={buttonClasses()}>إلغاء</DialogClose>
                <DialogClose className={buttonClasses({ variant: 'primary' })}>أقفل الوردية</DialogClose>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </Panel>
        <Panel title="DropdownMenu">
          <DropdownMenu>
            <DropdownMenuTrigger aria-label="المزيد" className={buttonClasses({ iconOnly: true })}>
              <Ellipsis />
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuGroup>
                <DropdownMenuLabel>الجهاز</DropdownMenuLabel>
                <DropdownMenuItem icon={<Printer />}>اطبع الملصق</DropdownMenuItem>
                <DropdownMenuItem icon={<ArrowLeftRight />}>انقل إلى فرع آخر</DropdownMenuItem>
                <DropdownMenuItem icon={<Share2 />}>شارك رابط الجهاز</DropdownMenuItem>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem icon={<Pencil />} disabled>
                عدّل سعر التكلفة
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <StatusPicks />
          <Caption>وبمربعات: يختار المرء منها ما شاء، والقائمة باقية حتى يغلقها، كقوائم الفلاتر.</Caption>
        </Panel>
        <Panel title="Tooltip">
          <Tooltip>
            <TooltipTrigger render={<IconButton variant="secondary" label="اطبع" icon={<Printer />} />} />
            <TooltipContent>اطبع</TooltipContent>
          </Tooltip>
          <Caption>تلميح بصري فقط: الزر يحمل اسمه لقارئ الشاشة واللمس.</Caption>
        </Panel>
        <Panel title="Tabs" className="md:col-span-3">
          <Tabs defaultValue="all">
            <TabsList aria-label="الفئات">
              <TabsTrigger value="all">الكل</TabsTrigger>
              <TabsTrigger value="devices">أجهزة</TabsTrigger>
              <TabsTrigger value="used">مستعمل</TabsTrigger>
              <TabsTrigger value="accessories">إكسسوارات</TabsTrigger>
              <TabsTrigger value="parts">قطع وخدمات</TabsTrigger>
            </TabsList>
            <TabsContent value="all" className="text-15 text-ink-2">
              9 منتجات في فرع العليا.
            </TabsContent>
            <TabsContent value="devices" className="text-15 text-ink-2">
              4 أجهزة جديدة.
            </TabsContent>
            <TabsContent value="used" className="text-15 text-ink-2">
              جهاز مستعمل واحد، فحصه مكتمل.
            </TabsContent>
            <TabsContent value="accessories" className="text-15 text-ink-2">
              4 إكسسوارات، واحد منها قارب على النفاد.
            </TabsContent>
            <TabsContent value="parts" className="text-15 text-ink-2">
              لا توجد قطع بعد.
            </TabsContent>
          </Tabs>
        </Panel>
      </div>
    </GallerySection>
  );
}

/** Money surfaces, page parts, the device's life, and floating layers. */
export function SurfacesDemo() {
  return (
    <>
      <MoneySurfaces />
      <PageParts />
      <RecordParts />
      <DeviceLife />
      <FloatingLayers />
    </>
  );
}
