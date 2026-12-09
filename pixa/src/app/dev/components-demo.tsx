import { ArrowLeftRight, Ellipsis, Plus, Printer, Search } from 'lucide-react';
import { useId, useState } from 'react';
import {
  Button,
  buttonClasses,
  ChipInput,
  ChoiceChips,
  Field,
  IconButton,
  ImeiChip,
  Input,
  Money,
  MoneyInput,
  MoneySurface,
  QrCode,
  RadioGroup,
  RadioItem,
  readAmount,
  Select,
  StatGroup,
  StatTile,
  StatusBadge,
  type MoneyDecimals,
} from '@/design';
import { Caption, Code, GallerySection, Panel } from './gallery-layout';

function Buttons() {
  const [saving, setSaving] = useState(false);
  return (
    <GallerySection
      id="buttons"
      title="الأزرار"
      description="البرتقالي للفعل التالي وحده، زر واحد في كل منطقة ونصه داكن. البقية بيضاء بحد خفيف. 44px على الأقل للمس، و52px للفعل الكبير."
    >
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Panel title="الأنواع">
          <div className="flex flex-wrap gap-2">
            <Button variant="primary">بيع</Button>
            <Button icon={<ArrowLeftRight />}>انقل</Button>
            <Button variant="quiet">إلغاء</Button>
          </div>
          <Caption>
            <Code>primary</Code>، و<Code>secondary</Code>، و<Code>quiet</Code>
          </Caption>
        </Panel>
        <Panel title="الأحجام">
          <div className="flex flex-wrap items-center gap-2">
            <Button size="md">اطبع</Button>
            <Button size="lg">اطبع</Button>
          </div>
          <Button size="lg" block icon={<Plus />}>
            أضف منتجًا
          </Button>
          <Caption>
            <Code>md</Code> 44px، و<Code>lg</Code> 52px، و<Code>block</Code> بعرض المكان
          </Caption>
        </Panel>
        <Panel title="الحالات">
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              loading={saving}
              onClick={() => {
                setSaving(true);
                window.setTimeout(() => setSaving(false), 2000);
              }}
            >
              احفظ
            </Button>
            <Button loading>يحمّل</Button>
            <Button disabled>انقل</Button>
          </div>
          <Caption>
            <Code>loading</Code> يبقي الزر في مكانه وقابلًا للتركيز، و<Code>disabled</Code> لما لا يمكن الآن
          </Caption>
        </Panel>
        <Panel title="أيقونة فقط، ورابط بشكل زر">
          <div className="flex flex-wrap items-center gap-2">
            <IconButton label="المزيد" icon={<Ellipsis />} />
            <IconButton variant="secondary" label="اطبع" icon={<Printer />} />
            <a href="#buttons" className={buttonClasses()}>
              رابط
            </a>
          </div>
          <Caption>
            <Code>IconButton</Code> باسم يقرؤه قارئ الشاشة، و<Code>buttonClasses()</Code> للروابط
          </Caption>
        </Panel>
      </div>
    </GallerySection>
  );
}

function Fields() {
  return (
    <GallerySection
      id="fields"
      title="الحقول"
      description="حد بلون line-strong يكفي لرؤية الحقل. والخطأ يقول ما حدث وكيف يُصلح، ويُربط بالحقل لقارئ الشاشة."
    >
      <div className="grid gap-4 md:grid-cols-2">
        <Panel>
          <Field label="اسم العميل">
            <Input placeholder="مثل: عبدالله القحطاني" autoComplete="off" />
          </Field>
          <Field label="رقم الجوال" hint="10 أرقام تبدأ بـ05." required>
            <Input dir="ltr" inputMode="tel" placeholder="05XXXXXXXX" autoComplete="off" />
          </Field>
          <Field label="رقم الهوية" hint="يتاح بعد اختيار العميل.">
            <Input disabled dir="ltr" inputMode="numeric" />
          </Field>
        </Panel>
        <Panel>
          <Field
            label="المبلغ المستلم نقدًا"
            error="المبلغ أقل من الإجمالي بـ346 ريالًا. اكتب 6,346 أو أكثر، أو اختر «تقسيم الدفع»."
          >
            <Input dir="ltr" inputMode="decimal" defaultValue="6000" />
          </Field>
          <Field label="البحث" hint="بالـIMEI أو رقم الفاتورة أو جوال العميل.">
            <div className="relative">
              <span className="pointer-events-none absolute start-4 top-1/2 flex -translate-y-1/2 text-ink-2">
                <Search />
              </span>
              <Input size="lg" className="ps-12" type="search" placeholder="ابحث" />
            </div>
          </Field>
        </Panel>
        <Choices />
      </div>
    </GallerySection>
  );
}

