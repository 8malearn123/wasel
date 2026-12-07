import { Camera } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import {
  classifyScan,
  IconButton,
  ImeiChip,
  Money,
  NumPad,
  ScanInput,
  StatusBadge,
  useWedgeScanner,
  type ScanEvent,
  type StatusTone,
} from '@/design';
import { Caption, Code, GallerySection, Panel } from './gallery-layout';

const DUE = 8_725;

function NumPads() {
  const [cash, setCash] = useState(0);
  const [drawer, setDrawer] = useState(0);
  const [deposit, setDeposit] = useState(20_000);
  return (
    <GallerySection
      id="num-pad"
      title="NumPad"
      description="المبلغ بالهللات الصحيحة، بلا كسور. الأرقام تدخل من اليمين كما في الكاشير: 1، 2، 5، 0 تصير 12.50. المفاتيح 56px ولا تنعكس بالعربية، كلوحة الجوال والآلة الحاسبة. ولوحة المفاتيح تعمل: الأرقام، وBackspace، وDelete للتصفير."
    >
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="النقد عند الدفع">
          <p className="flex items-baseline justify-between text-15">
            المستحق <Money halalas={DUE} className="font-semibold" />
          </p>
          <NumPad label="المبلغ المستلم" value={cash} onValueChange={setCash} due={DUE} />
          <Caption>
            <Code>due</Code>: المبلغ نفسه أولًا، ثم أقرب المبالغ المدوّرة فوقه. بعد اختيار واحد، أول رقم يبدأ مبلغًا جديدًا.
          </Caption>
        </Panel>
        <Panel title="عدّ الدرج">
          <NumPad label="النقد في الدرج" hint="بالريال، دون الهللات." mode="riyals" value={drawer} onValueChange={setDrawer} />
          <Caption>
            <Code>mode=&quot;riyals&quot;</Code>: ريالات صحيحة.
          </Caption>
        </Panel>
        <Panel title="العربون">
          <NumPad
            label="العربون"
            value={deposit}
            onValueChange={setDeposit}
            error="العربون أكثر من آخر تقدير. اجعله 150 ريالًا أو أقل."
          />
          <Caption>الخطأ كما في كل حقل. والحد 100,000 ريال للمبلغ الواحد، فالمفتاح الذي يتجاوزه لا يفعل شيئًا.</Caption>
        </Panel>
      </div>
    </GallerySection>
  );
}

const kinds: Record<ScanEvent['result']['kind'], { label: string; tone: StatusTone }> = {
  imei: { label: 'IMEI', tone: 'ok' },
  imei_invalid: { label: 'IMEI غير صحيح', tone: 'bad' },
  barcode: { label: 'باركود', tone: 'ok' },
  text: { label: 'نص للبحث', tone: 'neutral' },
};

const sources: Record<ScanEvent['source'], string> = {
  scanner: 'من القارئ',
  keyboard: 'من لوحة المفاتيح',
  camera: 'من الكاميرا',
};

/** A Latin term that must not break at its hyphen: EAN-13. */
function Term({ children }: { children: ReactNode }) {
  return <span className="whitespace-nowrap">{children}</span>;
}

/** One scan as the page received it: what it is, its value, and where it came from. */
function ScanRow({ scan }: { scan: ScanEvent }) {
  const { result } = scan;
  return (
    <li className="flex flex-wrap items-center gap-3 rounded-12 border border-line p-3" data-slot="scan-row">
      <StatusBadge tone={kinds[result.kind].tone}>{kinds[result.kind].label}</StatusBadge>
      {result.kind === 'imei' ? (
        <ImeiChip imei={result.value} />
      ) : (
        <span dir="ltr" className="text-15 font-medium">
          {result.value}
          {result.kind === 'barcode' ? <Term> ({result.format === 'ean13' ? 'EAN-13' : 'UPC-A'})</Term> : null}
        </span>
      )}
      <span className="text-13 text-ink-2">{sources[scan.source]}</span>
    </li>
  );
}

interface LoggedScan {
  id: number;
  scan: ScanEvent;
}

