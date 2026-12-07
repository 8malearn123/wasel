import { Link } from 'react-router';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';

const brand = `${import.meta.env.BASE_URL}brand`;

/** The mark and the name, in navy, or its version for dark backgrounds; `height` in px. */
function Lockup({ height = 32 }: { height?: number }) {
  const width = Math.round((height * 99) / 32);
  return (
    <>
      <img src={`${brand}/lockup-horizontal.svg`} alt="" width={width} height={height} className="dark:hidden" />
      <img src={`${brand}/lockup-horizontal-on-dark.svg`} alt="" width={width} height={height} className="hidden dark:block" />
    </>
  );
}

/**
 * PIXA's mark, leading to where the member starts. `lockup`: the mark and
 * the name (the full sidebar); else the app icon alone, which reads on
 * both. At least 44px each way, as every target: the mark is smaller than
 * its link.
 */
export function BrandLink({ lockup = false, className }: { lockup?: boolean; className?: string }) {
  const t = useT();
  const name = t('shell.app.name');
  return (
    <Link to="/" aria-label={name} className={cn('flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-12', className)}>
      {lockup ? <Lockup /> : <img src={`${brand}/app-icon.svg`} alt="" width={36} height={36} />}
    </Link>
  );
}

/** The mark and the name, leading nowhere: while the app opens. */
export function BrandLockup({ height, className }: { height?: number; className?: string }) {
  const t = useT();
  return (
    <span role="img" aria-label={t('shell.app.name')} className={cn('flex shrink-0', className)}>
      <Lockup height={height} />
    </span>
  );
}
