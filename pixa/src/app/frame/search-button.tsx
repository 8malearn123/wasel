import { Search } from 'lucide-react';
import { IconButton } from '@/design';
import { useT } from '@/i18n';
import { useFrameControls } from './frame-controls';

/** ⌘K on Apple's keyboards, Ctrl+K on the others. Read once: the keyboard does not change. */
const APPLE = typeof navigator !== 'undefined' && /mac|iphone|ipad|ipod/i.test(navigator.userAgent);
const SHORTCUT = APPLE ? '⌘K' : 'Ctrl K';

/**
 * Opens search. `field`: a wide button that looks like a field, with the
 * shortcut (the sidebar); `icon`: the icon alone (the top bar below 1024px).
 */
export function SearchButton({ variant }: { variant: 'field' | 'icon' }) {
  const t = useT();
  const { openSearch } = useFrameControls();
  const label = t('frame.search.open');

  if (variant === 'field') {
    return (
      <button
        type="button"
        aria-keyshortcuts="Meta+K Control+K"
        onClick={() => openSearch()}
        className="flex h-11 w-full cursor-pointer items-center gap-3 rounded-12 border border-line bg-surface px-3 text-15 text-ink-2 transition-colors hover:text-ink"
      >
        <Search aria-hidden className="size-5 shrink-0" />
        <span className="flex-1 text-start">{label}</span>
        <kbd dir="ltr" className="rounded-8 border border-line bg-panel px-2 font-sans text-12 text-ink-2">
          {SHORTCUT}
        </kbd>
      </button>
    );
  }

  return <IconButton label={label} icon={<Search />} aria-keyshortcuts="Meta+K Control+K" onClick={() => openSearch()} />;
}
