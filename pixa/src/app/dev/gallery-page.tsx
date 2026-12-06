import { useEffect } from 'react';
import { PageHeader } from '@/design';
import { LanguageSwitch } from '../language-switch';
import { ComponentsDemo } from './components-demo';
import { Foundations } from './foundations';
import { SurfacesDemo } from './surfaces-demo';
import { ThemeSwitch } from './theme-switch';

/**
 * /v2/dev/ui: every token and component of the design system, in Arabic, in
 * light and dark. Loaded on its own (a lazy route), so the app never ships it.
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
      <Foundations />
      <ComponentsDemo />
      <SurfacesDemo />
    </main>
  );
}
