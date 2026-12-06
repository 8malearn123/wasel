import {
  colorRoles,
  contrastFloor,
  contrastPairs,
  contrastRatio,
  formatRatio,
  meetsFloor,
  motion,
  palette,
  radii,
  spacingScale,
  StatusBadge,
  themes,
  typeScale,
  type ColorRole,
  type Theme,
} from '@/design';
import { cn } from '@/lib/utils';
import { Caption, Code, GallerySection, Panel } from './gallery-layout';

/** What each color is for (direction.md's table). */
const roleNotes: Record<ColorRole, string> = {
  surface: 'خلفية العمل',
  panel: 'الألواح، والقوائم، والحقول',
  ink: 'النص الأساسي',
  'ink-2': 'النص الثانوي',
  line: 'الفواصل',
  'line-strong': 'حدود الحقول',
  navy: 'أسطح المال وحدها',
  'navy-2': 'العناصر داخل سطح المال',
  'navy-3': 'الفواصل داخل سطح المال',
  'on-navy': 'النص على الكحلي',
  'on-navy-2': 'النص الثانوي على الكحلي',
  'on-navy-up': 'الزيادة على الكحلي',
  act: 'الفعل التالي، زر واحد في كل منطقة',
  'on-act': 'نص الزر البرتقالي',
  ok: 'سليم، أو متوفر، أو مكتمل',
  'ok-tint': 'خلفية «سليم»',
  wait: 'ينتظر، أو قليل',
  'wait-tint': 'خلفية «ينتظر»',
  bad: 'خطأ، أو نفد، أو مرفوض',
  'bad-tint': 'خلفية «خطأ»',
};

/** Swatches as classes, so Tailwind sees every one of them. */
const swatchClasses: Record<ColorRole, string> = {
  surface: 'bg-surface',
  panel: 'bg-panel',
  ink: 'bg-ink',
  'ink-2': 'bg-ink-2',
  line: 'bg-line',
  'line-strong': 'bg-line-strong',
  navy: 'bg-navy',
  'navy-2': 'bg-navy-2',
  'navy-3': 'bg-navy-3',
  'on-navy': 'bg-on-navy',
  'on-navy-2': 'bg-on-navy-2',
  'on-navy-up': 'bg-on-navy-up',
  act: 'bg-act',
  'on-act': 'bg-on-act',
  ok: 'bg-ok',
  'ok-tint': 'bg-ok-tint',
  wait: 'bg-wait',
  'wait-tint': 'bg-wait-tint',
  bad: 'bg-bad',
  'bad-tint': 'bg-bad-tint',
};

const textClasses: Record<ColorRole, string> = {
  surface: 'text-surface',
  panel: 'text-panel',
  ink: 'text-ink',
  'ink-2': 'text-ink-2',
  line: 'text-line',
  'line-strong': 'text-line-strong',
  navy: 'text-navy',
  'navy-2': 'text-navy-2',
  'navy-3': 'text-navy-3',
  'on-navy': 'text-on-navy',
  'on-navy-2': 'text-on-navy-2',
  'on-navy-up': 'text-on-navy-up',
  act: 'text-act',
  'on-act': 'text-on-act',
  ok: 'text-ok',
  'ok-tint': 'text-ok-tint',
  wait: 'text-wait',
  'wait-tint': 'text-wait-tint',
  bad: 'text-bad',
  'bad-tint': 'text-bad-tint',
};

const themeNames: Record<Theme, string> = { light: 'الفاتح', dark: 'الداكن' };