/** The last three scans, newest first. */
function useScanLog() {
  const [scans, setScans] = useState<LoggedScan[]>([]);
  const nextId = useRef(0);
  const add = (scan: ScanEvent) => {
    nextId.current += 1;
    const id = nextId.current;
    setScans((list) => [{ id, scan }, ...list].slice(0, 3));
  };
  return [scans, add] as const;
}

function ScanLog({ scans, empty }: { scans: readonly LoggedScan[]; empty: string }) {
  if (scans.length === 0) return <p className="text-13 text-ink-2">{empty}</p>;
  return (
    <ul className="flex flex-col gap-2" aria-label="آخر ما مُسح">
      {scans.map(({ id, scan }) => (
        <ScanRow key={id} scan={scan} />
      ))}
    </ul>
  );
}

function ScanFields() {
  const [sold, addSold] = useScanLog();
  const [received, addReceived] = useScanLog();
  return (
    <GallerySection
      id="scan-input"
      title="ScanInput"
      description={
        <>
          حقل يكتب فيه القارئ. دفعة القارئ تُعاد من رموز المفاتيح، فلا تقلبها اللوحة العربية حروفًا، والأرقام العربية تصير 0–9. ثم
          تُصنَّف: IMEI بخانة تحقق Luhn، أو باركود <Term>EAN-13</Term> و<Term>UPC-A</Term>، أو نص. و15 رقمًا خانتها خطأ تبقى في
          الحقل مع ما يُراجَع.
        </>
      }
    >
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="في البيع">
          <ScanInput
            label="امسح أو ابحث"
            hideLabel
            placeholder="امسح الباركود أو الـIMEI، أو اكتب اسم المنتج"
            onScan={addSold}
            action={
              <IconButton
                label="امسح بالكاميرا"
                icon={<Camera />}
                onClick={() => addSold({ result: classifyScan('352093124182253'), source: 'camera' })}
              />
            }
          />
          <ScanLog scans={sold} empty="لم يُمسح شيء بعد." />
          <Caption>
            جرّب: <Code>352093124182253</Code> (IMEI)، و<Code>352093124182254</Code> (خانة التحقق خطأ)، و<Code>4006381333931</Code>{' '}
            (<Term>EAN-13</Term>). زر الكاميرا هنا يحاكي قراءة، حتى يُبنى قارئ الكاميرا في <Code>action</Code>.
          </Caption>
        </Panel>
        <Panel title="في الاستلام">
          <ScanInput label="IMEI الجهاز" hint="امسحه من العلبة، أو اكتبه." clearOnScan={false} onScan={addReceived} />
          <ScanLog scans={received} empty="لم يُستلم جهاز بعد." />
          <Caption>
            <Code>clearOnScan=&#123;false&#125;</Code>: يبقى الرقم ظاهرًا بعد المسح.
          </Caption>
        </Panel>
      </div>
    </GallerySection>
  );
}

function AnywhereScanner() {
  const [scans, addScan] = useScanLog();
  useWedgeScanner(addScan);
  return (
    <GallerySection
      id="wedge-scanner"
      title="useWedgeScanner"
      description="القارئ في أي مكان من الصفحة، إلا حقول الكتابة ولوحة الأرقام: دفعة سريعة من 6 مفاتيح على الأقل، بمعدل 50ms أو أقل بين المفتاح والآخر، تنتهي بـEnter أو Tab. يُمسك مفتاح النهاية فلا يضغط زرًا ولا ينقل التركيز. ولا يفتح شيئًا بنفسه: الإطار يقرر."
    >
      <Panel>
        <ScanLog scans={scans} empty="امسح شيئًا والتركيز خارج الحقول، ويظهر هنا." />
        <Caption>
          الحدود تُضبط: <Code>minLength</Code>، و<Code>maxAverageGapMs</Code>، و<Code>maxGapMs</Code>، و<Code>endKeys</Code>.
        </Caption>
      </Panel>
    </GallerySection>
  );
}

/** /v2/dev/ui/input: amounts and scans. */
export function InputDemo() {
  return (
    <div className="flex flex-col gap-12">
      <NumPads />
      <ScanFields />
      <AnywhereScanner />
    </div>
  );
}
