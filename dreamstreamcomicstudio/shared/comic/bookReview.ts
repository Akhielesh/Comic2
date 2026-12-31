// "What is wrong with my comic?" answered from what the studio already stored (docs/features/comic-studio-v4.md § 6.11 In
// the chat): the Director's notes (directorNotes.ts), the pages that changed since they were drawn, and a cover that is
// out of date. Pure and free: no model call, no picture is looked at. The server's answer and the chat's card read this
// one list, so the number in the words is the number of lines on the card.
//
// A line says where, what in plain words, and has exactly one button: the free fix where there is one, else "Fix panel 2"
// (that panel's own fixes, each with its price), else the place to look at ("Open page 4").

import { staleReasons, type StaleReason } from './anchors.js';
import { directorNotes, type DirectorNote, type DirectorNoteSource, type DirectorNotesOptions } from './directorNotes.js';
import { isPageStale, type ClientAction, type ComicDoc, type Page, type RenderState } from './doc.js';
import { panelEditBounds } from './panelEdit.js';
import { coverOutOfDate } from './pictureFreshness.js';
import { COVER_REF, REVIEW_CARD_LIMITS, type ReviewCard } from './review/card.js';
import { plainSheetWords } from './pageStep.js';
import { checkReadNothing, currentDrawingCheck, isUnreadLine } from './reviewNotes.js';
import { canServeToOwner } from './safety.js';

/** Where a line is. */
export type ReviewPlace =
  | { kind: 'cover' }
  | { kind: 'page'; pageId: string; n: number }
  /** Many pages with one and the same reason ("the look changed"): said once. */
  | { kind: 'pages'; ids: string[]; ns: number[] }
  | { kind: 'cast'; castId: string; name: string }
  | { kind: 'language'; lang: string; name: string };

export type ReviewAct =
  /** The note's own free fix (reviewModel.ts fixRunOf runs it). */
  | { kind: 'free'; label: string }
  /** That panel's fixes, each with its price: opening them spends nothing. */
  | { kind: 'panel'; label: string; pageId: string; panelId: string }
  | { kind: 'open'; label: string; client: ClientAction };

export interface ReviewLine {
  /** A note's own key, "changed:<page id>" or "changed:cover"; one line for many pages ends in ":book" (MANY). */
  key: string;
  source: DirectorNoteSource | 'changed';
  severity: 'major' | 'minor';
  place: ReviewPlace;
  /** The fault in plain words, without the page (the card's heading says it). */
  text: string;
  act: ReviewAct;
  /** Where to go when the free fix did not take the fault away. */
  open?: { label: string; client: ClientAction };
  note?: DirectorNote;
}

export interface BookReview {
  /** Everything still to look at, the most serious first (what was set aside is left out). */
  lines: ReviewLine[];
  /** What the checks noted and the person set aside: "nothing noted" would be false over these. */
  aside: ReviewLine[];
  /** Pages with a drawing the person may see. */
  drawn: number;
  /** Pages in the book. */
  pages: number;
  /** Drawn pages (page.n) whose drawing has no check: "nothing noted" says nothing about these. */
  unchecked: number[];
}

/** More pages than this with one and the same fault are said once ("pages 1 to 24"), never one line each. */
export const SAME_ON_PAGES = 3;
/** The faults that come many pages at a time, by the start of their keys. */
const MANY = { changed: 'changed:', small: 'proof:small_type:' } as const;
const groupKey = (prefix: string): string => `${prefix}book`;

/** Drawn art the owner may be shown (never a held-back or blocked drawing). */
const shows = (render: RenderState | undefined): boolean =>
  !!render?.asset?.path && (render.status === 'ready' || render.status === 'stale') && !render.withheld && canServeToOwner(render.asset);

/** The pages the review can speak about, in order. */
export const reviewablePages = (doc: ComicDoc | null | undefined): Page[] =>
  (Array.isArray(doc?.pages) ? doc!.pages : []).filter((p) => shows(p.render)).sort((a, b) => a.n - b.n);

/** The check ran and could not read the drawing: that is no note about the comic, it is no check. */
const checked = (page: Page): boolean => !!currentDrawingCheck(page) && !checkReadNothing(page.render.qc);

const upperFirst = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s);
const list = (words: readonly string[]): string => (words.length <= 1 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);

/** "Page 2: Panel 3 · the scarf is blue" → "Panel 3: the scarf is blue"; the place is the card's heading. */
const withoutPlace = (text: string, name?: string): string => {
  let t = text.trim().replace(/^(?:Page \d+:|On page \d+)\s+/, '').replace(/^(Panel \d+) · /, '$1: ');
  if (name && t.startsWith(`${name}: `)) t = t.slice(name.length + 2);
  return upperFirst(plainSheetWords(t));
};

