import {
  Package,
  ReceiptText,
  Search,
  ShoppingBag,
  Smartphone,
  Ticket,
  User,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { useLocation, useNavigate } from 'react-router';
import {
  Button,
  buttonClasses,
  createWedgeDetector,
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  SEARCH_DEBOUNCE_MS,
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
  SheetTitle,
  Spinner,
  StatusBadge,
  useAccess,
  useBreakpoint,
  type StatusTone,
} from '@/design';
import { isGlobalSearchType, type GlobalSearchType } from '@/domain/session';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { useGlobalSearch } from '../session';
import { useNavLabel } from './frame-hooks';
import { isVisible, sectionLink, sidebarLinks, screenState, addonPath, type NavLink } from './nav';
import { PlusMark } from './nav-parts';
import { screens } from './registry';
import { recordPath, recordStatus, searchEntries, type SearchEntry } from './search';

export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What a scan brought in, or empty. */
  initialQuery: string;
}

/**
 * Search (⌘K; ia.md rule 3): the screens the member can open, by their
 * names, and the records `api.search_global` finds: a device by its IMEI,
 * an invoice by its number, a customer by their phone. A dialog from md, a
 * sheet on phones. A scanner works in its field, on any keyboard layout.
 */
export function CommandPalette({ open, onOpenChange, initialQuery }: CommandPaletteProps) {
  const t = useT();
  const wide = useBreakpoint('md');
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const input = useRef<HTMLInputElement>(null);
  // Leaving for another screen: the frame moves focus to its title, so search does not hand it back.
  const leaving = useRef(false);

  function choose(to: string) {
    leaving.current = to !== pathname;
    onOpenChange(false);
    void navigate(to);
  }

  const title = t('frame.search.title');
  if (wide) {
    // Its ✕ beside the field, not over it in the corner.
    const close = (
      <DialogClose aria-label={t('actions.close.label')} className={buttonClasses({ variant: 'quiet', iconOnly: true })}>
        <X />
      </DialogClose>
    );
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          data-slot="command-palette"
          initialFocus={input}
          finalFocus={() => !leaving.current}
          showClose={false}
          className="mt-12 max-w-prose gap-4 self-start p-4"
        >
          <DialogTitle className="sr-only">{title}</DialogTitle>
          <PaletteBody initialQuery={initialQuery} onChoose={choose} input={input} close={close} />
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <Sheet side="bottom" open={open} onOpenChange={onOpenChange}>
      <SheetContent data-slot="command-palette" initialFocus={input} finalFocus={() => !leaving.current} className="h-full">
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
        </SheetHeader>
        {/* Room above the field for its focus ring. */}
        <SheetBody className="pt-1">
          <PaletteBody initialQuery={initialQuery} onChoose={choose} input={input} />
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

const recordIcons: Readonly<Record<GlobalSearchType, LucideIcon>> = {
  unit: Smartphone,
  document: ReceiptText,
  customer: User,
  product: Package,
  repair: Ticket,
  order: ShoppingBag,
};

interface Option {
  id: string;
  to: string;
  icon: LucideIcon;
  title: string;
  /** The section a tab is in, or what a record is. */
  detail: string | null;
  /** The name it is read by, when its text is not enough. */
  label: string | undefined;
  plus: boolean;
  /** A record's status, named: «متوفر». */
  status: { text: string; tone: StatusTone } | null;
  end: string | null;
}

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

/** The screens a member can find: sections and tabs they see, by their names. */
function useScreenEntries(): readonly SearchEntry<NavLink>[] {
  const t = useT();
  const access = useAccess();
  return useMemo(() => {
    const entries: SearchEntry<NavLink>[] = [];
    for (const screen of screens) {
      if (screen.kind === 'page') continue;
      if (screen.kind === 'section') {
        const link = sectionLink(screen.section, access);
        if (link !== null) entries.push({ title: t(screen.title), isSection: true, value: link });
        continue;
      }
      const state = screenState(screen, access);
      if (!isVisible(state)) continue;
      const plus = state.kind === 'offer' ? state.addonKey : state.kind === 'ended' && access.isOwner ? state.addonKey : null;
      const to = state.kind === 'offer' ? addonPath(state.addonKey) : screen.path;
      entries.push({ title: t(screen.title), isSection: false, value: { screen, to, plus } });
    }
    return entries;
  }, [t, access]);
}

interface PaletteBodyProps {
  initialQuery: string;
  onChoose: (to: string) => void;
  input: RefObject<HTMLInputElement | null>;
  /** The dialog's ✕, beside the field. */
  close?: ReactNode;
}

function PaletteBody({ initialQuery, onChoose, input, close }: PaletteBodyProps) {
  const t = useT();
  const access = useAccess();
  const labelOf = useNavLabel();
  const ids = useId();
  const [query, setQuery] = useState(initialQuery);
  const [active, setActive] = useState(0);
  const detector = useMemo(() => createWedgeDetector(), []);
  const entries = useScreenEntries();
  const records = useGlobalSearch(useDebounced(query, SEARCH_DEBOUNCE_MS));
  const trimmed = query.trim();

  const screenOptions: Option[] = useMemo(() => {
    // Nothing typed yet: the member's sections, as a way to jump.
    const links = trimmed === '' ? [...sidebarLinks(access).sections, ...sidebarLinks(access).end] : searchEntries(entries, trimmed);
    return links.map((link) => {
      const section = screens.find((screen) => screen.section === link.screen.section && screen.kind === 'section');
      const title = t(link.screen.title);
      const inSection = link.screen.kind === 'tab' && section !== undefined ? t(section.title) : null;
      return {
        id: `screen-${link.screen.id}`,
        to: link.to,
        icon: link.screen.icon,
        title,
        detail: inSection,
        label: labelOf(link, title) ?? (inSection === null ? undefined : t('frame.search.inSection', { screen: title, section: inSection })),
        plus: link.plus !== null,
        status: null,
        end: null,
      };
    });
  }, [trimmed, entries, access, t, labelOf]);

  const recordOptions: Option[] = useMemo(
    () =>
      records.results.flatMap((result) => {
        const to = recordPath(result);
        if (to === null || !isGlobalSearchType(result.type)) return [];
        const status = recordStatus(result);
        return [
          {
            id: `record-${result.type}-${result.id}`,
            to,
            icon: recordIcons[result.type],
            title: result.title,
            detail: result.subtitle,
            label: undefined,
            plus: false,
            status: status === null ? null : { text: t(status.key), tone: status.tone },
            end: t(`frame.search.types.${result.type}`),
          },
        ];
      }),
    [records.results, t],
  );

  const options = [...screenOptions, ...recordOptions];
  const current = options.length === 0 ? -1 : Math.min(active, options.length - 1);
  const activeId = current === -1 ? undefined : `${ids}-${options[current]?.id ?? ''}`;

  useEffect(() => {
    if (activeId !== undefined) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const step = detector.push(event.nativeEvent);
    if (step.type === 'scan') {
      // What the scanner meant, from the keys' places, not what the layout typed.
      event.preventDefault();
      setQuery(step.text);
      setActive(0);
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (options.length === 0) return;
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      setActive((current + delta + options.length) % options.length);
    } else if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault();
      const option = options[current];
      if (option) onChoose(option.to);
    }
  }

  const listId = `${ids}-list`;
  const searching = records.status === 'loading';
  const nothing = trimmed !== '' && options.length === 0 && !searching && records.status !== 'error';

  function group(name: string, list: readonly Option[], extra?: ReactNode) {
    if (list.length === 0 && extra === undefined) return null;
    const labelId = `${ids}-${name}`;
    return (
      <div role="group" aria-labelledby={labelId} className="flex flex-col gap-1">
        <div id={labelId} role="presentation" className="flex items-center gap-2 px-3 pt-2 text-12 text-ink-2">
          {name}
          {extra}
        </div>
        {list.map((option) => {
          const index = options.indexOf(option);
          const Icon = option.icon;
          return (
            <div
              key={option.id}
              id={`${ids}-${option.id}`}
              role="option"
              aria-selected={index === current}
              aria-label={option.label}
              onMouseMove={() => setActive(index)}
              onClick={() => onChoose(option.to)}
              className={cn(
                'flex min-h-12 cursor-pointer items-center gap-3 rounded-12 px-3 py-2',
                index === current ? 'bg-surface' : undefined,
              )}
            >
              <Icon aria-hidden className="size-5 shrink-0 text-ink-2" />
              {/* At the row's start, each line cut at its own end: dir="auto" gives «iPhone 15 Pro Max» its «…» after it, not before. */}
              <span className="flex min-w-0 flex-1 flex-col items-start">
                <span dir="auto" data-slot="option-title" className="max-w-full truncate text-15 text-ink">
                  {option.title}
                </span>
                {option.detail === null ? null : (
                  <span dir="auto" className="max-w-full truncate text-13 text-ink-2">
                    {option.detail}
                  </span>
                )}
              </span>
              {option.plus ? <PlusMark /> : null}
              {option.status === null ? null : (
                <StatusBadge tone={option.status.tone} className="shrink-0">
                  {option.status.text}
                </StatusBadge>
              )}
              {option.end === null ? null : <span className="shrink-0 text-13 text-ink-2">{option.end}</span>}
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Field label={t('frame.search.label')} hideLabel className="min-w-0 flex-1">
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute start-4 top-1/2 size-5 -translate-y-1/2 text-ink-2" />
            <Input
              ref={input}
              size="lg"
              role="combobox"
              aria-expanded={options.length > 0}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={activeId}
              value={query}
              placeholder={t('frame.search.placeholder')}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              onKeyDown={onKeyDown}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              enterKeyHint="go"
              className="ps-12"
            />
          </div>
        </Field>
        {close}
      </div>
      <div
        id={listId}
        role="listbox"
        aria-label={t('frame.search.title')}
        aria-busy={searching}
        className="-mx-1 flex max-h-96 flex-col gap-2 overflow-y-auto px-1"
      >
        {group(t('frame.search.screens'), screenOptions)}
        {/* A list holds options and their groups only: the spinner is a picture, and the count below is read once the records are in. */}
        {group(t('frame.search.records'), recordOptions, searching ? <Spinner size="sm" decorative /> : undefined)}
      </div>
      {records.status === 'error' ? (
        <div className="flex flex-wrap items-center gap-3 rounded-12 bg-bad-tint p-3" role="alert">
          <p className="min-w-0 flex-1 text-13 text-ink">
            <span className="font-semibold">{t('frame.search.failed')}</span> {t('frame.search.failedFix')}
          </p>
          <Button onClick={records.retry}>{t('actions.retry.label')}</Button>
        </div>
      ) : null}
      {nothing ? (
        <EmptyState icon={<Search />} title={t('frame.search.empty', { query: trimmed })} description={t('frame.search.emptyFix')} headingLevel={2} />
      ) : null}
      <p role="status" className="sr-only">
        {trimmed === '' || searching ? '' : t('actions.search.done', { count: options.length })}
      </p>
    </div>
  );
}
