import { ArrowLeft, ArrowRight, Lock, PanelLeft, PanelBottom, Save, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import {
  Button,
  buttonClasses,
  ConfirmDialog,
  Field,
  Input,
  Money,
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  Stepper,
  useToast,
  type SheetSide,
} from '@/design';
import { cn } from '@/lib/utils';
import { Caption, Code, GallerySection, Panel } from './gallery-layout';

function DemoSheet({ side, label, icon }: { side: SheetSide; label: string; icon: ReactNode }) {
  const toast = useToast();
  return (
    <Sheet side={side}>
      <SheetTrigger className={cn(buttonClasses(), 'self-start')}>
        {icon}
        {label}
      </SheetTrigger>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>عدّل سعر البيع</SheetTitle>
          <SheetDescription>iPhone 15 Pro، مستعمل. السعر الحالي 2,799 ريالًا.</SheetDescription>
        </SheetHeader>
        <SheetBody className="flex flex-col gap-4">
          <Field label="السعر الجديد" hint="بالريال، دون الهللات.">
            <Input dir="ltr" inputMode="numeric" defaultValue="2699" autoComplete="off" />
          </Field>
          <Field label="السبب" hint="يظهر في سيرة الجهاز.">
            <Input placeholder="مثل: خدش في الإطار" autoComplete="off" />
          </Field>
        </SheetBody>
        <SheetFooter>
          <SheetClose className={buttonClasses()}>تراجع</SheetClose>
          <SheetClose className={buttonClasses({ variant: 'primary' })} onClick={() => toast.success('حُفظ السعر')}>
            احفظ السعر
          </SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function Sheets() {
  return (
    <GallerySection
      id="sheet"
      title="Sheet"
      description="ورقة من الأسفل على الجوال، ومن جهة النهاية (اليسار بالعربية) من 768px. تفتح في 250ms، وتُسحب لإغلاقها، والتركيز يدخل ويبقى ويعود للزر، وتبتعد عن مؤشر الشاشة الرئيسية في iPhone."
    >
      <Panel>
        <div className="flex flex-wrap gap-2">
          <DemoSheet side="auto" label="عدّل السعر" icon={<Save />} />
          <DemoSheet side="bottom" label="من الأسفل دائمًا" icon={<PanelBottom />} />
          <DemoSheet side="end" label="من الجانب دائمًا" icon={<PanelLeft />} />
        </div>
        <Caption>
          <Code>side=&quot;auto&quot;</Code> الافتراضي، و<Code>bottom</Code>، و<Code>end</Code>. الزاوية 22 والظل الوحيد.
        </Caption>
      </Panel>
    </GallerySection>
  );
}

function Confirms() {
  const toast = useToast();
  const [failOnce, setFailOnce] = useState(true);
  return (
    <GallerySection
      id="confirm"
      title="ConfirmDialog"
      description="زر التأكيد يسمّي الفعل نفسه، والنص يقول ما سيحدث. الفعل الذي لا يُسترد زره أبيض لا برتقالي، والتركيز يبدأ على «تراجع»."
    >
      <div className="grid gap-4 md:grid-cols-3">
        <Panel title="فعل تالٍ">
          <ConfirmDialog
            trigger={
              <Button icon={<Lock />} className="self-start">
                أقفل الوردية
              </Button>
            }
            title="أقفل وردية فهد؟"
            description="تعدّ الدرج بعد الإقفال، ولا تُفتح الوردية بعده."
            confirmLabel="أقفل الوردية"
            onConfirm={() => toast.success('أُقفلت الوردية')}
          >
            <p className="flex items-baseline justify-between text-15">
              في الدرج الآن <Money halalas={685000} className="font-semibold" />
            </p>
          </ConfirmDialog>
          <Caption>البرتقالي للفعل، والتركيز عليه.</Caption>
        </Panel>
        <Panel title="لا يُسترد">
          <ConfirmDialog
            destructive
            trigger={
              <Button icon={<Trash2 />} className="self-start">
                احذف المنتج
              </Button>
            }
            title="احذف «كفر MagSafe»؟"
            description="يختفي من المخزون ومن نقطة البيع، ولا يمكن استرجاعه. فواتيره السابقة تبقى كما هي."
            confirmLabel="احذف المنتج"
            onConfirm={() => toast.success('حُذف المنتج')}
          />
          <Caption>
            <Code>destructive</Code>: الزر أبيض، والتركيز على «تراجع».
          </Caption>
        </Panel>
        <Panel title="ينتظر الخادم">
          <ConfirmDialog
            trigger={<Button className="self-start">أرجع الفاتورة 1284</Button>}
            title="أرجع الفاتورة 1284؟"
            description="يعود الجهاز إلى المخزون، ويُرد المبلغ نقدًا من الدرج."
            confirmLabel="أرجع الفاتورة"
            onConfirm={() =>
              new Promise<void>((resolve, reject) => {
                window.setTimeout(() => {
                  if (failOnce) {
                    setFailOnce(false);
                    toast.error('تعذّر إرجاع الفاتورة', 'انقطع الاتصال. تأكد منه، ثم اضغط «أرجع الفاتورة» مرة أخرى.');
                    reject(new Error('offline'));
                  } else {
                    toast.success('أُرجعت الفاتورة');
                    resolve();
                  }
                }, 1200);
              })
            }
          />
          <Caption>يفشل أول مرة: الحوار يبقى مفتوحًا، والخطأ يقول كيف يُصلح.</Caption>
        </Panel>
      </div>
    </GallerySection>
  );
}

function Toasts() {
  const toast = useToast();
  return (
    <GallerySection
      id="toast"
      title="Toast"
      description="بعد الفعل: النجاح بكلمة الزر نفسه («احفظ» ← «حُفظ») ويختفي بعد 4 ثوانٍ، والخطأ يقول ما حدث وكيف يُصلح ويبقى حتى يُغلق. واحد في كل مرة، ولا يأخذ التركيز (F6 يصل إليه)."
    >
      <Panel>
        <div className="flex flex-wrap gap-2">
          <Button icon={<Save />} onClick={() => toast.success('حُفظ')}>
            احفظ
          </Button>
          <Button
            onClick={() =>
              toast.success('نُقل الجهاز إلى فرع العليا', {
                action: { label: 'تراجع', onClick: () => toast.success('أُلغي النقل') },
              })
            }
          >
            انقل الجهاز
          </Button>
          <Button onClick={() => toast.error('تعذّر حفظ المنتج', 'السعر أقل من التكلفة. اكتب سعرًا أعلى من 2,100 ريال، أو اطلب موافقة المالك.')}>
            خطأ
          </Button>
        </div>
        <Caption>
          على الجوال فوق شريط التبويب، ومن 1024px في أسفل جهة النهاية. <Code>useToast().success</Code> و
          <Code>.error</Code>.
        </Caption>
      </Panel>
    </GallerySection>
  );
}

const buySteps = [
  { id: 'seller', title: 'بيانات البائع' },
  { id: 'device', title: 'الجهاز' },
  { id: 'check', title: 'الفحص' },
  { id: 'price', title: 'السعر والدفع' },
] as const;

function Steps() {
  const [current, setCurrent] = useState(1);
  return (
    <GallerySection
      id="stepper"
      title="Stepper"
      description="أين أنت في عملية من خطوات: المكتملة بعلامة، والحالية بحلقة، والقادمة باهتة. على الجوال سطر واحد: «الخطوة 2 من 4» واسمها."
    >
      <Panel>
        <Stepper steps={buySteps} current={current} label="خطوات شراء جهاز من عميل" />
        <div className="flex justify-between gap-2 border-t border-line pt-4">
          <Button icon={<ArrowRight />} disabled={current === 0} onClick={() => setCurrent((step) => step - 1)}>
            السابق
          </Button>
          <Button
            variant="primary"
            disabled={current === buySteps.length - 1}
            onClick={() => setCurrent((step) => step + 1)}
          >
            التالي
            <ArrowLeft />
          </Button>
        </div>
      </Panel>
    </GallerySection>
  );
}

/** Sheets, confirmations, toasts and steps. */
export function OverlaysDemo() {
  return (
    <>
      <Sheets />
      <Confirms />
      <Toasts />
      <Steps />
    </>
  );
}
