// What one drawn page asks for, in the comic's own words (docs/features/comic-studio-v4.md § One calm reply). Pure and
// free: it reads the notes the page's own check stored when it was drawn, never a picture and never a model. A note set
// aside is not a reason, and a page whose check belongs to an older drawing has none.
//
// pageReason: the one thing the page's check says about it. pageStepOf: what comes next for the page, in one order for
// every place that says it (the line under a finished drawing in the chat): failed or held back, then a fault, then a
// change since it was drawn, then reading on. Every step is free: it opens something or reads something. A fix or a
// redraw is paid only inside what it opened, on a button with its price.

import { artModeOf, isPageStale, type ComicDoc, type Page } from './doc.js';
import { aspectMatches } from './models.js';
import { panelEditBounds } from './panelEdit.js';
import { checkReadNothing, savedReviewNotes } from './reviewNotes.js';
import { canServeToOwner } from './safety.js';

export interface PageReason {
  /** The note as part of a sentence: "the boat has nobody steering it" (no full stop, no panel number). */
  text: string;
  /** panel.n, when the note is about one panel. */
  panel?: number;
  /** The note it came from (ReviewNote.id). */
  noteId: string;
  /** A note the check called serious. */
  major: boolean;
  /** A safety note: it is told, never offered as something to fix here. */
  readOnly?: boolean;
}

const PANEL_AT = /^Panel (\d{1,2})\s*[·:]\s*/;

