// The structure card in the chat (docs/features/comic-studio-v4.md § Change the structure): the pages as they were and as
// they are, as small wireframes that carry each picture's old number, so what moved can be seen. Two states:
//
//   'done'    the change is made (free). Its one Undo is the receipt's "structure" item on the same message.
//   'staged'  a page it touches has a drawing, so nothing changed yet. The card keeps the edits by id and plans them again
//             on the live comic when the person approves; it holds no price (the card reads today's).
//
// Pure. Types only from doc.ts, so doc.ts can normalize the card without an import cycle.

import type { Box, ComicDoc, Page, ShotType } from '../doc.js';
import type { PlacedEdit } from './edit.js';

export type PictureMark = 'moved' | 'new' | 'merged' | 'split' | 'gone';

/** One picture in a page's wireframe. */
export interface PictureView {
  id: string;
  /** Its number before the change ("2", "1+2", "3.1" for panel 1 of page 3), or "+" for a new one. */
  tag: string;
  box: [x: number, y: number, w: number, h: number];
  mark?: PictureMark;
}
export interface PageView {
  id: string;
  n: number;
  pictures: PictureView[];
  /** A page this change makes. */
  fresh?: true;
}

export interface StructureChangeCard {
  type: 'structure_change';
  id: string;
  state: 'done' | 'staged';
  /** "Swapped panels 1 and 2 on page 3." or, staged, "Swap panels 1 and 2 on page 3". */
  words: string;
  notes?: string[];
  before: PageView[];
  after: PageView[];
  /** Page id → what it held: after the change (done) or before it (staged). */
  stamps: Record<string, string>;
  /** Staged: the edits by id. */
  edits?: PlacedEdit[];
}

/** One way a page could be laid out: its catalog layout, how it looks, and the edit a pick makes. */
export interface LayoutTake {
  /** Stable within its card. */
  id: string;
  name: string;
  /** "one big picture, two small reactions" */
  why: string;
  view: PageView;
  edits: PlacedEdit[];
}

/** "Three versions of page 1" (try_variations): free layouts of one page, each a different shape. */
export interface VariationsCard {
  type: 'variations';
  id: string;
  pageId: string;
  n: number;
  /** The page as it was when the versions were made. */
  before: PageView;
  takes: LayoutTake[];
}

/** One thing the page doctor would change (ideas/doctor.ts), with what Apply does. */
export interface IdeaRow {
  /** The check it came from and its page ("same_layout:pg_3"): what Not now remembers. */
  id: string;
  title: string;
  why: string;
  /** What Not now is about: it comes back once these pages change. */
  stamps: Record<string, string>;
  /** What Apply does to the pages (free; a drawn page asks first). */
  edits?: PlacedEdit[];
  /** An idea the writer does: the words Apply sends to the Director. */
  say?: string;
  before?: PageView[];
  after?: PageView[];
}
export interface IdeasCard {
  type: 'ideas';
  id: string;
  ideas: IdeaRow[];
}

// `edits` holds a whole layout ask (up to six drawn pages, each merging panels first); a card with more is dropped, never
// cut, so Approve can't make half of what it showed.
export const STRUCTURE_CARD_LIMITS = { pages: 12, pictures: 9, edits: 40, stamps: 40, words: 400, notes: 4, takes: 4, ideas: 3 } as const;
/** The receipt item that holds a structure change's one Undo (receipt.ts). */
export const STRUCTURE_ITEM = 'structure';

/** Where the answer to a proposal is kept (settings.notes, noteQuiet.ts): 'approved' or 'not_now'. */
export const structureNoteKey = (cardId: string): string => `structure:${cardId}`;

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const id = (v: unknown): string => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,120}$/.test(v) ? v : '');
const MARKS: ReadonlySet<string> = new Set(['moved', 'new', 'merged', 'split', 'gone']);

export const boxOf = (b: Box | undefined): [number, number, number, number] => {
  const r = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 1000) / 1000;
  return b ? [r(b.x), r(b.y), r(b.w), r(b.h)] : [0, 0, 1, 1];
};

