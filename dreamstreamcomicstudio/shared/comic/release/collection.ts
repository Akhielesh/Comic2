// Collections (PUB-3; docs/features/series-and-collections.md): a magazine, an anthology, a treasury, a zine or a family
// shelf of the person's own comics. This module holds what the studio, the server and the reader share about how a
// collection is dressed: the four wrappers (their masthead look, paper and ink), the mosaic cover's geometry (one layout
// for the studio's live preview and the server's software cover), the cover lines and contents, the free masthead ideas
// (each names a story, through copyCheck), the rating's own explanation, and the person's one edit op (`collection`).
//
// Pure and deterministic, no network. The paper and ink colours are CONTENT colours (a printed cover), the same in the
// light and dark themes, like the plates' own palette (release/plateTheme.ts).

import type { MastheadPresetId } from '../lettering/masthead.js';
import { passingCopy, type CopyFacts } from './copyCheck.js';
import type { SetRhythm } from './schedule.js';
import {
  normalizeSet,
  SET_LIMITS,
  SET_WRAPPERS,
  setWords,
  visibilityAtLeast,
  type ComicSet,
  type MosaicLayout,
  type PublicSetMember,
  type SetCoverFrom,
  type SetWrapper
} from './set.js';

// ── Wrappers ─────────────────────────────────────────────────────────────────

export interface WrapperTheme {
  id: SetWrapper;
  label: string;
  /** One plain line for the picker. */
  line: string;
  /** The masthead look (lettering/masthead.ts) the cover's title is set in. */
  preset: MastheadPresetId;
  /** The cover's and the contents page's paper, ink and quiet ink (content colours). */
  paper: string;
  ink: string;
  muted: string;
  /** Treasury: a "This book belongs to" line on the contents page. */
  belongsTo?: true;
}

export const WRAPPERS: Readonly<Record<SetWrapper, WrapperTheme>> = Object.freeze({
  magazine: {
    id: 'magazine',
    label: 'Magazine',
    line: 'A masthead, cover lines, contents with page numbers and an editor’s letter.',
    preset: 'magazine',
    paper: '#f3efe6',
    ink: '#151412',
    muted: '#5f5951'
  },
  anthology: {
    id: 'anthology',
    label: 'Anthology',
    line: 'A book cover, a contents page and a title card before each story.',
    preset: 'minimal',
    paper: '#ece6da',
    ink: '#1d1b18',
    muted: '#615a50'
  },
  treasury: {
    id: 'treasury',
    label: 'Treasury',
    line: 'A storybook, with a “This book belongs to” page.',
    preset: 'storybook',
    paper: '#fbf1d8',
    ink: '#3a2a1a',
    muted: '#76604a',
    belongsTo: true
  },
  zine: {
    id: 'zine',
    label: 'Zine',
    line: 'A handwritten face on photocopy paper.',
    preset: 'handwritten',
    paper: '#e8e7e2',
    ink: '#1b1b1b',
    muted: '#5b5b58'
  }
});

/**
 * The cover's own lettering colours over the stories' art (content colours, both themes): cover lines in white with a
 * dark halo, a soft dark band behind a masthead that asks for one, and the tilted cards' drop shadow.
 */
export const COVER_INKS = Object.freeze({ line: '#ffffff', halo: 'rgb(0 0 0 / 0.85)', band: 'rgb(0 0 0 / 0.55)', cardShadow: 'rgb(0 0 0 / 0.3)' });

/** The wrapper a collection wears: its own, else the treasury for kids and the magazine for everyone else. */
export const wrapperOf = (set: Pick<ComicSet, 'wrapper'> | null | undefined, kids = false): SetWrapper => set?.wrapper ?? (kids ? 'treasury' : 'magazine');

/** "Magazine", "Family shelf": what a collection is called on its card and page. */
export const collectionLabel = (set: Pick<ComicSet, 'wrapper' | 'family'> | null | undefined, kids = false): string =>
  set?.family ? 'Family shelf' : WRAPPERS[wrapperOf(set, kids)].label;