type DiscountMode = 'allow' | 'upTo' | 'approval';

/** RadioGroup: how a role's discount runs, as the role editor asks it. */
function Choices() {
  const [mode, setMode] = useState<DiscountMode>('upTo');
  const legendId = useId();
  return (
    <Panel title="RadioGroup" className="md:col-span-2">
      <p id={legendId} className="text-15 font-semibold text-ink">
        كيف يعمل الخصم على البيع
      </p>
      <RadioGroup<DiscountMode> aria-labelledby={legendId} value={mode} onValueChange={setMode}>
        <RadioItem value="allow">بلا موافقة</RadioItem>
        <RadioItem value="upTo">حتى حد، وما فوقه بموافقة مدير</RadioItem>
        <RadioItem value="approval">بموافقة مدير دائمًا</RadioItem>
      </RadioGroup>
      <Caption>
        اختيار واحد من قليل، كلها ظاهرة. الدائرة 24px في هدف 44px يشمل كلماتها، والأسهم تنقل بين الخيارات. واسم المجموعة
        بـ<Code>aria-labelledby</Code>.
      </Caption>
    </Panel>
  );
}

/** «256», «256 gb» and «256GB» are one storage; anything else is not one. */
function storageOf(value: string): string | null {
  const match = /^(\d+)\s*(gb|tb)?$/i.exec(value.replace(/\s+/g, ''));
  return match ? `${match[1]}${(match[2] ?? 'GB').toUpperCase()}` : null;
}

