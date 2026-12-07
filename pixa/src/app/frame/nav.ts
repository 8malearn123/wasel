import { decideAddonGate, type Access } from '@/domain/access';
import { SECTIONS, screens, sectionScreen, sectionTabs, type LayoutRole, type ScreenDef, type SectionKey } from './registry';

/*
 * What a member sees of the registry (docs/design/ia.md): the sections and
 * tabs they may open, the owner's «+» for an add-on the shop does not have,
 * the tab bar of their role, «المزيد», and where they start. Pure: it reads
 * the member's Access (permissions, features, mode) and nothing else.
 */

/**
 * A screen, for one member:
 * - `open`: theirs to use. In read-only mode, also a feature the shop had.
 * - `ended`: its add-on ended. Its data stays readable under a notice
 *   (contracts 1.9), and the owner can add it again.
 * - `offer`: the owner, and an add-on the shop never had: «+», to its page.
 * - `unavailable`: a member of the team, and a feature the shop does not have.
 * - `forbidden`: their permissions do not include it.
 *
 * The menu shows the first three; a link to the last two says why it is closed.
 */
export type ScreenState =
  | { kind: 'open' }
  | { kind: 'ended'; addonKey: string | null }
  | { kind: 'offer'; addonKey: string }
  | { kind: 'unavailable' }
  | { kind: 'forbidden' };

export function holdsPermissions(screen: ScreenDef, access: Access): boolean {
  const any = screen.anyOf ?? [];
  const all = screen.allOf ?? [];
  return (any.length === 0 || any.some((key) => access.can(key))) && all.every((key) => access.can(key));
}

export function screenState(screen: ScreenDef, access: Access): ScreenState {
  if (!holdsPermissions(screen, access)) return { kind: 'forbidden' };
  if (screen.feature === undefined) return { kind: 'open' };
  const decision = decideAddonGate(access, screen.feature);
  const addonKey = access.feature(screen.feature)?.addon_key ?? null;
  switch (decision.kind) {
    case 'open':
      return { kind: 'open' };
    case 'offer':
      return decision.hadIt ? { kind: 'ended', addonKey } : { kind: 'offer', addonKey: decision.addonKey };
    case 'unavailable':
      return decision.hadIt ? { kind: 'ended', addonKey } : { kind: 'unavailable' };
    case 'read_only':
      // Read-only, and never had it: the owner's «+» leads to the add-on, added once they pay.
      return decision.owner && addonKey !== null ? { kind: 'offer', addonKey } : { kind: 'unavailable' };
  }
}

/** Shown in the menu: open, ended, or the owner's offer. */
export function isVisible(state: ScreenState): boolean {
  return state.kind === 'open' || state.kind === 'ended' || state.kind === 'offer';
}

/** A place in the menu, the tab bar, a section's tabs or search. */
export interface NavLink {
  screen: ScreenDef;
  /** Where it leads: the screen, or the page of the add-on it needs (ia.md rule 4). */
  to: string;
  /** The add-on that is not on, for the owner's «+». Null when it is on, or for the team. */
  plus: string | null;
}

/** Where a visible screen's link leads: an add-on's page for an offer, else the screen. Null when hidden. */
function linkTo(screen: ScreenDef, state: ScreenState, access: Access): NavLink | null {
  switch (state.kind) {
    case 'open':
      return { screen, to: screen.path, plus: null };
    case 'ended':
      return { screen, to: screen.path, plus: access.isOwner ? state.addonKey : null };
    case 'offer':
      return { screen, to: addonPath(state.addonKey), plus: state.addonKey };
    default:
      return null;
  }
}

export const addonPath = (addonKey: string) => `/addons/${addonKey}`;

/** The link's section is the one on screen. */
export function isCurrentSection(link: NavLink, current: ScreenDef | null): boolean {
  return current !== null && link.screen.section === current.section;
}