/** "4 stories". */
export const storiesWord = (count: number): string => `${count} ${count === 1 ? 'story' : 'stories'}`;

// ── The mosaic cover ─────────────────────────────────────────────────────────

/** One cover's place on the set cover: a box in 0..1 of the cover (2:3), and a tilt in degrees (the fan only). */
export interface MosaicRect {
  x: number;
  y: number;
  w: number;
  h: number;
  rotate?: number;
}

/** How many stories' covers each layout shows (the rest are in the contents). */
export const MOSAIC_MAX: Readonly<Record<MosaicLayout, number>> = { grid: 9, fan: 5, hero: 4, mosaic: 5 };

export const MOSAIC_LABEL: Readonly<Record<MosaicLayout, string>> = { grid: 'Grid', fan: 'Fan', hero: 'Hero and strip', mosaic: 'Mosaic' };

/** The gap between covers (a fraction of the cover's width), in the wrapper's paper. */
const GAP = 0.012;
/** The band at the top a mosaic leaves for the masthead (fan and hero), as a fraction of the height. */
const TOP = 0.2;

const round = (v: number) => Math.round(v * 10000) / 10000;
const rect = (x: number, y: number, w: number, h: number, rotate?: number): MosaicRect => ({ x: round(x), y: round(y), w: round(w), h: round(h), ...(rotate ? { rotate } : {}) });

/** An even grid of `n` cells inside the box. */
const gridIn = (n: number, box: { x: number; y: number; w: number; h: number }, cols: number): MosaicRect[] => {
  const rows = Math.ceil(n / cols);
  const out: MosaicRect[] = [];
  const cw = (box.w - GAP * (cols - 1)) / cols;
  const ch = (box.h - GAP * (rows - 1)) / rows;
  for (let i = 0; i < n; i += 1) {
    const r = Math.floor(i / cols);
    const inRow = r === rows - 1 ? n - r * cols : cols;
    // A last row with fewer covers spreads them across the whole width.
    const w = inRow === cols ? cw : (box.w - GAP * (inRow - 1)) / inRow;
    const c = i - r * cols;
    out.push(rect(box.x + c * (w + GAP), box.y + r * (ch + GAP), w, ch));
  }
  return out;
};

/**
 * Where each of the first `n` covers goes on the set cover (0..1 of a 2:3 cover). Every cover is cut to fill its box
 * (object-fit: cover). Deterministic: the studio's preview and the server's cover use the same boxes.
 *   grid    an even grid (1, 2×1, 2×2, 3×3…), the masthead over the art;
 *   fan     up to 5 covers fanned across the paper below the masthead;
 *   hero    the first story large under the masthead, up to 3 more in a strip;
 *   mosaic  the first story tall on the left, the others stacked beside it.
 */
export function mosaicRects(layout: MosaicLayout, count: number): MosaicRect[] {
  const n = Math.max(0, Math.min(Math.floor(count) || 0, MOSAIC_MAX[layout]));
  if (!n) return [];
  if (layout === 'grid') {
    if (n === 1) return [rect(0, 0, 1, 1)];
    return gridIn(n, { x: 0, y: 0, w: 1, h: 1 }, n <= 4 ? 2 : 3);
  }
  if (layout === 'hero') {
    if (n === 1) return [rect(0, TOP, 1, 1 - TOP)];
    const heroH = 0.56;
    const strip = gridIn(n - 1, { x: 0, y: TOP + heroH + GAP, w: 1, h: 1 - TOP - heroH - GAP }, n - 1);
    return [rect(0, TOP, 1, heroH), ...strip];
  }
  if (layout === 'mosaic') {
    if (n === 1) return [rect(0, 0, 1, 1)];
    const left = n === 2 ? 0.6 : 0.62;
    const right = gridIn(n - 1, { x: left + GAP, y: 0, w: 1 - left - GAP, h: 1 }, 1);
    return [rect(0, 0, left, 1), ...right];
  }
  // fan: each cover a 2:3 card, 46% of the width, tilted from the middle outwards, lower ones in front.
  const w = 0.46;
  const h = (w * 1.5 * 2) / 3; // a 2:3 card on a 2:3 cover: the same share of the height as of the width
  const spread = n === 1 ? 0 : 0.5 / (n - 1);
  const tilt = n === 1 ? 0 : 24 / (n - 1);
  return Array.from({ length: n }, (_, i) => {
    const t = i - (n - 1) / 2;
    const cx = 0.5 + t * spread;
    const cy = TOP + 0.38 + Math.abs(t) * 0.025;
    return rect(cx - w / 2, cy - h / 2, w, h, Math.round(t * tilt));
  });
}

