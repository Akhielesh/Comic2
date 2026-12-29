// The book's pages in a row (RhythmStrip.tsx; docs/features/page-compositions.md § The book strip): each page as a
// small true picture of its layout with the moment it serves, what keeps a page as it is, and "Re-pace the book" with
// what it would change. Pure: every choice comes from the one chooser (shared/comic/composition).

import type { ComicDoc, Page } from '../../../shared/comic/doc';
import { layoutLockOf, repaceOps, type LayoutLock } from '../../../shared/comic/composition/change';
import { compositionById } from '../../../shared/comic/composition/catalog';
import { composedLayoutsOn, isComposed } from '../../../shared/comic/composition/family';
import { isHandLaidOut } from '../../../shared/comic/composition/choose';
import { rhythmIssues } from '../../../shared/comic/pagePlanCheck';
import { BEAT_LABELS, compositionName } from '../../../shared/comic/composition/why';
import type { DocOp } from '../../../shared/comic/ops';
import { applyOps } from '../../../shared/comic/ops';
import { keptWords, thumbOfPage, type ThumbView } from './layoutModel';

export interface RhythmTile {
  pageId: string;
  n: number;
  thumb: ThumbView;
  /** The word under the page: what keeps it as it is ("Drawn"), else its moment ("Reveal"). Kids: only what keeps it. */
  word: string;
  /** Why its layout can't change here; null for an open page. */
  lock: LayoutLock | 'waiting';
  /** The page before it has the same layout. */
  repeats: boolean;
  /** What a screen reader hears. */
  spoken: string;
}

export interface RhythmView {
  tiles: RhythmTile[];
  /** Pages the plan still owes (shown as empty pages while the Director writes). */
  coming: number;
  /** Every page is planned and some page is open to the Director, so the book can be paced again. */
  canRepace: boolean;
}

const inOrder = (doc: ComicDoc): Page[] => [...doc.pages].sort((a, b) => a.n - b.n);

/** Pages still to arrive while the Director drafts the book. */
const comingPages = (doc: ComicDoc): number =>
  doc.directorDraft?.status === 'planning' ? Math.max(0, Math.min(200, doc.format.pageCount || 0) - doc.pages.length) : 0;

/** The strip shows on a book the Director lays out, once there is more than one page to compare. */
export const rhythmShown = (doc: ComicDoc, caps: Parameters<typeof composedLayoutsOn>[0]): boolean =>
  composedLayoutsOn(caps) && isComposed(doc) && doc.pages.length > 0 && doc.pages.length + comingPages(doc) > 1;

const YOURS = 'Yours';
const LOCK_WORDS: Readonly<Record<NonNullable<RhythmTile['lock']>, string>> = { drawn: 'Drawn', drawing: 'Drawing', frames: 'By hand', empty: 'Empty', waiting: 'Waiting' };
/** Each starts with the word on the tile, so what is seen and what is said match. */
const LOCK_SPOKEN: Readonly<Record<NonNullable<RhythmTile['lock']>, string>> = {
  drawn: 'Drawn, so its layout stays',
  drawing: 'Drawing now',
  frames: 'By hand, as you laid it out',
  empty: 'Empty, no panels yet',
  waiting: 'Waiting for your Approve'
};

export function rhythmView(doc: ComicDoc, opts: { kids?: boolean; waiting?: ReadonlySet<string> } = {}): RhythmView {
  const kids = !!opts.kids;
  const pages = inOrder(doc);
  const repeats = new Set(rhythmIssues(doc, pages).map((i) => i.pageId));
  const tiles = pages.map((page): RhythmTile => {
    const lock = opts.waiting?.has(page.id) ? 'waiting' : layoutLockOf(page);
    const entry = compositionById(page.composition?.id);
    const beat = page.composition?.beat;
    const mine = !lock && (page.composition?.by === 'person' || isHandLaidOut(page));
    const moment = beat && !kids ? BEAT_LABELS[beat] : '';
    const name = entry ? compositionName(entry, kids) : isHandLaidOut(page) ? 'your own layout' : '';
    return {
      pageId: page.id,
      n: page.n,
      thumb: page.panels.length ? thumbOfPage(doc, page) : { cells: [] },
      word: lock ? LOCK_WORDS[lock] : moment || (mine ? YOURS : ''),
      lock,
      repeats: repeats.has(page.id),
      spoken: [`Page ${page.n}`, lock ? LOCK_SPOKEN[lock] : mine && !moment ? YOURS : '', moment, name && `Layout: ${name}`, mine && moment ? 'Your pick' : '', repeats.has(page.id) ? 'Same layout as the page before' : ''].filter(Boolean).join('. ')
    };
  });
  const open = pages.some((p) => !opts.waiting?.has(p.id) && layoutLockOf(p) === null && p.composition?.by !== 'person' && !isHandLaidOut(p));
  const coming = comingPages(doc);
  // Half a book cannot be paced: the button comes once every page is planned.
  return { tiles, coming, canRepace: open && coming === 0 };
}

export interface RepacePreview {
  ops: DocOp[];
  /** The book as it would be (the strip shows it before anything changes). */
  after: ComicDoc;
  /** The pages that change. */
  changed: ReadonlySet<string>;
  /** "Changes 5 pages. 2 drawn pages stay as they are." */
  words: string;
}

export function repacePreview(doc: ComicDoc, opts: { kids?: boolean; cells?: boolean; waiting?: ReadonlySet<string> } = {}): RepacePreview {
  const { ops, choices } = repaceOps(doc, { kids: opts.kids, cells: !!opts.cells, skip: opts.waiting });
  const n = choices.length;
  const waits = opts.waiting?.size ?? 0;
  const words = n ? `Changes ${n} page${n === 1 ? '' : 's'}.${keptWords(doc)}` : 'Nothing to change: the Director would lay these pages out the same way.';
  return {
    ops,
    after: ops.length ? applyOps(doc, ops) : doc,
    changed: new Set(choices.map((c) => c.pageId)),
    words: waits ? `${words} Pages waiting for your Approve keep their layouts.` : words
  };
}