const pictureView = (v: unknown): PictureView | null => {
  if (!isRec(v)) return null;
  const pid = id(v.id);
  const box = Array.isArray(v.box) && v.box.length === 4 && v.box.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= -0.01 && n <= 1.01) ? (v.box as [number, number, number, number]) : null;
  if (!pid || !box) return null;
  return { id: pid, tag: text(v.tag, 24), box, ...(typeof v.mark === 'string' && MARKS.has(v.mark) ? { mark: v.mark as PictureMark } : {}) };
};
export const normalizePageViews = (v: unknown): PageView[] =>
  (Array.isArray(v) ? v.slice(0, STRUCTURE_CARD_LIMITS.pages) : []).flatMap((p): PageView[] => {
    if (!isRec(p) || !id(p.id) || typeof p.n !== 'number' || !Number.isInteger(p.n)) return [];
    const pictures = (Array.isArray(p.pictures) ? p.pictures.slice(0, STRUCTURE_CARD_LIMITS.pictures) : []).map(pictureView).filter((x): x is PictureView => !!x);
    return [{ id: id(p.id), n: p.n, pictures, ...(p.fresh === true ? { fresh: true as const } : {}) }];
  });

const EDIT_KEYS: Record<PlacedEdit['do'], { ids: string[]; words?: string[] }> = {
  swap_panels: { ids: ['pageId', 'a', 'b'] },
  move_panel: { ids: ['pageId', 'panelId', 'toPageId'] },
  add_panel: { ids: ['pageId'], words: ['action'] },
  remove_panel: { ids: ['pageId', 'panelId'] },
  merge_panels: { ids: ['pageId'] },
  split_panel: { ids: ['pageId', 'panelId'], words: ['second'] },
  split_page: { ids: ['pageId', 'panelId'] },
  join_pages: { ids: ['pageId', 'withId'] },
  make_splash: { ids: ['pageId', 'panelId'] },
  insert_splash: { ids: [], words: ['action'] },
  set_layout: { ids: ['pageId', 'layout'] }
};
const BEATS: ReadonlySet<string> = new Set(['open', 'establish', 'talk', 'build', 'action', 'reveal', 'quiet', 'montage', 'turn', 'climax', 'close']);
const idList = (v: unknown): string[] => (Array.isArray(v) ? v.map(id).filter(Boolean).slice(0, 12) : []);
/** A stored edit, or null when it is not one this build knows. */
export const normalizePlacedEdit = (v: unknown): PlacedEdit | null => {
  if (!isRec(v) || typeof v.do !== 'string' || !(v.do in EDIT_KEYS)) return null;
  const kind = v.do as PlacedEdit['do'];
  const keys = EDIT_KEYS[kind];
  const out: Rec = { do: kind };
  for (const k of keys.ids) {
    if (!id(v[k])) return null;
    out[k] = id(v[k]);
  }
  for (const k of keys.words ?? []) {
    const t = text(v[k], 2000);
    if (!t) return null;
    out[k] = t;
  }
  if (kind === 'move_panel') out.to = typeof v.to === 'number' && Number.isInteger(v.to) ? Math.min(9, Math.max(1, v.to)) : 1;
  if (kind === 'add_panel' || kind === 'insert_splash') {
    out.afterId = id(v.afterId) || null;
    out.castIds = idList(v.castIds);
  }
  if (kind === 'add_panel' && typeof v.shot === 'string' && /^[a-z_]{1,24}$/.test(v.shot)) out.shot = v.shot as ShotType;
  if (kind === 'remove_panel') out.lines = v.lines === 'delete' ? 'delete' : 'move';
  if (kind === 'merge_panels') {
    out.panelIds = idList(v.panelIds);
    if ((out.panelIds as string[]).length < 2) return null;
  }
  if (kind === 'set_layout') {
    if (typeof v.beat === 'string' && BEATS.has(v.beat)) out.beat = v.beat;
    if (v.by === 'person') out.by = 'person';
    if (isRec(v.params)) {
      const params = { ...(v.params.mirror === true ? { mirror: true } : {}), ...(Number.isInteger(v.params.hero) ? { hero: v.params.hero } : {}), ...(typeof v.params.split === 'number' && Number.isFinite(v.params.split) ? { split: v.params.split } : {}) };
      if (Object.keys(params).length) out.params = params;
    }
  }
  if (kind === 'make_splash') out.rest = v.rest === 'merge' ? 'merge' : 'new_page';
  return out as unknown as PlacedEdit;
};

export const normalizeStamps = (v: unknown): Record<string, string> => {
  const out: Record<string, string> = {};
  if (isRec(v)) for (const [k, s] of Object.entries(v).slice(0, STRUCTURE_CARD_LIMITS.stamps)) if (id(k) && typeof s === 'string' && s.length <= 24) out[k] = s;
  return out;
};

