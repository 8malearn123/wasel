import { useT } from '@/i18n';
import { LanguageSwitch } from './language-switch';

// Placeholder until the app shell (plan 2.5) brings the real home, «اليوم».
export function HomePage() {
  const t = useT();
  const brand = `${import.meta.env.BASE_URL}brand`;
  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <div className="flex flex-col items-center gap-6 text-center">
        {/* The lockup in navy, and its version for dark backgrounds in the dark theme. */}
        <img src={`${brand}/lockup-horizontal.svg`} alt="" width={186} height={60} className="dark:hidden" />
        <img
          src={`${brand}/lockup-horizontal-on-dark.svg`}
          alt=""
          width={186}
          height={60}
          className="hidden dark:block"
        />
        <h1 className="text-20 font-medium">{t('shell.home.title')}</h1>
        <LanguageSwitch />
      </div>
    </main>
  );
}
