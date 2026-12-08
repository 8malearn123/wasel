import { FileText, Pencil, ScanBarcode } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { useDocumentTitle } from '@/app/frame/frame-hooks';
import { useRpcQuery } from '@/backend';
import {
  Button,
  buttonClasses,
  formatImei,
  formatMoney,
  ImeiChip,
  LifeLine,
  Money,
  MoneySurface,
  Notice,
  PageHeader,
  Panel,
  PermissionGate,
  StatTile,
  StatusBadge,
  useAccess,
  useDesignStrings,
  type LifeLineEvent,
  type LifeLineNext,
} from '@/design';
import { UNIT_STATUS_TONES } from '@/domain/statuses';
import { errorText, useI18n, type Translate } from '@/i18n';
import { cn } from '@/lib/utils';
import { useInventoryErrorText } from './errors';
import { ImeiFixSheet } from './imei-fix-sheet';
import { awaitsSale, eventStory, everSold, type EventStory } from './lifeline';
import { useBranches, type Branches } from './shop';
import { RecordPending } from './record-state';
import { ACQUISITIONS, isOneOf, isRecordId, type UnitDetail } from './types';
import { UnitEditSheet } from './unit-edit-sheet';
import { NameParts } from './name-parts';

/** States in which update_unit refuses a device: it is no longer the shop's. */
const GONE = new Set(['sold', 'returned_to_supplier', 'written_off']);

/**
 * A device's page (/inventory/units/:id, get_unit): its price and numbers,
 * «سيرة الجهاز» from its receipt to now, and its details. Any member with
 * inventory.view opens any device of the shop (D32: lookups span every
 * branch); a document of another branch shows in the lifeline without a
 * link, and says why.
 */
export function UnitScreen() {
  const { id = '' } = useParams();
  const { t, language } = useI18n();
  const valid = isRecordId(id);
  const query = useRpcQuery<UnitDetail>('get_unit', { unit_id: id }, { enabled: valid });
  const queryError = useInventoryErrorText(query.error);
  const detail = query.data;
  useDocumentTitle(detail?.unit.label ?? t('screens.pages.device'));
  const back = { to: '/inventory/devices', label: t('screens.inventory.devices') };

  if (detail) return <UnitPage detail={detail} back={back} />;
  return (
    <RecordPending
      title={t('screens.pages.device')}
      back={back}
      error={valid ? queryError : errorText('not_found', { entity: 'unit' }, language)}
      onRetry={valid && query.error?.key !== 'not_found' ? () => void query.refetch() : undefined}
    />
  );
}

function UnitPage({ detail, back }: { detail: UnitDetail; back: { to: string; label: string } }) {
  const { t } = useI18n();
  const access = useAccess();
  const branches = useBranches();
  const { unit, lifeline, warranty } = detail;
  const [sheet, setSheet] = useState<{ kind: 'edit' | 'imei'; session: number } | null>(null);
  const [session, setSession] = useState(0);
  const open = (kind: 'edit' | 'imei') => {
    setSession(session + 1);
    setSheet({ kind, session: session + 1 });
  };

  const condition = t(`inventory.conditions.${unit.condition}`);
  const branchName = branches.name(unit.branch_id);
  const editable = !GONE.has(unit.status);
  // D33: an IMEI is corrected while the device is in stock and was never sold, in its own branch.
  const correctable = unit.status === 'in_stock' && !everSold(lifeline);
  const inActiveBranch = unit.branch_id === branches.activeId;

  return (
    <>
      <PageHeader
        className="py-2"
        back={back}
        eyebrow={unit.grade ? t('inventory.unit.conditionGrade', { condition, grade: unit.grade }) : condition}
        title={<NameParts text={unit.label} />}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <StatusBadge tone={UNIT_STATUS_TONES[unit.status]}>{t(`statuses.unit.${unit.status}`)}</StatusBadge>
            {branchName ? <span>{t('inventory.unit.in', { branch: branchName })}</span> : null}
          </span>
        }
        actions={
          <>
            {editable ? (
              <PermissionGate permission="catalog.manage" command="update_unit" feature="inventory">
                {(held) => (
                  <Button icon={<Pencil />} {...held} onClick={() => open('edit')}>
                    {t('inventory.unit.edit')}
                  </Button>
                )}
              </PermissionGate>
            ) : null}
            {correctable && inActiveBranch ? (
              <PermissionGate permission="inventory.adjust" command="correct_unit_imei" feature="inventory">
                {(held) => (
                  <Button icon={<ScanBarcode />} {...held} onClick={() => open('imei')}>
                    {t('inventory.unit.correct')}
                  </Button>
                )}
              </PermissionGate>
            ) : null}
          </>
        }
      />
      {correctable && !inActiveBranch && branches.isMine(unit.branch_id) && access.can('inventory.adjust') ? (
        <Notice className="bg-panel" title={t('inventory.unit.correctInBranch', { branch: branchName })} />
      ) : null}

      <div className="@container flex flex-col gap-4">
        <div className="grid gap-4 @prose:grid-cols-2">
          <UnitMoney unit={detail.unit} showCost={access.can('cost.view')} />
          <UnitNumbers unit={detail.unit} />
        </div>
        <Panel title={t('screens.pages.deviceHistory')}>
          <UnitLifeLine detail={detail} branches={branches} showCost={access.can('cost.view')} />
        </Panel>
        <UnitDetails detail={detail} supplierUntil={warranty.supplier_until} />
      </div>

      <UnitEditSheet
        unit={unit}
        supplierUntil={warranty.supplier_until}
        session={sheet?.kind === 'edit' ? sheet.session : 0}
        open={sheet?.kind === 'edit'}
        onOpenChange={(next) => !next && setSheet(null)}
      />
      <ImeiFixSheet
        unit={unit}
        session={sheet?.kind === 'imei' ? sheet.session : 0}
        open={sheet?.kind === 'imei'}
        onOpenChange={(next) => !next && setSheet(null)}
      />
    </>
  );
}