/** The cover a collection asks for (a grid mosaic when it says nothing). */
export const coverFromOf = (set: Pick<ComicSet, 'cover'> | null | undefined): SetCoverFrom => set?.cover ?? { kind: 'mosaic', layout: 'grid' };

// ── Cover lines and contents ─────────────────────────────────────────────────

/** The cover lines: the stories' titles in order, minus the hidden ones, at most SET_LIMITS.coverLines. */
export function coverLinesOf(stories: readonly { projectId?: string; title: string }[], hidden: readonly string[] = []): string[] {
  const off = new Set(hidden);
  return stories
    .filter((s) => !s.projectId || !off.has(s.projectId))
    .map((s) => setWords(s.title, SET_LIMITS.coverLineChars))
    .filter(Boolean)
    .slice(0, SET_LIMITS.coverLines);
}

/** The contents: each story's number, title and the page it starts on (the stories' pages counted one after another). */
export function contentsOf(members: readonly Pick<PublicSetMember, 'n' | 'title' | 'pageCount' | 'slug'>[]): { n: number; slug: string; title: string; page: number }[] {
  let page = 1;
  return [...members]
    .sort((a, b) => a.n - b.n)
    .map((m, i) => {
      const row = { n: i + 1, slug: m.slug, title: m.title, page };
      page += Math.max(1, m.pageCount || 1);
      return row;
    });
}

// ── Ratings ──────────────────────────────────────────────────────────────────

const ORDER = ['G', 'PG', 'PG-13'] as const;

/**
 * The rating line, explaining itself: "Rated PG because of “Night Bus”" when some stories are gentler than the set's
 * rating (the stories that set it are named, two at most), else "Rated PG". '' without a rating.
 */
export function ratingWhy(stories: readonly { title: string; rating?: string }[]): string {
  let top = -1;
  for (const s of stories) top = Math.max(top, ORDER.indexOf(s.rating as (typeof ORDER)[number]));
  if (top < 0) return '';
  const rating = ORDER[top];
  const setters = stories.filter((s) => s.rating === rating);
  if (setters.length === stories.length || top === 0) return `Rated ${rating}`;
  const names = setters.slice(0, 2).map((s) => `“${setWords(s.title, 60) || 'Untitled'}”`);
  const more = setters.length > 2 ? ` and ${setters.length - 2} more` : '';
  return `Rated ${rating} because of ${names.join(setters.length === 2 ? ' and ' : ', ')}${more}`;
}

// ── Masthead ideas (free; each names a story) ────────────────────────────────

/** What the ideas are built from: each story's own title, its leads and its places (the person's own words). */
export interface StoryFacts {
  title: string;
  leads?: string[];
  places?: string[];
}

const firstName = (name: string | undefined): string => setWords(name, 40).split(' ')[0] ?? '';

/**
 * Three free masthead ideas for a collection, each naming one of its stories (a title, a lead or a place), passed
 * through copyCheck (no sales words, names from these books, kids get short plain words). Deterministic: the same
 * stories always offer the same ideas. Fewer than three when the stories give fewer.
 */
