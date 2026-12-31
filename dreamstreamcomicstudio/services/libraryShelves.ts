// What the public Library shows on its shelves (components/PublicGallery.tsx; docs/features/public-library.md § The
// shelves). Pure: comics in, rows out, decided from what the page has already loaded.
//
// The one idea: a row earns its place by showing something. Every comic is in All comics, so each cover is on the page
// at least once more than its shelf; a shelf that would only repeat the rows above it is left out, one that partly
// repeats them starts with what they have not shown (All comics too), a topic that is most of the Library is no topic,
// and a small Library has no topic shelves at all. The numbers are the constants below.
import type { LibraryRead } from './libraryDiscovery';
import { isShown, type LibraryLayout, type LibrarySectionId } from './libraryLayout';

/** Fewer comics than this and All comics is one short row that already shows each of them large: none is featured. */
export const FEATURED_MIN = 5;
/** Fewer comics than this (two rows of covers on a desktop) and All comics alone shows the Library best. */
export const SHELVES_MIN = 8;
/** With this many comics or fewer each one is a wide card that says where the reader is, so no Continue reading row. */
export const READING_MIN = 3;
/** The fewest covers that look like a shelf. */
export const SHELF_MIN = 3;
/** A topic shelf brings at least this many comics that no row above it shows. */
export const SHELF_NEW_MIN = 2;
/** A comic already in this many rows above is left off the next one. */
export const SHOWN_MAX = 2;
/** The most covers in one shelf; See all has the rest. */
export const SHELF_MAX = 12;
/** New comics: the ones that came out last (as in the iPhone app). Two or three are at the head of All comics instead. */
export const NEW_MIN = 4;
export const NEW_MAX = 10;
export const KIDS_MIN = 4;
/** An art style with this many comics gets a shelf, for at most this many styles (liked ones first). */
export const STYLE_MIN = 3;
export const STYLE_SHELVES_MAX = 4;
/** Browse by style: this many styles with something to browse, which is this many comics in one of them. */
export const BROWSE_MIN = 3;
export const BROWSE_STYLE_MIN = 2;
/**
 * In a Library with fewer comics than this (two full shelves), a Kids-friendly shelf that would hold more than half of
 * them is All comics again. A larger one has enough of them for a row to be a choice.
 */
export const TOPIC_MOST_BELOW = 2 * SHELF_MAX;
/** The comics "My choice" offers. */
export const FEATURED_CHOICES_MAX = 12;

/** One comic as the shelves see it; `card` is whatever the page draws it from. */
export interface ShelfComic<C = unknown> {
  key: string;
  slug?: string;
  original: boolean;
  kids: boolean;
  /** A style the app knows (libraryStyles.ts knownStyle): the only kind that can be a heading. */
  style?: string;
  hasCover: boolean;
  publishedAt: number;
  card: C;
}

// ── The featured comic ──────────────────────────────────────────────────────────────────────────────────────────────

const DAY = 86_400_000;
/** The day's number, the same everywhere in the world. */
export const dayNumber = (now: number): number => Math.floor(now / DAY);

/** New comics' order, on the shelf and wherever else the newest come first: the day a comic came out. */
export const newestFirst = (a: ShelfComic, b: ShelfComic): number => b.publishedAt - a.publishedAt || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

/** The comics the day's pick goes round: the Studio Originals, or without them every comic with a cover, newest first. */
function rotations<C>(comics: readonly ShelfComic<C>[]): ShelfComic<C>[][] {
  const covered = comics.filter((comic) => comic.hasCover);
  return [covered.filter((comic) => comic.original), covered.filter((comic) => !comic.original).sort(newestFirst)];
}

/**
 * The featured comic: the person's own choice while it is on the page, else the day's. The day's is the same for
 * everybody (the day number round the whole list, never at random), and a comic somebody is reading does not take its
 * place; when it happens to be one, its button continues it. `shows` says what this reader's page leaves out (finished
 * comics, the Kids-friendly filter): a day whose comic is left out goes on to the next one that is not, so hiding any
 * other comic changes nothing.
 */
export function featuredComic<C>(comics: readonly ShelfComic<C>[], layout: LibraryLayout, day: number, shows: (comic: ShelfComic<C>) => boolean = () => true): ShelfComic<C> | undefined {
  if (layout.featured.mode === 'off' || comics.filter(shows).length < FEATURED_MIN) return undefined;
  const mine = layout.featured.mode === 'mine' ? comics.find((comic) => comic.slug === layout.featured.slug && comic.hasCover && shows(comic)) : undefined;
  if (mine) return mine;
  for (const list of rotations(comics)) {
    const start = ((day % list.length) + list.length) % list.length;
    const found = [...list.slice(start), ...list.slice(0, start)].find(shows);
    if (found) return found;
  }
  return undefined;
}

