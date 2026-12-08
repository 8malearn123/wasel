import { useMemo, useState, type FormEvent } from 'react';
import { useRpcMutation } from '@/backend';
import {
  Button,
  buttonClasses,
  Notice,
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  useToast,
} from '@/design';
import { useI18n } from '@/i18n';
import { useInventoryErrorText } from './errors';
import { OptionsBuilder } from './options-builder';
import { allPriced, EMPTY_OPTIONS, MAX_OPTIONS, optionKey, planOptions, type OptionsDraft } from './options';
import type { Identity, ProductDetail } from './types';

export interface AddOptionsSheetProps {
  detail: ProductDetail;
  /** A new number each time the sheet opens: the form starts empty. */
  session: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Options added to a product that has some: the same colors × storages, the
 * product's options marked and left out, then one save_variant each. When
 * one fails part of the way, those added stay added and the rest stay in
 * the sheet, to send again.
 */
export function AddOptionsSheet({ detail, session, open, onOpenChange }: AddOptionsSheetProps) {
  const { t } = useI18n();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>{t('inventory.addOptions.title')}</SheetTitle>
          <SheetDescription>
            <span dir="auto">{detail.product.name}</span>
          </SheetDescription>
        </SheetHeader>
        <AddOptionsForm key={session} detail={detail} onDone={() => onOpenChange(false)} />
      </SheetContent>
    </Sheet>
  );
}

/** What each new option is known by: as its product's other options, or as its tracking asks. */
function identityOf(detail: ProductDetail): Identity {
  const first = detail.variants[0];
  if (first) return first.identity;
  if (detail.product.tracking !== 'serialized') return 'none';
  return detail.product.kind === 'device' ? 'imei' : 'serial';
}

function AddOptionsForm({ detail, onDone }: { detail: ProductDetail; onDone: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const { product } = detail;
  const [options, setOptions] = useState<OptionsDraft>(EMPTY_OPTIONS);
  // Added in this sheet already, before the product's page has them back.
  const [added, setAdded] = useState<readonly string[]>([]);
  const [sent, setSent] = useState(false);
  const [running, setRunning] = useState(false);
  const [partly, setPartly] = useState<{ done: number; total: number } | null>(null);
  const save = useRpcMutation<{ variant_id: string; version: number }>('save_variant');
  const error = useInventoryErrorText(save.error);

  const existing = useMemo(
    () => new Set([...detail.variants.map((variant) => optionKey(variant.storage, variant.color, variant.region)), ...added]),
    [detail.variants, added],
  );
  const plan = useMemo(() => planOptions(options, existing), [options, existing]);
  const nothingNew = plan.add.length === 0 && plan.existing.length > 0;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSent(true);
    if (running || plan.add.length === 0 || plan.add.length > MAX_OPTIONS || !allPriced(plan)) return;
    setRunning(true);
    setPartly(null);
    const identity = identityOf(detail);
    const total = plan.add.length;
    let done = 0;
    for (const option of plan.add) {
      try {
        await save.mutateAsync({
          product_id: product.id,
          ...(option.color !== null ? { color: option.color } : {}),
          ...(option.storage !== null ? { storage: option.storage } : {}),
          identity,
          price: option.reading.kind === 'amount' ? option.reading.halalas : 0,
        });
        done += 1;
        setAdded((keys) => [...keys, option.key]);
      } catch {
        setPartly(done > 0 ? { done, total } : null);
        setRunning(false);
        return;
      }
    }
    setRunning(false);
    toast.success(t('inventory.addOptions.submit.done', { count: done }));
    onDone();
  };

  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="flex min-h-0 flex-1 flex-col">
      <SheetBody className="flex flex-col gap-4">
        <OptionsBuilder kind={product.kind} value={options} onChange={setOptions} plan={plan} showErrors={sent && !nothingNew} />
        {nothingNew ? <Notice title={t('inventory.addOptions.nothingNew')} /> : null}
        {error ? (
          <Notice
            tone="bad"
            alert
            title={error.message}
            description={partly ? `${t('inventory.addOptions.partly', partly)} ${error.hint ?? ''}`.trim() : error.hint}
          />
        ) : null}
      </SheetBody>
      <SheetFooter>
        <SheetClose className={buttonClasses()}>{t('actions.cancel.label')}</SheetClose>
        <Button type="submit" variant="primary" loading={running}>
          {t('inventory.addOptions.submit.label')}
        </Button>
      </SheetFooter>
    </form>
  );
}