export function mastheadIdeas(stories: readonly StoryFacts[], opts: { kids?: boolean; wrapper?: SetWrapper } = {}): string[] {
  const kids = !!opts.kids;
  const titles = stories.map((s) => setWords(s.title, 60)).filter(Boolean);
  const leads = stories.flatMap((s) => (s.leads ?? []).map(firstName)).filter((n) => n.length >= 2);
  const places = stories.flatMap((s) => (s.places ?? []).map((p) => setWords(p, 30))).filter((p) => p.length >= 3);
  const facts: CopyFacts = { title: titles.join(' '), names: [...titles, ...leads, ...places], kids, lateLines: [] };
  const word = opts.wrapper === 'zine' ? 'Zine' : opts.wrapper === 'anthology' ? 'Stories' : opts.wrapper === 'treasury' || kids ? 'Treasury' : 'Monthly';
  const candidates: string[] = [];
  const lead = leads[0];
  const lead2 = leads.find((n) => n !== lead);
  const place = places[0];
  if (lead) candidates.push(kids ? `${lead}’s Big Book` : `The ${lead} ${word}`);
  if (titles[0]) candidates.push(`${titles[0]} & More`);
  if (place) candidates.push(kids ? `Tales from ${place}` : `${place} ${word}`);
  if (lead && lead2) candidates.push(`${lead} & ${lead2}`);
  if (titles[1]) candidates.push(`${titles[1]} and Friends`);
  if (lead) candidates.push(`Tales of ${lead}`);
  for (const t of titles) candidates.push(t);
  return passingCopy(candidates, facts, { max: SET_LIMITS.mastheadChars, needName: true, limit: 3 });
}

// ── The person's edit (`collection` op) ──────────────────────────────────────

/**
 * What the person may change about a set (null clears a field): a collection's dress, or (PUB-5) a series' rhythm and
 * whether its page shows issues still to come. Never the members: those are server actions.
 */
export interface CollectionPatch {
  wrapper?: SetWrapper | null;
  family?: boolean;
  masthead?: string | null;
  issueLine?: string | null;
  note?: string | null;
  cover?: SetCoverFrom | null;
  hiddenLines?: string[] | null;
  /** PUB-5, a series: how often it comes out (null: no rhythm). */
  rhythm?: SetRhythm | null;
  /** PUB-5, a series: false hides issues not out yet from its page; true (or null) shows them again. */
  showUpcoming?: boolean | null;
}
export const COLLECTION_PATCH_KEYS = ['wrapper', 'family', 'masthead', 'issueLine', 'note', 'cover', 'hiddenLines'] as const;
/** PUB-5: the keys a series' own settings take through the same op. */
export const SERIES_PATCH_KEYS = ['rhythm', 'showUpcoming'] as const;
/** The keys this set kind takes (a collection its dress, a series its rhythm). */
export const setPatchKeys = (kind: ComicSet['kind'] | undefined): readonly string[] => (kind === 'series' ? SERIES_PATCH_KEYS : kind === 'collection' ? COLLECTION_PATCH_KEYS : []);

/** A set with `patch` applied (members and kind kept), cleaned. Keys another kind takes are ignored; no set: unchanged. */
export function applyCollectionPatch(set: ComicSet | undefined, patch: CollectionPatch): ComicSet | undefined {
  if (!set || !patch || typeof patch !== 'object') return set;
  const keys = setPatchKeys(set.kind);
  if (!keys.length) return set;
  const next: Record<string, unknown> = { ...set };
  for (const key of keys) {
    if (!(key in patch)) continue;
    const value = (patch as Record<string, unknown>)[key];
    if (value === null || value === undefined || (key === 'family' && value !== true) || (key === 'showUpcoming' && value !== false)) delete next[key];
    else next[key] = value;
  }
  return normalizeSet(next) ?? set;
}

