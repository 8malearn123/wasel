import type { DesignStrings } from '@/design';
import type { Translate } from '@/i18n';

/** The design system's words, from the catalog in the app's language (`design.*` and «أغلق»). */
export function designStrings(t: Translate): DesignStrings {
  return {
    currency: t('design.currency'),
    copy: t('design.copy'),
    copied: t('design.copied'),
    copyFailed: t('design.copyFailed'),
    loading: t('design.loading'),
    close: t('actions.close.label'),
  };
}
