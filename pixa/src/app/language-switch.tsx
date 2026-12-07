import { Languages } from 'lucide-react';
import { useState } from 'react';
import { Button, useToast } from '@/design';
import { useI18n, type Language } from '@/i18n';

/**
 * Switches between Arabic and English. Its label is the other language in
 * its own words («English» in Arabic, «العربية» in English), as language
 * pickers do, with `lang` so screen readers say it right.
 */
export function LanguageSwitch() {
  const { language, t, setLanguage } = useI18n();
  const toast = useToast();
  const [pending, setPending] = useState(false);
  const next: Language = language === 'ar' ? 'en' : 'ar';

  async function choose() {
    setPending(true);
    try {
      await setLanguage(next);
    } catch {
      // English did not load (offline): the language stays as it is, and a toast says why.
      toast.error(t('language.switchFailed'), t('language.switchFailedFix'));
    } finally {
      setPending(false);
    }
  }

  return (
    <Button variant="quiet" icon={<Languages />} lang={next} loading={pending} onClick={() => void choose()}>
      {t(`language.${next}`)}
    </Button>
  );
}