/**
 * The device's price on the money surface, and its cost for cost.view (D9: a
 * new one at its option's average). Once it has left the shop the price is
 * the one it was listed at: a sold one may have gone for less, and what it
 * sold for is on its invoice, not in get_unit.
 */
function UnitMoney({ unit, showCost }: { unit: UnitDetail['unit']; showCost: boolean }) {
  const { t } = useI18n();
  const cost = showCost ? unit.cost : null;
  const gone = GONE.has(unit.status);
  return (
    <MoneySurface as="div">
      <dl className="flex flex-col gap-4">
        <StatTile
          size="lg"
          label={gone ? t('inventory.unit.listedPrice') : t('inventory.unit.price')}
          value={<Money halalas={unit.price} decimals="always" />}
          detail={unit.status === 'sold' ? t('inventory.unit.soldPriceOn') : undefined}
        />
        {cost !== null ? (
          <StatTile
            label={t('inventory.unit.cost')}
            value={<Money halalas={cost} decimals="always" />}
            detail={unit.condition === 'new' ? t('inventory.unit.costOfNew') : t('inventory.unit.costOfOwn')}
          />
        ) : null}
      </dl>
    </MoneySurface>
  );
}

/** Its IMEIs and serial number, each to copy. */
function UnitNumbers({ unit }: { unit: UnitDetail['unit'] }) {
  const { t } = useI18n();
  return (
    <Panel title={t('inventory.unit.numbers')}>
      <div className="flex flex-col gap-3">
        {unit.imei1 ? <ImeiChip size="lg" imei={unit.imei1} label={t('inventory.unit.imei1')} /> : null}
        {unit.imei2 ? <ImeiChip size="lg" imei={unit.imei2} label={t('inventory.unit.imei2')} /> : null}
        {unit.serial_no ? (
          <div className="flex flex-col gap-1">
            <span className="text-13 text-ink-2">{t('inventory.unit.serial')}</span>
            <span dir="ltr" className="self-start text-20 font-semibold text-ink tabular-nums select-all">
              {unit.serial_no}
            </span>
          </div>
        ) : null}
      </div>
    </Panel>
  );
}

/** A price in a sentence: «1,899 ريال», or «سعر خياره» when the device takes its option's. */
function priceWords(halalas: number | null, t: Translate, currency: string): string {
  return halalas === null ? t('inventory.unit.optionPrice') : `${formatMoney(halalas).text} ${currency}`;
}

/** The title of an event, with where it happened. */
function eventTitle(story: EventStory, t: Translate, branch: string): string {
  switch (story.kind) {
    case 'updated':
      return t('inventory.unit.events.updated.title');
    case 'imeiCorrected':
      return t('inventory.unit.events.imeiCorrected.title');
    case 'other':
      return t('inventory.unit.events.other.title', {
        status: story.status ? t(`statuses.unit.${story.status}`) : t('inventory.errorWords.state'),
        branch,
      });
    default:
      return t(`inventory.unit.events.${story.kind}.title`, { branch });
  }
}