/** A stored structure card, or undefined when malformed (dropped). */
export const normalizeStructureCard = (v: unknown): StructureChangeCard | undefined => {
  if (!isRec(v) || v.type !== 'structure_change' || !id(v.id)) return undefined;
  const words = text(v.words, STRUCTURE_CARD_LIMITS.words);
  const before = normalizePageViews(v.before);
  const after = normalizePageViews(v.after);
  if (!words || !after.length) return undefined;
  const edits = Array.isArray(v.edits) && v.edits.length <= STRUCTURE_CARD_LIMITS.edits ? v.edits.map(normalizePlacedEdit) : [];
  const staged = v.state === 'staged';
  // An edit this build can't read means the proposal can't be made as it was shown.
  if (staged && (!edits.length || edits.some((e) => !e))) return undefined;
  const notes = (Array.isArray(v.notes) ? v.notes : []).map((n) => text(n, 200)).filter(Boolean).slice(0, STRUCTURE_CARD_LIMITS.notes);
  return {
    type: 'structure_change',
    id: id(v.id),
    state: staged ? 'staged' : 'done',
    words,
    ...(notes.length ? { notes } : {}),
    before,
    after,
    stamps: normalizeStamps(v.stamps),
    ...(staged ? { edits: edits as PlacedEdit[] } : {})
  };
};

const editList = (v: unknown): PlacedEdit[] | null => {
  if (!Array.isArray(v) || !v.length || v.length > STRUCTURE_CARD_LIMITS.edits) return null;
  const edits = v.map(normalizePlacedEdit);
  return edits.some((e) => !e) ? null : (edits as PlacedEdit[]);
};
const normalizeTake = (v: unknown): LayoutTake | null => {
  if (!isRec(v)) return null;
  const [view] = normalizePageViews([v.view]);
  const name = text(v.name, 80);
  const edits = editList(v.edits);
  return view && name && edits && id(v.id) ? { id: id(v.id), name, why: text(v.why, 200), view, edits } : null;
};

/** A stored versions card, or undefined when malformed (dropped). */
export const normalizeVariationsCard = (v: unknown): VariationsCard | undefined => {
  if (!isRec(v) || v.type !== 'variations' || !id(v.id) || !id(v.pageId) || typeof v.n !== 'number') return undefined;
  const [before] = normalizePageViews([v.before]);
  const takes = (Array.isArray(v.takes) ? v.takes : []).slice(0, STRUCTURE_CARD_LIMITS.takes).map(normalizeTake).filter((t): t is LayoutTake => !!t);
  if (!before || !takes.length) return undefined;
  return { type: 'variations', id: id(v.id), pageId: id(v.pageId), n: v.n, before, takes };
};

/** A stored ideas card, or undefined when nothing on it is usable (dropped). */
export const normalizeIdeasCard = (v: unknown): IdeasCard | undefined => {
  if (!isRec(v) || v.type !== 'ideas' || !id(v.id)) return undefined;
  const ideas = (Array.isArray(v.ideas) ? v.ideas : []).slice(0, STRUCTURE_CARD_LIMITS.ideas).flatMap((r): IdeaRow[] => {
    if (!isRec(r) || typeof r.id !== 'string' || !/^[A-Za-z0-9:_.-]{1,72}$/.test(r.id)) return [];
    const title = text(r.title, 120);
    const why = text(r.why, 240);
    const edits = editList(r.edits);
    const say = text(r.say, 400);
    if (!title || !why || (!edits && !say)) return [];
    const before = normalizePageViews(r.before);
    const after = normalizePageViews(r.after);
    return [
      {
        id: r.id,
        title,
        why,
        stamps: normalizeStamps(r.stamps),
        ...(edits ? { edits } : {}),
        ...(say ? { say } : {}),
        ...(before.length ? { before } : {}),
        ...(after.length ? { after } : {})
      }
    ];
  });
  return ideas.length ? { type: 'ideas', id: id(v.id), ideas } : undefined;
};

/** The note key Not now writes for an idea (settings.notes, noteQuiet.ts), and the stamp it is about. */
export const ideaNoteKey = (idea: Pick<IdeaRow, 'id'>): string => `idea:${idea.id}`;
export const ideaNoteHash = (idea: Pick<IdeaRow, 'stamps'>): string => Object.values(idea.stamps).join('').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24) || 'book';

/** "1", "1 and 2", "1, 2 and 3". */
export const listWords = (words: readonly (string | number)[]): string => (words.length <= 1 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);
/** "page 2", "pages 2 and 3" of these views. */
export const pagesWords = (views: readonly Pick<PageView, 'n'>[]): string => `${views.length === 1 ? 'page' : 'pages'} ${listWords(views.map((v) => v.n))}`;
/** The live page a view shows, when it is still in the comic. */
export const livePageOf = (doc: Pick<ComicDoc, 'pages'>, view: Pick<PageView, 'id'>): Page | undefined => doc.pages.find((p) => p.id === view.id);