/** The phone's small letters without pixel sizes: what a reader would notice. */
const plainWords = (note: DirectorNote): string => {
  if (note.source === 'device' && note.key.startsWith('proof:small_type:')) {
    const n = note.target.lineIds?.length ?? 1;
    return n === 1 ? 'On a phone, the words in 1 balloon are small to read.' : `On a phone, the words in ${n} balloons are small to read.`;
  }
  return withoutPlace(note.text, note.source === 'look' || note.source === 'language' ? note.text.split(': ')[0] : undefined);
};

/** Plan notes that change nothing a reader can see: they stay in the whole review. So does a landscape book's shape. */
const PLAN_ONLY_RE = /^cont:[^:]+:(?:repeats|clears_nothing):/;
const isReviewLine = (note: DirectorNote): boolean => !PLAN_ONLY_RE.test(note.key) && !note.key.startsWith('proof:landscape_book') && !(note.source === 'page_check' && isUnreadLine(note.text.replace(/^Page \d+: /, '')));

const openPage = (page: Pick<Page, 'id' | 'n'>): { label: string; client: ClientAction } => ({ label: `Open page ${page.n}`, client: { type: 'open_page', pageId: page.id } });

/** The panel a page check is about: the check's own, or the one its words open with ("Panel 2: …"). */
const panelOf = (note: DirectorNote, page: Page): { panelId: string; n: number } | null => {
  if (note.panelFix) return { panelId: note.panelFix.panelId, n: note.panelFix.panel };
  if (note.source !== 'page_check' || note.readOnly || !canServeToOwner(page.render.asset)) return null;
  const n = Number(/^Page \d+: Panel (\d{1,2})\b/.exec(note.text)?.[1] ?? 0);
  const panel = n ? page.panels.find((p) => p.n === n) : undefined;
  return panel && panelEditBounds(page, n).ok ? { panelId: panel.id, n } : null;
};

const lineOf = (doc: ComicDoc, note: DirectorNote): ReviewLine | null => {
  const page = note.target.pageId ? doc.pages.find((p) => p.id === note.target.pageId) : undefined;
  const at = { key: note.key, source: note.source, severity: note.severity, note, text: plainWords(note) };
  const free = note.fix && !note.readOnly ? { kind: 'free' as const, label: note.fix.label } : null;
  if (note.source === 'language' && note.target.lang) return free ? { ...at, place: { kind: 'language', lang: note.target.lang, name: note.text.split(': ')[0] }, act: free } : null;
  if (note.source === 'look' && note.target.castId) {
    return { ...at, place: { kind: 'cast', castId: note.target.castId, name: note.text.split(': ')[0] }, act: { kind: 'open', label: 'Open the characters', client: { type: 'open_tab', tab: 'cast' } } };
  }
  if (!page) return null;
  const open = openPage(page);
  const panel = panelOf(note, page);
  return {
    ...at,
    place: { kind: 'page', pageId: page.id, n: page.n },
    act: free ?? (panel ? { kind: 'panel', label: `Fix panel ${panel.n}`, pageId: page.id, panelId: panel.panelId } : { kind: 'open', ...open }),
    open
  };
};

/** What changed on a page since it was drawn, in a few words, or '' when it is only known that something did. */
export const changedWords = (doc: ComicDoc, page: Page, reasons: readonly StaleReason[] = staleReasons(doc, page)): string => {
  const panels = new Map<number, string[]>();
  const rest: string[] = [];
  for (const r of reasons) {
    if (r.panel && r.part !== 'panel_added') {
      // The record of who is in a panel holds their clothes too: a new coat is not somebody new.
      const what = r.part === 'cast' ? 'who is in it, or how they look' : r.text.replace(/^Panel \d+:\s*/, '');
      panels.set(r.panel, [...(panels.get(r.panel) ?? []), what]);
    } else if (r.part === 'continuity') rest.push('what people wear or carry');
    else rest.push(r.text[0].toLowerCase() + r.text.slice(1));
  }
  const parts = [...[...panels].map(([n, what]) => `panel ${n} (${list(what.slice(0, 2))})`), ...rest];
  if (!parts.length) return '';
  const left = parts.length - 2;
  return left > 0 ? `${parts.slice(0, 2).join(', ')} and ${left} more` : list(parts);
};

