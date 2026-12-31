// How one person has arranged the public Library (components/PublicGallery.tsx; docs/features/public-library.md
// § Arrange). Pure: the list of sections, the choices, how a stored copy is read back, and the small steps the Arrange
// panel takes. The page's order is the order here unless somebody moved something.
//
// Kept on this device, one copy per account (a guest has one too), under a versioned key. What is stored is never
// trusted: a section this build does not know is dropped, one it knows and the copy lacks goes where it belongs by
// default (so a section shipped later appears for people with an order of their own), and a value that is not a choice
// falls back to the default. Storage that is blocked, full or broken reads as "nothing arranged", and never breaks the
// page: the choice then lasts for this visit. Nothing is written until somebody changes something.
import { readStored, removeStored, writeStored } from '../components/ds/storage';
import { SLUG_RE } from '../shared/comic/publication';
import { knownStyle } from './libraryStyles';

/** Every section of the page, top to bottom as it ships, with the name Arrange gives it. */
export const LIBRARY_SECTIONS = [
  { id: 'featured', name: 'Featured comic' },
  { id: 'reading', name: 'Continue reading' },
  { id: 'picks', name: 'For you' },
  { id: 'soon', name: 'Coming soon' },
  { id: 'series', name: 'Series and collections' },
  { id: 'new', name: 'New comics' },
  { id: 'originals', name: 'Studio Originals' },
  { id: 'kids', name: 'Kids-friendly' },
  { id: 'styles', name: 'Browse by style' },
  { id: 'all', name: 'All comics' },
  { id: 'samples', name: 'Studio samples' }
] as const;

export type LibrarySectionId = (typeof LIBRARY_SECTIONS)[number]['id'];
export const LIBRARY_SECTION_IDS: readonly LibrarySectionId[] = LIBRARY_SECTIONS.map((section) => section.id);
export const sectionName = (id: LibrarySectionId): string => LIBRARY_SECTIONS.find((section) => section.id === id)!.name;
/** The heading, the search and this section are always on the page. */
export const isAlwaysShown = (id: LibrarySectionId): boolean => id === 'all';

export const COVER_SIZES = ['small', 'medium', 'large'] as const;
export type CoverSize = (typeof COVER_SIZES)[number];
/** The featured comic: the day's, one the person chose, or none. */
export const FEATURED_MODES = ['today', 'mine', 'off'] as const;
export type FeaturedMode = (typeof FEATURED_MODES)[number];

export interface LibraryLayout {
  order: readonly LibrarySectionId[];
  /** Sections switched off. The featured comic's switch is its mode, so 'featured' is never in here. */
  hidden: readonly LibrarySectionId[];
  covers: CoverSize;
  featured: { mode: FeaturedMode; slug: string | null };
  /** Art styles that come first, in the order they were chosen. */
  styles: readonly string[];
  hideFinished: boolean;
  /** Start with the Kids-friendly filter on. */
  kids: boolean;
}

export const DEFAULT_LAYOUT: LibraryLayout = Object.freeze<LibraryLayout>({
  order: LIBRARY_SECTION_IDS,
  hidden: [],
  covers: 'medium',
  featured: { mode: 'today', slug: null },
  styles: [],
  hideFinished: false,
  kids: false
});

const isSection = (id: unknown): id is LibrarySectionId => typeof id === 'string' && (LIBRARY_SECTION_IDS as readonly string[]).includes(id);
const unique = <T>(values: readonly T[]): T[] => [...new Set(values)];
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value.slice(0, 200) : []);

/** A stored order with this build's sections: unknown ones out, missing ones after the section they follow by default. */
export function normaliseOrder(stored: unknown): LibrarySectionId[] {
  const order = unique(listOf(stored).filter(isSection));
  if (!order.length) return [...LIBRARY_SECTION_IDS];
  LIBRARY_SECTION_IDS.forEach((id, at) => {
    if (order.includes(id)) return;
    // The nearest section above it that the order has; the first section of all goes to the top.
    const before = LIBRARY_SECTION_IDS.slice(0, at).reverse().find((other) => order.includes(other));
    order.splice(before ? order.indexOf(before) + 1 : 0, 0, id);
  });
  return order;
}

