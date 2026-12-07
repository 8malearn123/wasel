import { useState } from 'react';
import { useToast } from '@/design';
import { useI18n, type Language } from '@/i18n';

/**
 * The switch to the other language: its name in its own words («English»
 * in Arabic, «العربية» in English), as language pickers say it, and the
 * switch itself. When English cannot load (offline) the language stays, and
 * a toast says why.
 */
export function useLanguageSwitch() {
  const { language, t, setLanguage } = useI18n();
  const toast = useToast();
  const [pending, setPending] = useState(false);
  const next: Language = language === 'ar' ? 'en' : 'ar';

  async function choose() {
    setPending(true);
    try {
      await setLanguage(next);
    } catch {
      toast.error(t('language.switchFailed'), t('language.switchFailedFix'));
    } finally {
      setPending(false);
    }
  }

  return { next, label: t(`language.${next}`), pending, choose: () => void choose() };
}