function FormInputs() {
  const [price, setPrice] = useState('3499');
  const [colors, setColors] = useState<string[]>(['أسود', 'أبيض']);
  const [storages, setStorages] = useState<string[]>(['128GB']);
  const [refused, setRefused] = useState<string | null>(null);
  const reading = readAmount(price);
  return (
    <GallerySection
      id="form-inputs"
      title="المبالغ والاختيارات والقيم المتعددة"
      description="حقول النماذج: المبلغ بلوحة المفاتيح، والاختيار من قيم معروفة، وقيم قصيرة تُكتب واحدة بعد الأخرى. كلها داخل Field، فتأخذ منه الاسم والتلميح والخطأ."
    >
      <div className="grid gap-4 md:grid-cols-2">
        <Panel title="MoneyInput">
          <Field
            label="السعر"
            hint="يسري على ما يُباع بعد الحفظ."
            error={reading.kind === 'invalid' ? 'اكتب المبلغ بالريال، مثل 3499 أو 3499.50.' : undefined}
          >
            <MoneyInput value={price} onChange={(event) => setPrice(event.target.value)} />
          </Field>
          <Caption>
            النص كما كُتب، فلا يضيع مبلغ نصف مكتوب: <Code>readAmount</Code> يقرؤه بالهللات عند الحفظ، بالأرقام اللاتينية أو العربية،
            و<Code>amountText</Code> يكتب المبلغ المحفوظ للتعديل. وعلامة الريال في نهاية الحقل تُقرأ «ريال» بعد اسمه.
          </Caption>
        </Panel>
        <Panel title="Select">
          <Field label="التصنيف" hint="ما فوقه يجده أيضًا: «جوالات» تجد ما تحت «آيفون».">
            <Select defaultValue="iphone">
              <option value="">بلا تصنيف</option>
              <option value="phones">جوالات</option>
              <option value="iphone">جوالات › آيفون</option>
              <option value="accessories">إكسسوارات</option>
            </Select>
          </Field>
          <Caption>منتقي المنصة نفسه: العجلة على الجوال والقائمة على الحاسب، وكلٌّ بقارئ شاشته. يشبه Input، و<Code>size=&quot;lg&quot;</Code> للكبير.</Caption>
        </Panel>
        <Panel title="ChipInput" className="md:col-span-2">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="الألوان">
              <ChipInput label="الألوان" values={colors} onValuesChange={setColors} placeholder="أسود" />
            </Field>
            <Field label="السعات" error={refused ? `«${refused}» ليست سعة. اكتبها مثل 256GB أو 1TB.` : undefined}>
              <ChipInput
                label="السعات"
                values={storages}
                onValuesChange={(next) => {
                  setRefused(null);
                  setStorages(next);
                }}
                suggestions={['64GB', '128GB', '256GB', '512GB', '1TB']}
                normalize={storageOf}
                onRefuse={setRefused}
                placeholder="256GB"
                dir="ltr"
              />
            </Field>
          </div>
          <Caption>
            Enter أو الفاصلة (، أو ,) أو «أضف» تضيف ما كُتب، وقائمة تُلصق بالفواصل أو الأسطر تضيف كل قيمة. والقيمة لا تتكرر مهما كان
            حجم حروفها، وBackspace في الحقل الفارغ يحذف الأخيرة. <Code>suggestions</Code> تُضاف بضغطة، و<Code>normalize</Code> يرفض ما ليس
            قيمة فيبقى النص ليُصلح.
          </Caption>
        </Panel>
      </div>
    </GallerySection>
  );
}

const moneyExamples: readonly { halalas: number; decimals?: MoneyDecimals; note: string }[] = [
  { halalas: 634600, note: 'ريالات كاملة' },
  { halalas: 82774, note: 'بالهللات حين توجد' },
  { halalas: -10000, note: 'سالب بعلامة ناقص حقيقية' },
  { halalas: 18420000, decimals: 'never', note: 'آلاف بفواصل' },
  { halalas: 231000, decimals: 'always', note: 'منزلتان دائمًا، للأعمدة' },
  { halalas: 1841950, decimals: 'never', note: 'تقريب للريال: 18,419.50' },
  { halalas: 0, note: 'صفر' },
];

function Amounts() {
  return (
    <GallerySection
      id="money"
      title="المبالغ"
      description="المبلغ يُخزّن هللات صحيحة، ويُعرض بالريال وعلامته، بأرقام لاتينية متساوية العرض. ويأخذ حجم النص حوله ولونه."
    >
      <Panel>
        <ul className="grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
          {moneyExamples.map((example) => (
            <li
              key={`${example.halalas}-${example.decimals ?? 'auto'}`}
              className="flex items-baseline justify-between gap-4 border-t border-line py-3"
            >
              <span className="flex flex-col">
                <span className="text-13 text-ink-2">{example.note}</span>
                <Code>
                  halalas={example.halalas}
                  {example.decimals ? ` decimals="${example.decimals}"` : ''}
                </Code>
              </span>
              <Money halalas={example.halalas} decimals={example.decimals} className="text-20 font-semibold" />
            </li>
          ))}
        </ul>
      </Panel>
    </GallerySection>
  );
}

