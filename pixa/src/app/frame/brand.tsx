import { Link } from 'react-router';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';

const brand = `${import.meta.env.BASE_URL}brand`;

/**
 * PIXA's mark, leading to where the member starts. `lockup`: the mark and
 * the name (the full sidebar), in navy, or its version for dark
 * backgrounds; else the app icon alone, which reads on both. At least
 * 44px each way, as every target: the mark is smaller than its link.
 */
export function BrandLink({ lockup = false, className }: { lockup?: boolean; className?: string }) {
  const t = useT();
  const name = t('shell.app.name');
  return (
    <Link to="/" aria-label={name} className={cn('flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-12', className)}>
      {lockup ? (
        <>
          <img src={`${brand}/lockup-horizontal.svg`} alt="" width={99} height={32} className="dark:hidden" />
          <img src={`${brand}/lockup-horizontal-on-dark.svg`} alt="" width={99} height={32} className="hidden dark:block" />
        </>
      ) : (
        <img src={`${brand}/app-icon.svg`} alt="" width={36} height={36} />
      )}
    </Link>
  );
}
