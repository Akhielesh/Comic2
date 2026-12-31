// Review my comic (dr-eye; docs/features/comic-studio-v4.md § Review my comic): the review's one list and what each
// note's buttons do, pure so the card, the screen, the QA scene and the tests share one answer. The list is the chat's
// (shared/comic/bookReview.ts): the same lines in the same order, so both say the same number. Nothing here spends: Set
// aside is a free patch, a fix is a free studio action, free ops or a tab, and "Look closer" is a message the person
// sends (the Director states its small cost). The one paid way on, "Fix panel N", opens that panel's Panel sheet on its
// Fix tab (the board's own quick fixes and Redraw panel N): each shows its price and starts only on the person's tap.

import type { ClientAction, ComicDoc } from '../../../shared/comic/doc';
import type { DocOp, StudioAction } from '../../../shared/comic/ops';
import { bookReview, type ReviewLine, type ReviewPlace } from '../../../shared/comic/bookReview';
import type { DeviceId } from '../../../shared/comic/deviceProof';
import { directorNotes, type DirectorNote, type DirectorNotePanelFix } from '../../../shared/comic/directorNotes';
import { withDismissed } from '../../../shared/comic/noteQuiet';
// "Look closer at page N": one sentence for the review, its card in the chat and the server's free answer.
export { lookCloserText } from '../../../shared/comic/reviewAsk';

/** One row of the review: a line of the chat's list, or a note that is only about the plan or set aside. */
export interface ReviewRow {
  key: string;
  severity: 'major' | 'minor';
  /** Where, as the chat's card heads it: "Page 4", "Pages 1 to 12", "The cover", a character, an edition. */
  where: string;
  text: string;
  /** The page the three screens show for it (0 = the cover); absent when it is about no page. */
  page?: number;
  devices?: DeviceId[];
  /** "Fix panel N": that panel's own fixes. */
  panel?: DirectorNotePanelFix;
  /** The note behind it: its free fix, "Look closer" and Set aside. A page that changed has none. */
  note?: DirectorNote;
  /** Without a note: the place in the studio ("Open page 4", "Open the cover"). */
  open?: { label: string; client: ClientAction };
  /** One and the same thing on many pages: a row for each of them. */
  pages?: ReviewRow[];
}

export interface ReviewList {
  /** What to look at, in the chat's order. Its length is the number both say. */
  rows: ReviewRow[];
  /** Notes about the plan that change nothing a reader sees: a closed group, never in the number. */
  plan: ReviewRow[];
  aside: ReviewRow[];
  /** None of the drawn pages has a check of its own: "every check passed" would be a claim. */
  unchecked?: boolean;
}

const pagesWords = (ns: readonly number[]): string => (ns.length > 1 && ns[ns.length - 1] - ns[0] === ns.length - 1 ? `Pages ${ns[0]} to ${ns[ns.length - 1]}` : `${ns.length} pages`);
const whereOf = (p: ReviewPlace): string => (p.kind === 'page' ? `Page ${p.n}` : p.kind === 'cover' ? 'The cover' : p.kind === 'pages' ? pagesWords(p.ns) : p.name);
const upperFirst = (t: string): string => (t ? t[0].toUpperCase() + t.slice(1) : t);

/** A note as a row in its own words: what it is about stands over it. */
export const rowOfNote = (note: DirectorNote): ReviewRow => {
  const page = note.target.page;
  const named = note.source === 'look' || note.source === 'language' ? note.text.split(': ')[0] : '';
  const text = named ? note.text.slice(named.length + 2) : note.text.trim().replace(/^(?:Page \d+:|On page \d+)\s+/, '').replace(/^(Panel \d+) · /, '$1: ');
  return {
    key: note.key,
    severity: note.severity,
    where: named || (page ? `Page ${page}` : 'The whole book'),
    text: upperFirst(text),
    ...(page ? { page } : {}),
    ...(note.devices?.length ? { devices: note.devices } : {}),
    ...(note.panelFix && !note.dismissed ? { panel: note.panelFix } : {}),
    note
  };
};

/** The pages of a line that says one thing about many of them. */
const pagesOf = (line: ReviewLine, notes: ReadonlyMap<string, DirectorNote>): ReviewRow[] => {
  if (line.place.kind !== 'pages') return [];
  const { ids, ns } = line.place;
  const prefix = line.key.slice(0, line.key.lastIndexOf(':') + 1);
  return ids.map((id, i): ReviewRow => {
    const at = { key: `${prefix}${id}`, severity: line.severity, where: `Page ${ns[i]}`, page: ns[i] };
    const note = notes.get(`${prefix}${id}`);
    if (!note) return { ...at, text: '', open: { label: `Open page ${ns[i]}`, client: { type: 'open_page', pageId: id } } };
    const words = note.target.lineIds?.length ?? 1;
    return { ...at, text: `${words} ${words === 1 ? 'balloon' : 'balloons'}`, ...(note.devices?.length ? { devices: note.devices } : {}), note };
  });
};