/** A page that changed for a reason that is the book's, not its own (a new look). */
const NO_WORDS = 'The plan or the look changed since it was drawn.';
/** A page that changed only because its people did (new clothes, somebody new): on many pages that is one change. */
const onlyPeople = (reasons: readonly StaleReason[]): boolean => reasons.some((r) => r.part === 'cast') && reasons.every((r) => r.part === 'cast' || r.part === 'continuity');
const isChanged = (doc: ComicDoc, page: Page): boolean => page.render.status === 'stale' || isPageStale(doc, page);

/** One line for each page that changed, and the pages where only the people did. */
const changedLines = (doc: ComicDoc, pages: readonly Page[]): { lines: ReviewLine[]; people: ReadonlySet<string> } => {
  const out: ReviewLine[] = [];
  const people = new Set<string>();
  for (const page of pages) {
    if (!isChanged(doc, page)) continue;
    const reasons = staleReasons(doc, page);
    if (onlyPeople(reasons)) people.add(page.id);
    const words = changedWords(doc, page, reasons);
    out.push({
      key: `${MANY.changed}${page.id}`,
      source: 'changed',
      severity: 'minor',
      place: { kind: 'page', pageId: page.id, n: page.n },
      text: words ? `Changed since it was drawn: ${words}.` : NO_WORDS,
      act: { kind: 'open', ...openPage(page) }
    });
  }
  const cover = doc.cover?.render;
  // A cover the person went back to on purpose is theirs, never something to look at.
  if (shows(cover) && coverOutOfDate(doc)) {
    out.push({
      key: 'changed:cover',
      source: 'changed',
      severity: 'minor',
      place: { kind: 'cover' },
      // Drawn before the pages, it would follow the old ones and be paid for twice.
      text: `The title, the look or the characters changed since it was drawn.${out.length ? ' Redraw the changed pages first, then the cover.' : ''}`,
      act: { kind: 'open', label: 'Open the cover', client: { type: 'open_tab', tab: 'cover' } }
    });
  }
  return { lines: out, people };
};

/** One line for a fault that is the same on many pages, where the first of them stood. */
const saidOnce = (lines: readonly ReviewLine[], prefix: string, same: (l: ReviewLine) => boolean, text: string): ReviewLine[] => {
  const many = lines.filter((l) => l.key.startsWith(prefix) && l.place.kind === 'page' && same(l));
  if (many.length <= SAME_ON_PAGES) return [...lines];
  const at = many.map((l) => l.place).filter((p): p is Extract<ReviewPlace, { kind: 'page' }> => p.kind === 'page').sort((a, b) => a.n - b.n);
  const once: ReviewLine = {
    key: groupKey(prefix),
    source: many[0].source,
    severity: 'minor',
    place: { kind: 'pages', ids: at.map((p) => p.pageId), ns: at.map((p) => p.n) },
    text,
    act: { kind: 'open', label: 'Open the pages', client: { type: 'open_tab', tab: 'pages' } }
  };
  return lines.flatMap((l) => (l === many[0] ? [once] : many.includes(l) ? [] : [l]));
};

export interface BookReviewOptions extends DirectorNotesOptions {
  /** Every page on its own, also for a fault many pages share: a review about one page has to find that page's. */
  each?: boolean;
}

/** The whole review: serious faults first, then what changed since it was drawn, then the small things. */
export function bookReview(doc: ComicDoc, opts: BookReviewOptions = {}): BookReview {
  const drawn = reviewablePages(doc);
  const all = directorNotes(doc, opts).filter(isReviewLine).map((n) => lineOf(doc, n)).filter((l): l is ReviewLine => !!l);
  const noted = all.filter((l) => !l.note?.dismissed);
  const major = noted.filter((l) => l.severity === 'major');
  const minor = noted.filter((l) => l.severity === 'minor');
  const { lines: changed, people } = changedLines(doc, drawn);
  const byPeople = (l: ReviewLine): boolean => l.place.kind === 'page' && people.has(l.place.pageId);
  const byBook = (l: ReviewLine): boolean => l.text === NO_WORDS;
  // Never two such lines: a new coat and a new look at once are one sentence too.
  const what = !changed.some(byPeople) ? 'The plan or the look' : changed.some(byBook) ? 'The look or the characters' : 'The people in them, or how they look,';
  return {
    lines: opts.each
      ? [...major, ...changed, ...minor]
      : [
          ...major,
          ...saidOnce(changed, MANY.changed, (l) => byBook(l) || byPeople(l), `${what} changed since they were drawn.`),
          ...saidOnce(minor, MANY.small, () => true, 'On a phone, the words are small to read.')
        ],
    aside: all.filter((l) => l.note?.dismissed),
    drawn: drawn.length,
    pages: Array.isArray(doc?.pages) ? doc.pages.length : 0,
    unchecked: drawn.filter((p) => !checked(p)).map((p) => p.n)
  };
}