/** The short list "My choice" offers: the Originals, then the newest comics; the one chosen is always on it. */
export function featuredChoices<C>(comics: readonly ShelfComic<C>[], chosen: string | null): ShelfComic<C>[] {
  const able = comics.filter((comic) => comic.slug && comic.hasCover);
  const list = [...able.filter((comic) => comic.original), ...able.filter((comic) => !comic.original).sort(newestFirst)];
  const short = list.slice(0, FEATURED_CHOICES_MAX);
  const missing = chosen ? list.slice(FEATURED_CHOICES_MAX).find((comic) => comic.slug === chosen) : undefined;
  return missing ? [...short.slice(0, -1), missing] : short;
}

// ── Continue reading ────────────────────────────────────────────────────────────────────────────────────────────────

export interface ReadingItem<C = unknown> {
  comic: ShelfComic<C>;
  page: number;
  pages: number;
}
export const isFinished = (read: Pick<LibraryRead, 'page' | 'lastPage'>): boolean => read.page >= read.lastPage;

/** The comics with a saved place, the one read last first. Places in comics the page does not list are left out. */
export function readingRow<C>(comics: readonly ShelfComic<C>[], reads: readonly LibraryRead[]): ReadingItem<C>[] {
  const bySlug = new Map(comics.filter((comic) => comic.slug).map((comic) => [comic.slug!, comic]));
  return [...reads]
    .sort((a, b) => b.at - a.at)
    .flatMap((read) => {
      const comic = bySlug.get(read.slug);
      return comic && !isFinished(read) ? [{ comic, page: read.page, pages: read.lastPage }] : [];
    });
}

// ── The topic shelves ───────────────────────────────────────────────────────────────────────────────────────────────

/** One style and how many comics it has. `cover` is the one its tile shows. */
export interface StyleTile<C = unknown> {
  name: string;
  count: number;
  cover: ShelfComic<C>;
}
export interface TopicShelf<C = unknown> {
  comics: ShelfComic<C>[];
  /** How many the topic has in all; more than the shelf shows gives it a See all. */
  total: number;
}
export interface ShelfPlan<C = unknown> {
  picks: ShelfComic<C>[];
  new?: TopicShelf<C>;
  originals?: TopicShelf<C>;
  kids?: TopicShelf<C>;
  browse: StyleTile<C>[];
  styles: (TopicShelf<C> & { name: string })[];
  /** Every comic one of the rows shows (the featured one and Continue reading too), by key: All comics starts with the others. */
  shown: ReadonlySet<string>;
}

/** Where a style stands among the liked ones, which come first; every other style, and no style, stands after them. */
export const likedRank = (liked: readonly string[], style: string | undefined): number => {
  const at = style ? liked.indexOf(style) : -1;
  return at < 0 ? liked.length : at;
};

/** The styles on the page: the liked ones first in their own order, then the ones with the most comics. */
export function stylesOf<C>(comics: readonly ShelfComic<C>[], liked: readonly string[] = []): StyleTile<C>[] {
  const styles = new Map<string, ShelfComic<C>[]>();
  for (const comic of comics) if (comic.style) styles.set(comic.style, [...(styles.get(comic.style) ?? []), comic]);
  return [...styles]
    .map(([name, list]) => ({ name, count: list.length, cover: list.find((comic) => comic.hasCover) ?? list[0] }))
    .sort((a, b) => likedRank(liked, a.name) - likedRank(liked, b.name) || b.count - a.count || (a.name < b.name ? -1 : 1));
}

/**
 * All comics in its Discover order: the liked styles first, then the comics no row above has shown (`shown`), members'
 * comics before the Studio Originals; the order they came in decides the rest.
 */
export const discoverOrder = <C>(comics: readonly ShelfComic<C>[], liked: readonly string[], shown: ReadonlySet<string>): ShelfComic<C>[] =>
  [...comics].sort((a, b) => likedRank(liked, a.style) - likedRank(liked, b.style)
    || Number(shown.has(a.key)) - Number(shown.has(b.key)) || Number(a.original) - Number(b.original));

export interface ShelfInput<C = unknown> {
  /** Every comic the page lists, in its own order (already filtered: Kids-friendly, finished). */
  comics: readonly ShelfComic<C>[];
  /** They are every comic there is. A page that holds only the best liked ones cannot say which are the newest. */
  complete: boolean;
  layout: LibraryLayout;
  featured?: ShelfComic<C>;
  reading: readonly ReadingItem<C>[];
  /** Today's picks (libraryDiscovery.ts libraryPicks). */
  picks: readonly ShelfComic<C>[];
  /** The Kids-friendly filter is on, so every shelf is already that one. */
  kidsOnly: boolean;
}

/**
 * The rows, decided in the page's own order wherever the person has put them: a section that is moved only moves, and no
 * row comes, goes or changes with it. One that is hidden counts for nothing, so the others may have more to show. All
 * comics is not counted: it shows everything, and starts with what the others have not (discoverOrder).
 */
