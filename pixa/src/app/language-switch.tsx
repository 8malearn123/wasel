import { Languages } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/design';
import { useI18n, type Language } from '@/i18n';

/**
 * Switches between Arabic and English. Its label is the other language in
 * its own words («English» in Arabic, «العربية» in English), as language
 * pickers do, with `lang` so screen readers say it right.
 */
export function LanguageSwitch() {
  const { language, t, setLanguage } = useI18n();
  const [pending, setPending] = useState(false);
  const next: Language = language === 'ar' ? 'en' : 'ar';

  async function choose() {
    setPending(true);
    try {
      await setLanguage(next);
    } catch {
      // English did not load (offline): the language stays as it is.
      // TODO(plan 2.4, Toast): say so, and how to fix it.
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