function StatusAndNumbers() {
  return (
    <GallerySection
      id="status"
      title="الحالة والأرقام"
      description="ألوان الحالة للحالة وحدها، ومعها خلفيتها الخفيفة، والكلمة تقولها قبل اللون."
    >
      <div className="grid gap-4 md:grid-cols-2">
        <Panel title="StatusBadge">
          <div className="flex flex-wrap gap-2">
            <StatusBadge tone="ok">متوفر</StatusBadge>
            <StatusBadge tone="wait">ينتظر الموافقة</StatusBadge>
            <StatusBadge tone="bad">نفد</StatusBadge>
            <StatusBadge tone="neutral">غير مفعّلة</StatusBadge>
          </div>
          <Caption>
            <Code>ok</Code>، و<Code>wait</Code>، و<Code>bad</Code>، و<Code>neutral</Code>
          </Caption>
        </Panel>
        <Panel title="ImeiChip">
          <ImeiChip imei="352093124182253" label="IMEI" size="lg" />
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-13 text-ink-2">في سطر:</span>
            <ImeiChip imei="35 491827 663014 2" />
          </div>
          <Caption>مجموعات كما تُطبع على العلبة، من اليسار إلى اليمين، وتُنسخ أرقامًا فقط.</Caption>
        </Panel>
        <Panel title="ChoiceChips" className="md:col-span-2">
          <ChoiceChipsDemo />
          <Caption>
            خيار واحد من قليل، ظاهرة كلها: أزرار راديو بشكل وسوم، تتنقل بينها الأسهم. المحدد بخلفية <Code>ink</Code>، وداخل
            سطح المال بخلفية <Code>on-navy</Code>.
          </Caption>
        </Panel>
        <Panel title="QrCode">
          <QrCode value="AQ7Yp9mE2YbYrtio2Kkg2YTZhNis2YjYp9mE2KfYqgIPMzEwMTIyMzkzNTAwMDAz" label="رمز التحقق من الفاتورة" />
          <Caption>
            رمز الفاتورة الإلكترونية على الإيصال (<Code>qr_tlv</Code>): داكن على فاتح في الوضعين (<Code>data-paper</Code>)،
            ومكتبته تُحمَّل أول مرة يظهر فيها رمز.
          </Caption>
        </Panel>
        <Panel title="StatTile" className="md:col-span-2">
          <StatGroup columns={4}>
            <StatTile label="مبيعات اليوم" value={<Money halalas={1842000} />} size="lg" detail="أعلى من أمس بـ12%" />
            <StatTile label="الفواتير" value="23" />
            <StatTile label="الربح" value={<Money halalas={231000} />} />
            <StatTile label="في الدرج" value={<Money halalas={685000} />} />
          </StatGroup>
        </Panel>
      </div>
    </GallerySection>
  );
}

function ChoiceChipsDemo() {
  const [group, setGroup] = useState<'all' | 'device' | 'used' | 'accessory'>('all');
  const [mode, setMode] = useState<'cash' | 'mada' | 'split'>('mada');
  return (
    <div className="flex flex-col gap-4">
      <ChoiceChips
        label="اعرض"
        hideLabel
        scroll
        value={group}
        onValueChange={setGroup}
        options={[
          { value: 'all', label: 'الكل' },
          { value: 'device', label: 'أجهزة' },
          { value: 'used', label: 'مستعمل' },
          { value: 'accessory', label: 'إكسسوارات' },
        ]}
      />
      <MoneySurface as="div" className="flex flex-col gap-3">
        <ChoiceChips
          label="طريقة الدفع"
          fill
          value={mode}
          onValueChange={setMode}
          options={[
            { value: 'cash', label: 'نقد' },
            { value: 'mada', label: 'مدى' },
            { value: 'split', label: 'قسّم الدفع' },
          ]}
        />
      </MoneySurface>
    </div>
  );
}

/** Buttons, fields, amounts, statuses and numbers. */
export function ComponentsDemo() {
  return (
    <>
      <Buttons />
      <Fields />
      <FormInputs />
      <Amounts />
      <StatusAndNumbers />
    </>
  );
}