const rowOfLine = (doc: ComicDoc, line: ReviewLine, notes: ReadonlyMap<string, DirectorNote>, say: (text: string) => string): ReviewRow => {
  const { place, note, act } = line;
  const page = place.kind === 'cover' ? 0 : place.kind === 'page' ? place.n : place.kind === 'pages' ? place.ns[0] : note?.target.page;
  const pages = pagesOf(line, notes);
  // The chat's button opens the same panel, also where only the words of the check name it.
  const panelN = act.kind === 'panel' ? doc.pages.find((p) => p.id === act.pageId)?.panels.find((p) => p.id === act.panelId)?.n : undefined;
  return {
    key: line.key,
    severity: line.severity,
    where: whereOf(place),
    text: say(line.text),
    ...(page === undefined ? {} : { page }),
    ...(note?.devices?.length ? { devices: note.devices } : {}),
    ...(act.kind === 'panel' && panelN ? { panel: { pageId: act.pageId, panelId: act.panelId, panel: panelN } } : {}),
    ...(note ? { note } : {}),
    ...(!note && act.kind === 'open' && !pages.some((p) => p.note) ? { open: { label: act.label, client: act.client } } : {}),
    ...(pages.length ? { pages } : {})
  };
};

/** The whole review as the screen lists it. `say`: the person's own plain words (voice.ts plainCopy). */
export const reviewList = (doc: ComicDoc, say: (text: string) => string = (t) => t): ReviewList => {
  const review = bookReview(doc);
  const all = directorNotes(doc);
  const notes = new Map(all.map((n) => [n.key, n]));
  const rows = review.lines.map((l) => rowOfLine(doc, l, notes, say));
  const listed = new Set(rows.flatMap((r) => [r.key, ...(r.pages ?? []).map((p) => p.key)]));
  const asideWords = new Map(review.aside.map((l) => [l.key, say(l.text)]));
  return {
    rows,
    // A check that could not read the picture is no check, and nothing about the plan: the chat says so too.
    plan: all.filter((n) => !n.dismissed && n.source !== 'page_check' && !listed.has(n.key)).map((n) => rowOfNote(n)),
    aside: all.filter((n) => n.dismissed).map((n) => ({ ...rowOfNote(n), ...(asideWords.has(n.key) ? { text: asideWords.get(n.key)! } : {}) })),
    ...(review.drawn > 0 && review.unchecked.length === review.drawn ? { unchecked: true } : {})
  };
};

/**
 * The ops that set a note aside (or bring it back): a page check through the #311 `finding` op, tied to the drawing it
 * checked; anything else through settings.notes.dismissed at the note's hash. Empty when it can't be set aside.
 */
export const dismissOps = (doc: ComicDoc, note: DirectorNote, dismissed: boolean): DocOp[] => {
  if (note.readOnly) return [];
  if (note.finding) {
    const f = note.finding;
    return [{ op: 'finding', pageId: f.pageId, id: f.id, check: f.check, ...(f.issueIndex !== undefined ? { issueIndex: f.issueIndex } : {}), patch: { dismissed } }];
  }
  if (note.source === 'page_check') return [];
  return [{ op: 'settings', patch: { notes: withDismissed(doc.settings?.notes, note.key, dismissed ? note.hash : null) } }];
};

/** Several notes set aside in one step (one thing noted on many pages). */
export const dismissAllOps = (doc: ComicDoc, notes: readonly DirectorNote[]): DocOp[] => {
  const quiet = notes.filter((n) => !n.readOnly && !n.finding && n.source !== 'page_check');
  return quiet.length ? [{ op: 'settings', patch: { notes: quiet.reduce((q, n) => withDismissed(q, n.key, n.hash), doc.settings?.notes ?? {}) } }] : [];
};

/** A note's one-tap free fix: a studio action (no Director turn, nothing spent) or a place in the studio. */
export type NoteFixRun = { kind: 'act'; action: StudioAction } | { kind: 'patch'; ops: DocOp[]; label: string } | { kind: 'client'; action: ClientAction };

export const fixRunOf = (note: DirectorNote): NoteFixRun | null => {
  const fix = note.fix;
  if (!fix) return null;
  if (fix.kind === 'relayout') return { kind: 'act', action: { type: 'relayout_balloons', pageId: fix.pageId } };
  if (fix.kind === 'languages') return { kind: 'client', action: { type: 'open_tab', tab: 'languages', review: { lang: fix.lang, ...(fix.lineId ? { lineId: fix.lineId } : {}) } } };
  if (fix.kind === 'ops') return fix.ops.length ? { kind: 'patch', ops: fix.ops, label: fix.label } : null;
  return { kind: 'client', action: { type: 'open_tab', tab: 'cast' } };
};

/** The calm line for a free change the studio could not save (nothing changed, and nothing says "Done"). */
export const REVIEW_FAILED = 'That could not be done just now. Nothing changed; try again in a moment.';

/** "5 things to look at · 1 set aside" under the heading (a live region reads it): the chat's own number. */
export const notesSummary = (list: ReviewList): string => {
  const live = list.rows.length;
  const aside = list.aside.length;
  if (!live && !aside) return list.unchecked ? 'Nothing noted: these pages have no check of their own.' : 'Nothing to look at: every check passed.';
  const head = live === 0 ? 'Nothing left to look at' : `${live} ${live === 1 ? 'thing' : 'things'} to look at`;
  return aside ? `${head} · ${aside} set aside` : head;
};