const STATE_ORDER: Readonly<Record<ScreenState['kind'], number>> = {
  open: 0,
  ended: 1,
  offer: 2,
  unavailable: 3,
  forbidden: 4,
};

/** The screens a section's link can lead to: its own (unless it only leads on), then its tabs. */
function destinations(section: SectionKey): readonly ScreenDef[] {
  return sectionTabs(section);
}

/**
 * The section's best screen for this member: the first open, else the
 * first ended, else the first offered; with its state. Null when none shows.
 */
export function sectionTarget(section: SectionKey, access: Access): { screen: ScreenDef; state: ScreenState } | null {
  let best: { screen: ScreenDef; state: ScreenState } | null = null;
  for (const screen of destinations(section)) {
    const state = screenState(screen, access);
    if (best === null || STATE_ORDER[state.kind] < STATE_ORDER[best.state.kind]) best = { screen, state };
  }
  return best !== null && isVisible(best.state) ? best : null;
}

/** A section in the menu, named and drawn as its own entry, leading to its best screen. */
export function sectionLink(section: SectionKey, access: Access): NavLink | null {
  const target = sectionTarget(section, access);
  if (target === null) return null;
  const link = linkTo(target.screen, target.state, access);
  return link === null ? null : { ...link, screen: sectionScreen(section) };
}

/** The eight sections of ia.md: the sidebar's list, before add-ons and settings. */
export const MAIN_SECTIONS: readonly SectionKey[] = SECTIONS.filter((section) => section !== 'addons' && section !== 'settings');

export interface SidebarLinks {
  sections: readonly NavLink[];
  /** «الإضافات», for the owner, and «الإعدادات», under a line. */
  end: readonly NavLink[];
}

export function sidebarLinks(access: Access): SidebarLinks {
  const links = (keys: readonly SectionKey[]) =>
    keys.map((section) => sectionLink(section, access)).filter((link): link is NavLink => link !== null);
  return { sections: links(MAIN_SECTIONS), end: links(['addons', 'settings']) };
}

/** A section's tabs (one level, ia.md rule 1), when it has two or more to show. */
export function tabLinks(section: SectionKey, access: Access): readonly NavLink[] {
  const links = sectionTabs(section)
    .map((screen) => linkTo(screen, screenState(screen, access), access))
    .filter((link): link is NavLink => link !== null);
  return links.length > 1 ? links : [];
}

/**
 * Where a section's own address leads (`/inventory`): its best screen the
 * member holds the permission for, whatever the shop has (AddonGate then
 * says what is missing). Null when they hold none: forbidden.
 */
export function sectionLanding(section: SectionKey, access: Access): string | null {
  const target = sectionTarget(section, access);
  if (target !== null) return target.screen.path;
  const permitted = destinations(section).find((screen) => screenState(screen, access).kind !== 'forbidden');
  return permitted?.path ?? null;
}

// ---------------------------------------------------------------------------
// The tab bar and «المزيد» (phones and tablets)
// ---------------------------------------------------------------------------

/** A slot of the tab bar: a section, the first of several that is open, or «مسح». */
type TabSlot = SectionKey | readonly SectionKey[] | 'scan';

/**
 * The tab bars of ia.md, «الشريط السفلي»; «المزيد» always ends them. The
 * manager has no row there: they lay out as the owner, whose sections they
 * see but add-ons and settings' owner tabs.
 */
const TAB_BARS: Readonly<Record<Exclude<LayoutRole, 'custom'>, readonly TabSlot[]>> = {
  owner: ['today', 'sell', 'scan', ['repairs', 'inventory']],
  manager: ['today', 'sell', 'scan', ['repairs', 'inventory']],
  cashier: ['sell', 'sales', 'scan', 'customers'],
  technician: ['repairs', 'scan', 'inventory'],
  accountant: ['reports', 'sales'],
};

export type TabBarItem = { kind: 'section'; link: NavLink } | { kind: 'scan' } | { kind: 'more' };

