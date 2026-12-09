import { useEffect, useMemo, useState } from 'react';
import { cn } from '@/lib/utils';
import { preloadQrCode, qrCodeReady, qrEncoder } from './qr-loader';

/** The quiet zone around the code, in modules: four, as the standard asks. */
const QUIET = 4;

export interface QrCodeProps {
  /** What it encodes: the e-invoice's TLV in base64 (ZATCA), a link. */
  value: string;
  /** What it is, read by screen readers: «رمز التحقق من الفاتورة». */
  label: string;
  /** Its size: `size-32` (128px) by default. */
  className?: string;
}

/**
 * A QR code, drawn as one SVG path so it prints sharp at any size. Dark on
 * light whatever the theme (data-paper): a scanner reads it the usual way.
 * Its encoder loads on first use; until then an empty square holds its place.
 */
export function QrCode({ value, label, className }: QrCodeProps) {
  const [ready, setReady] = useState(qrCodeReady);
  useEffect(() => {
    if (ready) return;
    let live = true;
    void preloadQrCode().then((loaded) => {
      if (live && loaded) setReady(true);
    });
    return () => {
      live = false;
    };
  }, [ready]);
  const code = useMemo(() => {
    const encode = ready ? qrEncoder() : null;
    return encode ? encode(value) : null;
  }, [ready, value]);
  const box = cn('block size-32 shrink-0 bg-panel text-ink', className);

  if (code === null) return <span role="img" aria-label={label} aria-busy="true" data-paper="" className={box} />;
  const side = code.size + QUIET * 2;
  return (
    <svg
      role="img"
      aria-label={label}
      data-paper=""
      data-slot="qr-code"
      viewBox={`${-QUIET} ${-QUIET} ${side} ${side}`}
      shapeRendering="crispEdges"
      className={box}
    >
      <path d={code.path} fill="currentColor" />
    </svg>
  );
}