/** A name that opens with a title: "Dr. Moss". */
const TITLE = /^(?:Mr|Mrs|Ms|Mx|Dr|St|Prof|Capt|Sgt|Lt|Col|Gen|Rev)\./u;
/** A dot that belongs to a short form and ends no sentence: "Dr. Moss", "Isla J. Reed", "two vs. Three", "e.g. Mira". */
const SHORT_FORM = /(?:^|[\s("“‘'])(?:Mr|Mrs|Ms|Mx|Dr|St|Prof|Capt|Sgt|Lt|Col|Gen|Rev|vs|e\.g|i\.e)\.$|(?:^|\p{Lu}[\p{L}’']*\s)\p{Lu}\.$/u;

const SHEET_WORDS = /\b(?:character|model|cast|reference) sheet(s?)\b/giu;
/** The studio's own name for a character's picture, in the words the person knows it by. */
export const plainSheetWords = (text: string): string => text.replace(SHEET_WORDS, 'character picture$1');

/** The note up to the end of its first sentence. */
function firstSentence(text: string): string {
  for (const m of text.matchAll(/[.!?](?=\s)/gu)) {
    const head = text.slice(0, m.index + 1);
    const rest = text.slice(m.index + 1).trimStart();
    // "Wait... the lamp is out", "3 p.m. instead of noon", "No. 7": the sentence goes on.
    if (/^\p{Ll}/u.test(rest) || SHORT_FORM.test(head) || (/(?:^|\s)No\.$/u.test(head) && /^\d/u.test(rest))) continue;
    return head;
  }
  return text;
}

/** A note's first sentence, ready to follow a colon: lower case unless it opens with a name or "I". */
export function noteClause(text: string, names: readonly string[] = []): string {
  const first = plainSheetWords(firstSentence(text.trim().replace(PANEL_AT, '')).replace(/[.!\s]+$/u, ''));
  const word = first.match(/^[\p{L}\p{M}'’]+/u)?.[0] ?? '';
  if (!word || word === 'I' || (word.length > 1 && word === word.toUpperCase()) || TITLE.test(first) || /^\p{Lu}\.\s/u.test(first)) return first;
  const bare = word.replace(/['’]s$/u, '').toLowerCase();
  const named = names.some((n) => n.trim().toLowerCase().split(/\s+/u).includes(bare)) && !/^(?:the|a|an|his|her|their|its)$/.test(bare);
  return named ? first : first[0].toLowerCase() + first.slice(1);
}

/** The one thing this drawn page's check says about it, the most serious first; null when nothing is left to say. */
export function pageReason(doc: ComicDoc, page: Page): PageReason | null {
  if (checkReadNothing(page.render.qc)) return null;
  const live = savedReviewNotes(doc, page).filter((n) => !n.dismissed);
  if (!live.length) return null;
  const findings = Array.isArray(page.render.qc?.findings) ? page.render.qc.findings : [];
  const majorOf = (id: string): boolean => findings.some((f) => f?.id === id && f.severity === 'major');
  const note = live.find((n) => n.issueIndex === undefined && majorOf(n.id)) ?? live[0];
  const names = [...(doc.cast ?? []).map((c) => c.name), ...(doc.places ?? []).map((p) => p.name)].filter((n): n is string => typeof n === 'string');
  const text = noteClause(note.text, names);
  if (!text) return null;
  const at = Number(note.text.match(PANEL_AT)?.[1] ?? 0);
  return {
    text,
    ...(at && page.panels.some((p) => p.n === at) ? { panel: at } : {}),
    noteId: note.id,
    major: note.issueIndex === undefined && majorOf(note.id),
    ...(note.readOnly ? { readOnly: true } : {})
  };
}

// ── The next step ────────────────────────────────────────────────────────────

/** Where a page stands, in the order the steps are tried ('drawing' and 'undrawn' pages have no picture to judge). */
export type PageStepKind = 'drawing' | 'undrawn' | 'failed' | 'withheld' | 'fault' | 'changed' | 'fine';

/** What the step's button does. All free. */
export type PageStepDoes =
  /** That panel's own fixes (the Panel sheet, on Fix). */
  | { type: 'fix_panel'; panelId: string }
  /** The page itself, where its fixes, its redraw and its reasons are. */
  | { type: 'open_page' }
  /** The reader, at this page. */
  | { type: 'read' };

export interface PageStep {
  pageId: string;
  /** page.n */
  n: number;
  kind: PageStepKind;
  /** The page in one sentence: "Page 7: the map is missing." */
  line: string;
  /** The one step it leads with; none while the page is being drawn. */
  step?: { label: string; does: PageStepDoes };
  /** The page after this one in the comic; none on the last page. */
  nextPageId?: string;
}

/** A page that wants a look before it is read (it is picked first on a run's result). */
export const wantsALook = (step: Pick<PageStep, 'kind'>): boolean =>
  step.kind === 'failed' || step.kind === 'withheld' || step.kind === 'fault' || step.kind === 'changed';

/**
 * The panel a note is about, when it can be fixed on its own: its edges are checked and its drawing can be shown. The
 * same conditions as the fixes themselves (panelFixBlocker, layout/panelFixModel.ts), so the step never opens a sheet
 * that can only say no.
 */
function fixablePanel(page: Page, reason: PageReason): string | undefined {
  if (reason.readOnly || !reason.panel || page.render.status !== 'ready' || !page.render.asset?.path || !canServeToOwner(page.render.asset)) return undefined;
  const panel = page.panels.find((p) => p.n === reason.panel);
  return panel && panelEditBounds(page, panel.n).ok ? panel.id : undefined;
}

/**
 * The person answered what the run marked: every note of the page's check is set aside. Never without a note to set aside
 * (a mark can come from the check's score or its count of panels alone, and then nobody has answered it), and never while
 * the drawing misses its layout or its shape. "Keep it as drawn" leaves no record of itself (it clears the guide's cuts,
 * and a page the guide could not measure has none either), so it does not count here.
 */
function offPlanAnswered(doc: ComicDoc, page: Page): boolean {
  const { asset, cuts } = page.render;
  if ((cuts?.by === 'guide' && cuts.note === 'off') || !aspectMatches(doc.format.pageAspect, asset?.w, asset?.h)) return false;
  const notes = savedReviewNotes(doc, page);
  return notes.length > 0 && notes.every((n) => n.dismissed);
}

/**
 * Where one page stands and the one step that comes next. `offPlan`: the run that drew it marked it as different from
 * its layout (RendersCard.attention 'layout'), which is a fault even when the page's own check has no words for it,
 * until the person has answered it.
 */
export function pageStepOf(doc: ComicDoc, page: Page, opts: { offPlan?: boolean } = {}): PageStep {
  const at = doc.pages.findIndex((p) => p.id === page.id);
  const next = at >= 0 ? doc.pages[at + 1] : undefined;
  const base = { pageId: page.id, n: page.n, ...(next ? { nextPageId: next.id } : {}) };
  const open: PageStepDoes = { type: 'open_page' };
  const { status, asset } = page.render;
  if (status === 'queued' || status === 'rendering') return { ...base, kind: 'drawing', line: `Page ${page.n} is being drawn.` };
  if (status === 'failed') return { ...base, kind: 'failed', line: `Page ${page.n} could not be drawn.`, step: { label: 'See why', does: open } };
  // A page shown in its frames may be drawn panel by panel, with no picture of its own.
  if (!asset?.path && artModeOf(page) !== 'panels') return { ...base, kind: 'undrawn', line: `Page ${page.n} is not drawn yet.`, step: { label: 'Open the page', does: open } };
  if (asset && !canServeToOwner(asset)) return { ...base, kind: 'withheld', line: `Page ${page.n} is held back by the safety check.`, step: { label: 'See why', does: open } };

  const reason = pageReason(doc, page);
  if (reason || (opts.offPlan && !offPlanAnswered(doc, page))) {
    const text = reason?.text ?? 'it came out differently from the plan';
    const panelId = reason ? fixablePanel(page, reason) : undefined;
    return {
      ...base,
      kind: 'fault',
      line: `Page ${page.n}: ${text}${/[?…]$|[.!?…]["”’»)]$/u.test(text) ? '' : '.'}`,
      // A safety note is told, never offered as something to fix.
      step: { label: reason?.readOnly ? 'See why' : 'Fix something', does: panelId ? { type: 'fix_panel', panelId } : open }
    };
  }
  if (status === 'stale' || isPageStale(doc, page)) {
    return { ...base, kind: 'changed', line: `Page ${page.n} changed since it was drawn.`, step: { label: 'See what changed', does: open } };
  }
  return { ...base, kind: 'fine', line: `Page ${page.n} is ready to read.`, step: { label: 'Read from here', does: { type: 'read' } } };
}