function openSectionLink(section: SectionKey, access: Access): NavLink | null {
  const target = sectionTarget(section, access);
  return target !== null && target.state.kind === 'open' ? sectionLink(section, access) : null;
}

function slotsFor(role: LayoutRole, access: Access): readonly TabSlot[] {
  if (role !== 'custom') return TAB_BARS[role];
  // A custom role (ia.md: «القائمة تُبنى منها»): its first three sections, «مسح» after the second.
  const own = MAIN_SECTIONS.filter((section) => sectionLink(section, access)?.plus === null).slice(0, 3);
  return [...own.slice(0, 2), 'scan', ...own.slice(2)];
}

export function tabBarItems(role: LayoutRole, access: Access): readonly TabBarItem[] {
  const items: TabBarItem[] = [];
  for (const slot of slotsFor(role, access)) {
    if (slot === 'scan') {
      items.push({ kind: 'scan' });
      continue;
    }
    // «المخزون» takes «الصيانة»'s place while the shop does not have it on.
    const link =
      typeof slot === 'string'
        ? sectionLink(slot, access)
        : (slot.map((section) => openSectionLink(section, access)).find((found) => found !== null) ??
          sectionLink(slot[0] ?? 'today', access));
    // The team sees only what is on; the owner's «+» lives in the menu, not on a tab.
    if (link !== null && link.plus === null) items.push({ kind: 'section', link });
  }
  items.push({ kind: 'more' });
  return items;
}

export interface MoreLinks {
  /** The role's other sections, «+» included for the owner. */
  sections: readonly NavLink[];
  addons: NavLink | null;
  settings: NavLink | null;
}

/** «المزيد», in ia.md's order: the other sections, add-ons for the owner, settings; then the account. */
export function moreLinks(role: LayoutRole, access: Access): MoreLinks {
  const onBar = new Set(
    tabBarItems(role, access).flatMap((item) => (item.kind === 'section' ? [item.link.screen.section] : [])),
  );
  return {
    sections: MAIN_SECTIONS.filter((section) => !onBar.has(section))
      .map((section) => sectionLink(section, access))
      .filter((link): link is NavLink => link !== null),
    addons: sectionLink('addons', access),
    settings: sectionLink('settings', access),
  };
}

/**
 * Where full-screen selling leads out to when it was the first screen
 * opened (the cashier starts there): the role's next section on the tab
 * bar, else their first section but selling.
 */
export function fullscreenExitPath(role: LayoutRole, access: Access): string {
  for (const item of tabBarItems(role, access)) {
    if (item.kind === 'section' && item.link.screen.section !== 'sell') return item.link.to;
  }
  for (const section of MAIN_SECTIONS) {
    const link = section === 'sell' ? null : sectionLink(section, access);
    if (link !== null && link.plus === null) return link.to;
  }
  return sectionScreen('today').path;
}

// ---------------------------------------------------------------------------
// Where a member starts
// ---------------------------------------------------------------------------

/**
 * The screen `/v2` opens (ia.md, «يبدأ في»): the role's own (the owner and
 * the manager «اليوم», the cashier «البيع», the technician «لوحة الفني»,
 * the accountant «التقارير») when they can open it; otherwise, and for a
 * custom role, the first section they can open.
 */
export function startPath(role: LayoutRole, access: Access): string {
  const own = screens.find((screen) => screen.startFor?.includes(role));
  if (own !== undefined) {
    const target = own.index === 'first-tab' ? sectionTarget(own.section, access) : { screen: own, state: screenState(own, access) };
    if (target !== null && (target.state.kind === 'open' || target.state.kind === 'ended')) return target.screen.path;
  }
  for (const section of MAIN_SECTIONS) {
    const target = sectionTarget(section, access);
    if (target !== null && target.state.kind !== 'offer') return target.screen.path;
  }
  return sectionScreen('today').path;
}