function Colors() {
  return (
    <GallerySection
      id="colors"
      title="الألوان"
      description="أدوار لا ألوان: كل لون له عمل واحد، والداكن يعطي الدور نفسه قيمة أخرى. الكحلي للمال وحده، والبرتقالي للفعل التالي وحده."
    >
      <ul className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-5">
        {colorRoles.map((role) => (
          <li key={role} className="flex flex-col gap-3 rounded-18 bg-panel p-3">
            <span className={cn('h-12 rounded-12 border border-line', swatchClasses[role])} />
            <span className="flex min-w-0 flex-col">
              <Code className="self-start">{role}</Code>
              <span className="text-13 text-ink-2">{roleNotes[role]}</span>
              <span dir="ltr" className="self-start text-12 text-ink-2 tabular-nums">
                {palette.light[role]} · {palette.dark[role]}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </GallerySection>
  );
}

function Contrast() {
  return (
    <GallerySection
      id="contrast"
      title="التباين"
      description="كل زوج ترسمه الواجهة، بنسبته في الفاتح والداكن (WCAG 2.2). الحد 4.5 للنص و3 لغير النص، واختبار في CI يفشل إن نزل زوج تحته."
    >
      <div
        role="region"
        aria-label="جدول التباين"
        tabIndex={0}
        className="overflow-x-auto rounded-18 bg-panel p-5"
      >
        <table className="w-full border-collapse text-15">
          <thead>
            <tr className="text-13 text-ink-2">
              <th className="pb-2 text-start font-medium">الزوج</th>
              {themes.map((theme) => (
                <th key={theme} className="pb-2 text-start font-medium">
                  {themeNames[theme]}
                </th>
              ))}
              <th className="pb-2 text-start font-medium">الحد</th>
            </tr>
          </thead>
          <tbody>
            {contrastPairs.map((pair) => (
              <tr key={`${pair.fg}/${pair.bg}`} className="border-t border-line">
                <td className="py-2 pe-4">
                  <span className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-3">
                    <span
                      className={cn(
                        'inline-flex h-8 w-12 shrink-0 items-center justify-center rounded-8 text-13 font-semibold',
                        swatchClasses[pair.bg],
                        textClasses[pair.fg],
                        pair.bg === 'panel' && 'border border-line',
                      )}
                    >
                      {/* A non-text pair is a shape (a border, an outline), so its sample is one too. */}
                      {pair.kind === 'text' ? 'نص' : <span className={cn('size-4 rounded-pixel', swatchClasses[pair.fg])} />}
                    </span>
                    <span dir="ltr" className="text-13 whitespace-nowrap">
                      {pair.fg} / {pair.bg}
                    </span>
                  </span>
                </td>
                {themes.map((theme) => {
                  const ratio = contrastRatio(palette[theme][pair.fg], palette[theme][pair.bg]);
                  const passes = meetsFloor(ratio, contrastFloor[pair.kind]);
                  return (
                    <td key={theme} className="py-2 pe-4">
                      <StatusBadge tone={passes ? 'ok' : 'bad'}>
                        <span className="tabular-nums">{formatRatio(ratio)}</span>
                      </StatusBadge>
                    </td>
                  );
                })}
                <td className="py-2 text-13 text-ink-2 tabular-nums">{contrastFloor[pair.kind]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </GallerySection>
  );
}

const typeClasses: Record<number, string> = {
  12: 'text-12',
  13: 'text-13',
  15: 'text-15',
  17: 'text-17',
  20: 'text-20',
  28: 'text-28',
  40: 'text-40',
};

const typeUses: Record<number, string> = {
  12: 'أصغر حجم مسموح',
  13: 'النص الثانوي',
  15: 'النص الأساسي',
  17: 'عناوين الصفوف والأزرار الكبيرة',
  20: 'عناوين الأقسام',
  28: 'عنوان الصفحة',
  40: 'الإجمالي في البيع والدرج فقط',
};

function Type() {
  return (
    <GallerySection
      id="type"
      title="الخط"
      description="Noto Kufi Arabic مستضاف ذاتيًا بالأوزان 400 و500 و600، وأرقامه اللاتينية متساوية العرض."
    >
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="السلّم" className="lg:col-span-2">
          <ul className="flex flex-col">
            {typeScale.map(({ size, lineHeight }) => (
              <li key={size} className="flex flex-col gap-1 border-t border-line py-3 first:border-t-0 first:pt-0">
                <span className={cn('font-medium', typeClasses[size])}>مبيعات اليوم 18,420</span>
                <Caption>
                  <span dir="ltr" className="tabular-nums">
                    {size}px / {lineHeight}
                  </span>
                  ، {typeUses[size]}
                </Caption>
              </li>
            ))}
          </ul>
        </Panel>
        <div className="flex flex-col gap-4">
          <Panel title="الأوزان">
            <p className="text-17 font-normal">400 عادي: سجّله فهد</p>
            <p className="text-17 font-medium">500 متوسط: في المخزون</p>
            <p className="text-17 font-semibold">600 ثقيل: ادفع الآن</p>
          </Panel>
          <Panel title="الأرقام">
            <p className="text-28 font-semibold tabular-nums">
              <span dir="ltr">1111111111</span>
            </p>
            <p className="text-28 font-semibold tabular-nums">
              <span dir="ltr">0123456789</span>
            </p>
            <Caption>أرقام لاتينية متساوية العرض، فتصطف المبالغ ولا يهتز الإجمالي وهو يتغير.</Caption>
          </Panel>
        </div>
      </div>
    </GallerySection>
  );
}

const spacingClasses: Record<number, string> = {
  4: 'w-1',
  8: 'w-2',
  12: 'w-3',
  16: 'w-4',
  20: 'w-5',
  24: 'w-6',
  32: 'w-8',
  40: 'w-10',
  48: 'w-12',
};

const radiusClasses: Record<keyof typeof radii, string> = {
  8: 'rounded-8',
  12: 'rounded-12',
  18: 'rounded-18',
  22: 'rounded-22',
  pixel: 'rounded-pixel',
};

const radiusUses: Record<keyof typeof radii, string> = {
  8: 'الوسوم والعدّادات',
  12: 'الأزرار والحقول وعناصر القائمة',
  18: 'الألواح',
  22: 'أسطح المال والأوراق المنبثقة',
  pixel: 'مربعات سيرة الجهاز',
};

function SpaceAndShape() {
  return (
    <GallerySection id="space" title="المسافات والزوايا والظل والحركة">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Panel title="شبكة من 4px">
          <ul className="flex flex-col gap-2">
            {spacingScale.map((px) => (
              <li key={px} className="flex items-center gap-3">
                <span className="w-8 text-12 text-ink-2 tabular-nums">{px}</span>
                <span className={cn('h-3 rounded-pixel bg-ink-2', spacingClasses[px])} />
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="الزوايا بحسب المستوى">
          <ul className="grid grid-cols-2 gap-3">
            {(Object.keys(radii) as (keyof typeof radii)[]).map((radius) => (
              <li key={radius} className="flex flex-col gap-1">
                <span className={cn('size-16 border-2 border-line-strong bg-surface', radiusClasses[radius])} />
                <Caption>
                  <Code>{radius}</Code> {radiusUses[radius]}
                </Caption>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="الظل الوحيد">
          <div className="grid flex-1 place-items-center rounded-12 bg-surface p-6">
            <div className="rounded-18 bg-panel px-4 py-3 text-13 shadow-float">قائمة عائمة</div>
          </div>
          <Caption>للطبقات العائمة وحدها: القوائم والأوراق والحوارات. لا ظلال على الصفحة ولا تدرجات.</Caption>
        </Panel>
        <Panel title="الحركة">
          <p className="text-15">
            <span className="tabular-nums">{motion.stateMs}ms</span> لتغيّر الحالة
          </p>
          <p className="text-15">
            <span className="tabular-nums">{motion.sheetMs}ms</span> لفتح الأوراق والحوارات
          </p>
          <Caption>وتتوقف كلها مع إعداد «تقليل الحركة»، ومؤشر التحميل معها.</Caption>
        </Panel>
      </div>
    </GallerySection>
  );
}

/** Tokens: colors, contrast, type, spacing, radii, the shadow and motion. */
export function Foundations() {
  return (
    <>
      <Colors />
      <Contrast />
      <Type />
      <SpaceAndShape />
    </>
  );
}
