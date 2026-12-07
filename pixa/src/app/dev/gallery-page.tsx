import { useEffect } from 'react';
import { NavLink, Outlet } from 'react-router';
import { PageHeader } from '@/design';
import { cn } from '@/lib/utils';
import { LanguageSwitch } from '../language-switch';
import { ThemeSwitch } from './theme-switch';

/** The gallery's pages, in the order of the plan: foundations first, then what is built on them. */
const galleryPages = [
  { path: '', label: 'الأساس' },
  { path: 'components', label: 'المكوّنات' },
  { path: 'surfaces', label: 'الأسطح والطبقات' },
  { path: 'lists', label: 'القوائم' },
  { path: 'server-lists', label: 'القوائم من الخادم' },
  { path: 'overlays', label: 'الأوراق والتنبيهات' },
  { path: 'input', label: 'الإدخال والمسح' },
  { path: 'access', label: 'الوصول والإضافات' },
] as const;

/**
 * /v2/dev/ui: every token and component of the design system, in Arabic, in
 * light and dark, one page per part (a single page had grown past 14,000px on
 * a phone). Loaded on its own (lazy routes), so the app never ships it.
 */
export function GalleryPage() {
  useEffect(() => {
    const previous = document.title;
    document.title = 'نظام التصميم · PIXA';
    return () => {
      document.title = previous;
    };
  }, []);

  return (
    <main className="mx-auto flex max-w-page flex-col gap-12 px-4 pb-12 sm:px-6">
      <div className="flex flex-col gap-2">
        <PageHeader
          title="نظام التصميم"
          description="«الدرج»: الألوان، والخط، والمكوّنات، بالفاتح والداكن."
          actions={
            <>
              <LanguageSwitch />
              <ThemeSwitch />
            </>
          }
        />
        <nav aria-label="أقسام نظام التصميم" className="flex flex-wrap gap-2">
          {galleryPages.map((page) => (
            <NavLink
              key={page.path}
              to={page.path === '' ? '/dev/ui' : `/dev/ui/${page.path}`}
              end
              className={({ isActive }) =>
                cn(
                  'inline-flex h-11 items-center rounded-12 border px-4 text-15 font-medium transition-colors',
                  isActive ? 'border-transparent bg-ink text-panel' : 'border-line bg-panel text-ink-2 hover:text-ink',
                )
              }
            >
              {page.label}
            </NavLink>
          ))}
        </nav>
      </div>
      <Outlet />
    </main>
  );
}
