import { lazy, Suspense, useRef } from 'react';
import {
  classifyScan,
  ScanInput,
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Spinner,
  type ScanEvent,
} from '@/design';
import { useT } from '@/i18n';

const CameraReader = lazy(async () => ({ default: (await import('./camera-reader')).CameraReader }));

export interface ScanSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What was read or typed; the sheet has closed by then. */
  onScan: (scan: ScanEvent) => void;
}

/**
 * «مسح» on phones and tablets (ia.md rule 3): the camera, and the number
 * typed by hand under it, which always works. What it reads goes to the
 * screen that takes scans, else to search. The camera runs only while the
 * sheet is open.
 */
export function ScanSheet({ open, onOpenChange, onScan }: ScanSheetProps) {
  const t = useT();
  // Handing a scan on: search opens next and takes focus, so the sheet does not hand it back.
  const handedOn = useRef(false);

  function deliver(scan: ScanEvent) {
    handedOn.current = true;
    onOpenChange(false);
    onScan(scan);
  }

  return (
    <Sheet
      side="bottom"
      open={open}
      onOpenChange={(next) => {
        if (next) handedOn.current = false;
        onOpenChange(next);
      }}
    >
      <SheetContent data-slot="scan-sheet" finalFocus={() => !handedOn.current}>
        <SheetHeader>
          <SheetTitle>{t('nav.scan')}</SheetTitle>
          <SheetDescription>{t('frame.scan.description')}</SheetDescription>
        </SheetHeader>
        <SheetBody className="flex flex-col gap-4">
          {open ? (
            <Suspense
              fallback={
                <div className="grid aspect-4/3 place-items-center rounded-18 bg-navy text-on-navy">
                  <Spinner label={t('frame.scan.starting')} />
                </div>
              }
            >
              <CameraReader onRead={(text) => deliver({ result: classifyScan(text), source: 'camera' })} />
            </Suspense>
          ) : null}
          <ScanInput label={t('frame.scan.manual')} onScan={deliver} />
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