/** «سيرة الجهاز»: every event, oldest first, then the hollow sale while the device waits for it. */
function UnitLifeLine({ detail, branches, showCost }: { detail: UnitDetail; branches: Branches; showCost: boolean }) {
  const { t, format } = useI18n();
  const strings = useDesignStrings();
  const events = useMemo<LifeLineEvent[]>(
    () =>
      detail.lifeline.map((entry, index) => {
        const story = eventStory(entry, branches.isMine);
        const branch = branches.name(story.branchId);
        const lines: ReactNode[] = [];
        if (story.document) {
          const name = t(`inventory.unit.documents.${story.document.type}`, { no: story.document.no });
          lines.push(
            story.document.to ? (
              <Link key="document" to={story.document.to} className={cn(buttonClasses({ variant: 'quiet' }), '-ms-4 self-start')}>
                <FileText aria-hidden />
                {name}
              </Link>
            ) : (
              <span key="document" className="inline-flex items-center gap-1 font-medium text-ink">
                <FileText aria-hidden className="size-4 shrink-0" />
                {name}
              </span>
            ),
          );
          if (story.document.otherBranch) lines.push(<span key="other-branch">{t('inventory.unit.otherBranch', { branch })}</span>);
        }
        if (story.reason) lines.push(<span key="reason">{t('inventory.unit.reason', { reason: t(`inventory.reasons.${story.reason}`) })}</span>);
        if (story.price) {
          lines.push(
            <span key="price">
              {t('inventory.unit.priceChange', {
                from: priceWords(story.price.from, t, strings.currency),
                to: priceWords(story.price.to, t, strings.currency),
              })}
            </span>,
          );
        }
        if (story.grade) {
          lines.push(
            <span key="grade">
              {t('inventory.unit.gradeChange', {
                from: story.grade.from ?? t('inventory.unit.noValue'),
                to: story.grade.to ?? t('inventory.unit.noValue'),
              })}
            </span>,
          );
        }
        if (story.number) {
          const words = (value: string) => (value === '' ? t('inventory.unit.noValue') : formatImei(value));
          lines.push(
            <span key="number">{t('inventory.unit.numberChange', { before: words(story.number.before), after: words(story.number.after) })}</span>,
          );
        }
        if (story.note) lines.push(<span key="note">{t('inventory.unit.reason', { reason: story.note })}</span>);
        if (showCost && story.cost !== null) {
          lines.push(
            <span key="cost" className="inline-flex flex-wrap items-baseline gap-1">
              {t('inventory.unit.acquisitionCost')}
              <Money halalas={story.cost} decimals="always" className="text-ink" />
            </span>,
          );
        }
        if (story.actor) lines.push(<span key="actor">{t('inventory.unit.by', { name: story.actor })}</span>);
        return {
          id: `${index}-${entry.at}`,
          label: t(`inventory.unit.events.${story.kind}.label`),
          title: eventTitle(story, t, branch),
          date: format.dateTime(entry.at),
          dateTime: entry.at,
          // A line each: the document, why it has no link, the reason, the cost, who.
          detail: lines.length > 0 ? <div className="flex flex-col gap-1">{lines}</div> : undefined,
        };
      }),
    [detail.lifeline, branches, showCost, t, format, strings.currency],
  );
  const next: LifeLineNext | undefined = awaitsSale(detail.unit.status)
    ? {
        label: t('inventory.unit.next.label'),
        title: t('inventory.unit.next.title'),
        detail: t('inventory.unit.next.detail'),
      }
    : undefined;
  return <LifeLine events={events} next={next} />;
}

/** One row of the details: a name and its value. */
function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-line py-2 last:border-b-0">
      <dt className="text-13 text-ink-2">{label}</dt>
      <dd className="min-w-0 text-15 text-ink">{children}</dd>
    </div>
  );
}

function UnitDetails({ detail, supplierUntil }: { detail: UnitDetail; supplierUntil: string | null }) {
  const { t, format } = useI18n();
  const access = useAccess();
  const { unit } = detail;
  const acquisition = isOneOf(ACQUISITIONS, unit.acquisition) ? t(`inventory.acquisitions.${unit.acquisition}`) : null;
  return (
    <Panel title={t('inventory.unit.details')}>
      <dl className="grid gap-x-8 @prose:grid-cols-2">
        <DetailRow label={t('inventory.unit.fields.product')}>
          {access.can('catalog.view') ? (
            // A long name wraps rather than lose its end.
            <Link
              to={`/inventory/products/${unit.product_id}`}
              className={cn(buttonClasses({ variant: 'quiet' }), '-me-4 h-auto min-h-11 shrink py-2 text-start whitespace-normal')}
            >
              <span>
                <NameParts text={unit.label} />
              </span>
            </Link>
          ) : (
            <NameParts text={unit.label} />
          )}
        </DetailRow>
        <DetailRow label={t('inventory.unit.fields.condition')}>{t(`inventory.conditions.${unit.condition}`)}</DetailRow>
        {unit.grade ? <DetailRow label={t('inventory.unit.fields.grade')}>{unit.grade}</DetailRow> : null}
        {unit.battery_health_pct !== null ? (
          <DetailRow label={t('inventory.unit.fields.battery')}>{format.percent(unit.battery_health_pct / 100)}</DetailRow>
        ) : null}
        {acquisition ? <DetailRow label={t('inventory.unit.fields.acquisition')}>{acquisition}</DetailRow> : null}
        <DetailRow label={t('inventory.unit.fields.received')}>
          <time dateTime={unit.created_at}>{format.dateTime(unit.created_at)}</time>
        </DetailRow>
        {supplierUntil ? (
          <DetailRow label={t('inventory.unit.fields.supplierWarranty')}>
            <time dateTime={supplierUntil}>{format.date(supplierUntil)}</time>
          </DetailRow>
        ) : null}
        {detail.warranty.customer_until ? (
          <DetailRow label={t('inventory.unit.fields.customerWarranty')}>
            <time dateTime={detail.warranty.customer_until}>{format.date(detail.warranty.customer_until)}</time>
          </DetailRow>
        ) : null}
        {unit.notes ? (
          <DetailRow label={t('inventory.unit.fields.notes')}>
            <span dir="auto">{unit.notes}</span>
          </DetailRow>
        ) : null}
      </dl>
    </Panel>
  );
}