const onPage = (line: ReviewLine): string | null => (line.place.kind === 'page' ? line.place.pageId : null);

/**
 * The lines a card has now: the ones it was posted with that are still true, so a fault that is gone or set aside leaves
 * by itself. Two kinds change their key on the way and stay the same subject: a page drawn again brings its new check's
 * notes, and one line for many pages turns into the few that are left (or the other way round). Never more than a card
 * holds: the sentence above a very long list says how many it has.
 */
export function linesOnCard(card: Pick<ReviewCard, 'lines'>, review: BookReview): ReviewLine[] {
  const keys = new Set(card.lines);
  const checks = new Set(card.lines.map((k) => /^qc:([^:]+):/.exec(k)?.[1]).filter((id): id is string => !!id));
  return review.lines.filter((l) => {
    if (keys.has(l.key)) return true;
    const page = onPage(l);
    if (l.source === 'page_check') return !!page && checks.has(page);
    const prefix = Object.values(MANY).find((m) => l.key.startsWith(m));
    if (!prefix) return false;
    return l.place.kind === 'pages' ? l.place.ids.some((id) => keys.has(`${prefix}${id}`)) : !!page && keys.has(groupKey(prefix));
  }).slice(0, REVIEW_CARD_LIMITS.lines);
}

/** The card's keys for these lines: every one of them, up to what a card holds. */
export const cardLines = (lines: readonly ReviewLine[]): string[] => lines.slice(0, REVIEW_CARD_LIMITS.lines).map((l) => l.key);

/** The lines about what the person named: these pages, and the cover as COVER_REF. */
export const linesAbout = (lines: readonly ReviewLine[], about: readonly string[]): ReviewLine[] =>
  lines.filter((l) => (l.place.kind === 'cover' ? about.includes(COVER_REF) : about.includes(onPage(l) ?? '')));

/** What a card says when the checks have nothing on what it is about. Never "it is fine": only what was noted. */
export const nothingNoted = (doc: ComicDoc, review: BookReview, about: readonly string[] = []): string => {
  const ns = reviewablePages(doc).filter((p) => about.includes(p.id)).map((p) => p.n);
  const named = `${ns.length === 1 ? 'page' : 'pages'} ${list(ns.map(String))}`;
  if (about.length && !ns.length) return 'The cover has no check of its own, so nothing is noted on it.';
  if ((about.length ? linesAbout(review.aside, about) : review.aside).length) return `What my checks noted${ns.length ? ` on ${named}` : ''} is set aside. The whole review still has it.`;
  const unchecked = ns.length ? ns.every((n) => review.unchecked.includes(n)) : review.unchecked.length === review.drawn;
  if (unchecked) return ns.length ? `${upperFirst(named)} ${ns.length === 1 ? 'has' : 'have'} no check of ${ns.length === 1 ? 'its' : 'their'} own, so nothing is noted there.` : 'None of the drawn pages has a check of its own, so nothing is noted.';
  return `Nothing noted${ns.length ? ` on ${named}` : ''}. ${ns.length === 1 ? 'That is the check made when the page was drawn, not a new look at the picture.' : 'These are the checks made when each page was drawn, not a new look at the pictures.'}`;
};

const ORDER: Record<ReviewPlace['kind'], number> = { cover: 0, page: 1, pages: 2, cast: 3, language: 4 };
/** The cover comes first, as in the book, except while changed pages have to be drawn before it. */
const orderOf = (l: ReviewLine, coverLast: boolean): number => (coverLast && l.place.kind === 'cover' ? ORDER.pages + 0.5 : ORDER[l.place.kind]);
const isChangedPages = (l: ReviewLine): boolean => l.source === 'changed' && (l.place.kind === 'page' || l.place.kind === 'pages');
/** The book's own order: the cover, the pages, then the characters and the editions. Lines of one place stay ranked. */
export const inBookOrder = (lines: readonly ReviewLine[], coverLast = lines.some(isChangedPages)): ReviewLine[] =>
  lines
    .map((l, i) => ({ l, i }))
    .sort((a, b) => orderOf(a.l, coverLast) - orderOf(b.l, coverLast) || (a.l.place.kind === 'page' && b.l.place.kind === 'page' ? a.l.place.n - b.l.place.n : 0) || a.i - b.i)
    .map(({ l }) => l);