/** The patch that puts a set's own settings back as they were before `patch` (the Undo of a `collection` op). */
export function invertCollectionPatch(set: ComicSet | undefined, patch: CollectionPatch): CollectionPatch {
  const out: Record<string, unknown> = {};
  for (const key of setPatchKeys(set?.kind)) {
    if (!(key in (patch ?? {}))) continue;
    const was = (set as unknown as Record<string, unknown> | undefined)?.[key];
    out[key] = key === 'family' ? was === true : key === 'showUpcoming' ? was !== false : was === undefined ? null : was;
  }
  return out as CollectionPatch;
}

// ── The Director's card (make_collection) ────────────────────────────────────

/**
 * The Director's collection card (`make_collection`; free): the stories in reading order, the wrapper, and up to three
 * masthead ideas, each naming a story. One tap makes the collection (POST /api/comic/sets) and opens its studio; the
 * Director never makes it itself.
 */
export interface CollectionCard {
  type: 'collection';
  id: string;
  stories: { projectId: string; title: string }[];
  wrapper: SetWrapper;
  mastheads: string[];
  family?: true;
  kids?: true;
  /** The collection the card's tap made (server-stamped with message_patch), so a reload shows "Open it", never Make again. */
  made?: string;
}

/** A stored collection card, cleaned (bad stories dropped; null when no story is left). */
export function normalizeCollectionCard(raw: unknown): CollectionCard | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.type !== 'collection' || typeof r.id !== 'string' || !Array.isArray(r.stories)) return null;
  const seen = new Set<string>();
  const stories = r.stories
    .filter((s): s is { projectId: string; title?: unknown } => !!s && typeof s === 'object' && typeof (s as { projectId?: unknown }).projectId === 'string')
    .filter((s) => /^[A-Za-z0-9_-]{1,64}$/.test(s.projectId) && !seen.has(s.projectId) && !!seen.add(s.projectId))
    .slice(0, SET_LIMITS.stories)
    .map((s) => ({ projectId: s.projectId, title: setWords(s.title, 120) || 'Untitled comic' }));
  if (!stories.length) return null;
  const wrapper = (['magazine', 'anthology', 'treasury', 'zine'] as const).find((w) => w === r.wrapper) ?? 'magazine';
  const mastheads = Array.isArray(r.mastheads) ? r.mastheads.map((m) => setWords(m, SET_LIMITS.mastheadChars)).filter(Boolean).slice(0, 3) : [];
  const made = typeof r.made === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(r.made) ? r.made : undefined;
  return {
    type: 'collection',
    id: r.id,
    stories,
    wrapper,
    mastheads,
    ...(r.family === true ? { family: true as const } : {}),
    ...(r.kids === true ? { kids: true as const } : {}),
    ...(made ? { made } : {})
  };
}

/** A story's state in the owner's readiness view (PublishReadiness.series.stories). */
export type CollectionStoryState = 'listed' | 'unpublished' | 'less_public' | 'held' | 'unrated';

/**
 * A story's state for a collection published at `target` (the visibility the person picked in the studio, not the one
 * the view was read at): a live, rated story is listed when it is at least as public as the collection. A view without
 * the story's own visibility (older servers) keeps the state it was read with.
 */
export function storyStateAt(story: { state: CollectionStoryState; visibility?: 'unlisted' | 'public' }, target: 'unlisted' | 'public'): CollectionStoryState {
  if ((story.state !== 'listed' && story.state !== 'less_public') || (story.visibility !== 'unlisted' && story.visibility !== 'public')) return story.state;
  return visibilityAtLeast(story.visibility, target) ? 'listed' : 'less_public';
}

/** A stored wrapper word, or undefined (the work summary's `set.wrapper`; anything else is dropped). */
export const readWrapper = (v: unknown): SetWrapper | undefined => ((SET_WRAPPERS as readonly unknown[]).includes(v) ? (v as SetWrapper) : undefined);
