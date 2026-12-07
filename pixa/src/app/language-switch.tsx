import { Languages } from 'lucide-react';
import { Button } from '@/design';
import { useLanguageSwitch } from './use-language-switch';

/** Switches between Arabic and English, with `lang` on its label so screen readers say it right. */
export function LanguageSwitch() {
  const { next, label, pending, choose } = useLanguageSwitch();
  return (
    <Button variant="quiet" icon={<Languages />} lang={next} loading={pending} onClick={choose}>
      {label}
    </Button>
  );
}