/** A layout from anything at all (a stored copy, an older build's, somebody's edit). */
export function normaliseLayout(raw: unknown): LibraryLayout {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return DEFAULT_LAYOUT;
  const value = raw as Record<string, unknown>;
  const featured = (value.featured && typeof value.featured === 'object' ? value.featured : {}) as Record<string, unknown>;
  const slug = typeof featured.slug === 'string' && SLUG_RE.test(featured.slug) ? featured.slug : null;
  const mode = (FEATURED_MODES as readonly unknown[]).includes(featured.mode) ? (featured.mode as FeaturedMode) : 'today';
  return {
    order: normaliseOrder(value.order),
    hidden: unique(listOf(value.hidden).filter(isSection)).filter((id) => id !== 'featured' && !isAlwaysShown(id)),
    covers: (COVER_SIZES as readonly unknown[]).includes(value.covers) ? (value.covers as CoverSize) : 'medium',
    // "My choice" without a comic is the day's.
    featured: { mode: mode === 'mine' && !slug ? 'today' : mode, slug },
    styles: unique(listOf(value.styles).map(knownStyle).filter((name): name is string => !!name)),
    hideFinished: value.hideFinished === true,
    kids: value.kids === true
  };
}

const same = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && a.every((item, i) => item === b[i]);
/** Whether two layouts show the same page. */
export const sameLayout = (a: LibraryLayout, b: LibraryLayout): boolean =>
  same(a.order, b.order) && same([...a.hidden].sort(), [...b.hidden].sort()) && a.covers === b.covers && a.featured.mode === b.featured.mode &&
  (a.featured.mode !== 'mine' || a.featured.slug === b.featured.slug) && same(a.styles, b.styles) && a.hideFinished === b.hideFinished && a.kids === b.kids;
export const isDefaultLayout = (layout: LibraryLayout): boolean => sameLayout(layout, DEFAULT_LAYOUT);

// ── The steps Arrange takes ─────────────────────────────────────────────────────────────────────────────────────────

/** The section at `to` (0 is the top), the others closing up around it. */
export function moveSectionTo(layout: LibraryLayout, id: LibrarySectionId, to: number): LibraryLayout {
  const from = layout.order.indexOf(id);
  const at = Math.max(0, Math.min(layout.order.length - 1, Math.round(to)));
  if (from < 0 || from === at || !Number.isFinite(to)) return layout;
  const order = layout.order.filter((other) => other !== id);
  order.splice(at, 0, id);
  return { ...layout, order };
}
export const moveSection = (layout: LibraryLayout, id: LibrarySectionId, by: -1 | 1): LibraryLayout => moveSectionTo(layout, id, layout.order.indexOf(id) + by);

export const isShown = (layout: LibraryLayout, id: LibrarySectionId): boolean =>
  isAlwaysShown(id) || (id === 'featured' ? layout.featured.mode !== 'off' : !layout.hidden.includes(id));

export function setShown(layout: LibraryLayout, id: LibrarySectionId, on: boolean): LibraryLayout {
  if (isAlwaysShown(id) || isShown(layout, id) === on) return layout;
  // Switched back on, the featured comic is the person's own choice again when they had made one.
  if (id === 'featured') return { ...layout, featured: { ...layout.featured, mode: !on ? 'off' : layout.featured.slug ? 'mine' : 'today' } };
  return { ...layout, hidden: on ? layout.hidden.filter((other) => other !== id) : [...layout.hidden, id] };
}

export const toggleStyle = (layout: LibraryLayout, style: string): LibraryLayout =>
  ({ ...layout, styles: layout.styles.includes(style) ? layout.styles.filter((name) => name !== style) : [...layout.styles, style] });

// ── On this device ──────────────────────────────────────────────────────────────────────────────────────────────────

export const LAYOUT_KEY_PREFIX = 'ds.library.layout.v1.';
/** One key per account; a guest's own. */
export const layoutKey = (owner: string | null): string => LAYOUT_KEY_PREFIX + (owner ? `u.${owner}` : 'guest');

export const readLayout = (owner: string | null, storage?: Storage | null): LibraryLayout =>
  readStored<LibraryLayout>(layoutKey(owner), DEFAULT_LAYOUT, { parse: normaliseLayout, ...(storage !== undefined ? { storage } : {}) });

/** Keeps the layout (the page as it ships leaves nothing behind). False when the device would not keep it. */
export function keepLayout(owner: string | null, layout: LibraryLayout, storage?: Storage | null): boolean {
  const options = storage !== undefined ? { storage } : {};
  if (isDefaultLayout(layout)) {
    removeStored(layoutKey(owner), options);
    return isDefaultLayout(readLayout(owner, storage));
  }
  return writeStored(layoutKey(owner), layout, options);
}