export function planShelves<C>({ comics, complete, layout, featured, reading, picks, kidsOnly }: ShelfInput<C>): ShelfPlan<C> {
  const shown = new Map<string, number>();
  const plan: Omit<ShelfPlan<C>, 'shown'> = { picks: [], browse: [], styles: [] };
  const times = (comic: ShelfComic<C>): number => shown.get(comic.key) ?? 0;
  const show = (list: readonly ShelfComic<C>[]): void => list.forEach((comic) => shown.set(comic.key, times(comic) + 1));
  const topics = comics.length >= SHELVES_MIN;
  const others = comics.filter((comic) => comic.key !== featured?.key);
  const mostOf = (topic: readonly ShelfComic<C>[]): boolean => topic.length * 2 > others.length;

  /**
   * The topic's comics worth showing here. Unless its order means something, liked styles come first, and after them the
   * comics no row has shown yet.
   */
  const shelf = (topic: readonly ShelfComic<C>[], { min = SHELF_MIN, max = SHELF_MAX, inOrder = false } = {}): TopicShelf<C> | undefined => {
    const able = topic.filter((comic) => times(comic) < SHOWN_MAX);
    if (!topics || able.length < min || able.filter((comic) => times(comic) === 0).length < SHELF_NEW_MIN) return undefined;
    const list = (inOrder ? able : [...able].sort((a, b) => likedRank(layout.styles, a.style) - likedRank(layout.styles, b.style) || times(a) - times(b))).slice(0, max);
    show(list);
    return { comics: list, total: topic.length };
  };

  const styles = stylesOf(comics, layout.styles);
  const styleShelves = (names: readonly string[]): void => {
    for (const name of names) {
      if (plan.styles.length === STYLE_SHELVES_MAX) return;
      const topic = others.filter((comic) => comic.style === name);
      const found = topic.length >= STYLE_MIN && topic.length < others.length ? shelf(topic) : undefined;
      if (found) plan.styles.push({ name, ...found });
    }
  };

  const steps: readonly (readonly [LibrarySectionId, () => void])[] = [
    ['featured', () => featured && show([featured])],
    ['reading', () => show(reading.map((item) => item.comic))],
    ['picks', () => {
      if (!topics) return;
      plan.picks = picks.filter((comic) => comic.key !== featured?.key);
      show(plan.picks);
    }],
    ['new', () => {
      // The first page of a larger Library is its best liked comics: the newest may not be on it, and Recent has them.
      if (!complete) return;
      plan.new = shelf(others.filter((comic) => !comic.original).sort(newestFirst), { min: NEW_MIN, max: NEW_MAX, inOrder: true });
    }],
    // A liked style has its shelf before the rows that begin with it have shown all of it.
    ['styles', () => styleShelves(styles.map((style) => style.name).filter((name) => layout.styles.includes(name)))],
    ['originals', () => {
      const topic = others.filter((comic) => comic.original);
      if (!mostOf(topic)) plan.originals = shelf(topic);
    }],
    ['kids', () => {
      const kids = others.filter((comic) => comic.kids);
      if (!kidsOnly && kids.length < others.length && !(comics.length < TOPIC_MOST_BELOW && mostOf(kids))) plan.kids = shelf(kids, { min: KIDS_MIN });
    }],
    ['styles', () => {
      // A tile with one comic behind it is that comic; its style stays a choice in Arrange.
      const browse = styles.filter((style) => style.count >= BROWSE_STYLE_MIN);
      if (topics && browse.length >= BROWSE_MIN) plan.browse = browse;
      styleShelves(styles.map((style) => style.name).filter((name) => !layout.styles.includes(name)));
    }]
  ];
  for (const [id, decide] of steps) if (isShown(layout, id)) decide();
  return { ...plan, shown: new Set(shown.keys()) };
}

// ── Words ───────────────────────────────────────────────────────────────────────────────────────────────────────────

export const OPENING_MIN = 25;
export const OPENING_MAX = 160;
/** "Dr." and its like end no sentence. */
const SHORT_FORM = /(?:^|[\s("“‘'])(?:dr|mr|mrs|ms|mx|prof|st|jr|sr|mt|vs)\.$/i;
/** Where a sentence can end: after its mark and any quotes that close with it, before a space and no small letter. */
const SENTENCE_END = /[.!?…]["'”’»)\]]*(?=\s+[^\p{Ll}\s]|$)|[。！？｡।॥۔؟][”’」』）]*/gu;

/**
 * The opening of a published overview, for the featured comic: its first whole sentence (and the next one while that
 * says too little alone), cut between words when it is long. The same rule as the iPhone app's.
 */
export function openingWords(overview: string): string {
  const text = overview.replace(/\s+/g, ' ').trim();
  let end = text.length;
  for (const match of text.matchAll(SENTENCE_END)) {
    const at = match.index + match[0].length;
    if (match[0].startsWith('.') && SHORT_FORM.test(text.slice(0, match.index + 1))) continue;
    if (at < OPENING_MIN) continue;
    end = at;
    break;
  }
  const sentence = text.slice(0, end).trim();
  if ([...sentence].length <= OPENING_MAX) return sentence;
  const cut = [...sentence].slice(0, OPENING_MAX - 1).join('');
  const space = cut.lastIndexOf(' ');
  return cut.slice(0, space > OPENING_MIN ? space : undefined).replace(/[\s,;:–-]+$/, '') + '…';
}
