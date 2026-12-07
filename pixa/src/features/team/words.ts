import { useI18n } from '@/i18n';
import { permissionMessage, type CatalogPermission } from './model';

/**
 * A permission's name in plain words (`permissions.*`), or the database's
 * own in the app's language for a key the catalog does not have yet.
 */
export function usePermissionName(): (permission: Pick<CatalogPermission, 'key' | 'name_ar' | 'name_en'>) => string {
  const { t, language } = useI18n();
  return (permission) => {
    const message = permissionMessage(permission.key);
    if (message !== null) return t(message);
    return language === 'ar' ? permission.name_ar : permission.name_en;
  };
}
