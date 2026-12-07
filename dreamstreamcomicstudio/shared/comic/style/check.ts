// Same hand on every page (style-from-drawings.md § Same hand), the pure half: what the check found in words, which page
// is page 1 of a run, whether its verdict still holds, each tile's status word, and the Redraw closer note. Shared by
// the server's run (jobs.ts), the chat card (StyleCheckCard), the Pages tab and the quote.
//
// Older comics: NB-4's QcReport.handmade and handmade.pilot are read through qcStyleOf / stylePilotOf, so a handmade
// book's checks and its page 1 read the same way here.

import { STYLE_FLAGS, type ComicDoc, type Page, type QcReport, type QcStyle, type RenderState, type StyleCheckCard, type StyleFlag, type StylePilot, type TraitAxis } from '../doc.js';
import type { DocOp, SpendAction } from '../ops.js';
import { isLibraryLook } from './mix.js';
import { sampleSet, type SampleItem } from './sampleSet.js';
import { STYLE_PASS, stylePasses } from './thresholds.js';

// ── Words ─────────────────────────────────────────────────────────────────────

/** The status words on a tile (with STATUS_INK and an icon: never colour alone). */
export const SAME_HAND_WORD = 'Same hand';
export const DRIFTING_WORD = 'Drifting';

/** What each flag means, as it reads after "Page 4:" (lower case; driftWords capitalises the first). */
export const DRIFT_WORDS: Readonly<Record<StyleFlag, string>> = {
  thin_lines: 'lines are thinner than yours',
  thick_lines: 'lines are thicker than yours',
  shading: 'added shading',
  off_palette: 'colours you don’t use',
  wrong_colour_mode: 'not in your colour mode',
  too_detailed: 'more detail than yours',
  texture_lost: 'lost your texture',
  too_polished: 'smoother and more polished than yours'
};

const COLOUR_FLAGS: readonly StyleFlag[] = ['off_palette', 'wrong_colour_mode'];
const LINE_FLAGS: readonly StyleFlag[] = ['thin_lines', 'thick_lines'];
/** At most this many drifts are named at once (the rest are the same story). */
export const DRIFT_WORDS_MAX = 3;

const upperFirst = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const stripEnd = (s: string) => s.replace(/[.!\s]+$/u, '');

/**
 * The check in one sentence: what drifted, then what still matches ("Lines are thinner than yours; added shading;
 * colours match."). No flag but a check that reads another hand: its own note. Nothing off: "Lines and colours match
 * yours." `off`: axes not judged (no "match" is claimed for them).
 */
export const driftWords = (flags: readonly StyleFlag[], opts: { note?: string; sameHandMiss?: boolean; off?: readonly TraitAxis[] } = {}): string => {
  const off = new Set(opts.off ?? []);
  const known = STYLE_FLAGS.filter((f) => flags.includes(f));
  const parts = known.slice(0, DRIFT_WORDS_MAX).map((f) => DRIFT_WORDS[f]);
  if (!parts.length && opts.sameHandMiss) {
    // The measures all match but the hand reads different: say that alone (claiming a match beside it would muddle it).
    const note = opts.note?.trim();
    return `${upperFirst(note ? stripEnd(note).slice(0, 90) : 'it doesn’t read as the same hand')}.`;
  }
  if (!parts.length) return off.has('lines') || off.has('colour') ? 'Matches your drawings.' : 'Lines and colours match yours.';
  if (!known.some((f) => COLOUR_FLAGS.includes(f)) && !off.has('colour')) parts.push('colours match');
  else if (!known.some((f) => LINE_FLAGS.includes(f)) && !off.has('lines')) parts.push('lines match');
  return `${upperFirst(parts.join('; '))}.`;
};

// ── Reading a report (older ones included) ────────────────────────────────────

/** A page's same-hand check: QcReport.style, or a handmade book's NB-4 report read the same way. */
export const qcStyleOf = (qc: Pick<QcReport, 'style' | 'handmade'> | undefined): QcStyle | undefined => {
  if (qc?.style) return qc.style;
  const h = qc?.handmade;
  if (!h) return undefined;
  return { fit: { score: h.fit.score, flags: (h.fit.flags as readonly string[]).filter((f): f is StyleFlag => (STYLE_FLAGS as readonly string[]).includes(f)) }, ...(h.sameHand !== undefined ? { sameHand: h.sameHand } : {}), ...(h.drift?.length ? { drift: h.drift } : {}) };
};

/** The page-1 check: style.pilot, or a handmade book's page 1 and the family's verdict on it. */
export const stylePilotOf = (doc: Pick<ComicDoc, 'style' | 'handmade'>): StylePilot | undefined => {
  if (doc.style.pilot) return doc.style.pilot;
  const p = doc.handmade?.pilot;
  if (!p?.pageId || !p.verdict) return undefined;
  return { pageId: p.pageId, verdict: p.verdict === 'looks_right' ? 'kept' : 'miss', at: 0 };
};

// ── Which comics, which page ──────────────────────────────────────────────────

/**
 * The person's own drawing a page is read beside, and the Style check shows: sampleSet's first (the starred one, else
 * Style's first) that is theirs. A Studio Original's crop or a preset's picture (STY-5) leads only as an inspiration and
 * is never "your drawings": with the person's drawings beside it, the check reads a drawing; alone, nothing is checked.
 */
export const checkSampleOf = (doc: Pick<ComicDoc, 'style' | 'handmade'>): SampleItem | undefined =>
  sampleSet(doc).find((s) => !s.ref || !isLibraryLook(s.ref));

/**
 * The page check also reads the best drawing (THE ARTIST'S OWN DRAWING, or STYLE SOURCE when Inspired) beside each
 * drawn page: the person's own drawings lead (a Library look alone never does), they are measured (bands), it is not a
 * handmade book (that reads its cover). The quote (plan.ts styleQcExtraUsd) and the server's check use this one rule;
 * the server also needs COMIC_STYLE_SAMPLES.
 */
export const styleCheckReadsSample = (doc: Pick<ComicDoc, 'style' | 'handmade'>): boolean =>
  doc.style.lead === 'samples' && !doc.handmade && !!doc.style.profile?.bands && checkSampleOf(doc) !== undefined;

/** Page 1 of a run: the first of `pageIds` in reading order. */
export const pilotPageFor = (doc: Pick<ComicDoc, 'pages'>, pageIds: readonly string[]): string | undefined => {
  const want = new Set(pageIds);
  return doc.pages.filter((p) => want.has(p.id)).sort((a, b) => a.n - b.n)[0]?.id;
};

/** Page 1's verdict still holds: it passed or the person kept it, for the drawings as they are now. */
export const pilotSettled = (doc: Pick<ComicDoc, 'style' | 'handmade'>): boolean => {
  const p = stylePilotOf(doc);
  if (!p || p.verdict === 'miss') return false;
  const key = doc.style.profile?.key;
  return !p.key || !key || p.key === key;
};

/**
 * The page a run checks first and may pause on, or null: drawings lead (`on`: COMIC_STYLE_SAMPLES), measured, not a
 * handmade book (it has its own page 1 first), at least two pages in the run, and no verdict that still holds.
 */
export const pilotFor = (doc: Pick<ComicDoc, 'style' | 'handmade' | 'pages'>, on: boolean, pageIds: readonly string[]): string | null => {
  if (!on || !styleCheckReadsSample(doc) || pageIds.length < 2 || pilotSettled(doc)) return null;
  return pilotPageFor(doc, pageIds) ?? null;
};

// ── A tile's status ───────────────────────────────────────────────────────────

export interface PageStyleState {
  state: 'same' | 'drifting';
  /** "Same hand" / "Drifting". */
  word: string;
  /** Drifting: what moved, in words. */
  note?: string;
  flags: StyleFlag[];
}

/**
 * The tile's word for a drawn page of a samples-led comic (not a handmade book: its bench says it in its own words):
 * "Same hand" or "Drifting" with the note. A page the check never read (drawn before, or not measurable) has no word.
 */
export const pageStyleState = (doc: Pick<ComicDoc, 'style' | 'handmade'>, page: Pick<Page, 'render'>, on: boolean): PageStyleState | null => {
  if (!on || doc.handmade || doc.style.lead !== 'samples') return null;
  if (page.render?.status !== 'ready') return null;
  const s = qcStyleOf(page.render.qc);
  const pass = stylePasses(s);
  if (pass === undefined || !s) return null;
  if (pass) return { state: 'same', word: SAME_HAND_WORD, flags: [] };
  const sameHandMiss = s.sameHand !== undefined && s.sameHand < STYLE_PASS.sameHand;
  return { state: 'drifting', word: DRIFTING_WORD, note: driftWords(s.fit.flags, { sameHandMiss: sameHandMiss || !s.fit.flags.length, note: s.drift?.[0] }), flags: s.fit.flags };
};

// ── Redraw closer ─────────────────────────────────────────────────────────────

/** At most this many flags ride on one Redraw closer. */
export const STYLE_NOTE_MAX = STYLE_FLAGS.length;

/** render_pages.styleNote made valid: known flag ids only, each once, in STYLE_FLAGS order; anything else is null. */
export const styleNoteOf = (raw: unknown): StyleFlag[] | null => {
  if (!Array.isArray(raw) || !raw.length || raw.length > STYLE_NOTE_MAX) return null;
  if (!raw.every((f) => typeof f === 'string' && (STYLE_FLAGS as readonly string[]).includes(f))) return null;
  return STYLE_FLAGS.filter((f) => raw.includes(f));
};

/** What each flag asks the redraw to correct (the prompt's words; never free text from anyone). */
export const STYLE_NOTE_FIX: Readonly<Record<StyleFlag, string>> = {
  thin_lines: 'draw the lines as thick as in the drawings',
  thick_lines: 'draw the lines as thin as in the drawings',
  shading: 'keep fills as flat as the drawings, with no added shading',
  off_palette: 'use only the drawings’ own colours',
  wrong_colour_mode: 'keep the drawings’ colour mode (colour, or black and white, as they are)',
  too_detailed: 'keep no more detail than the drawings have',
  texture_lost: 'bring back the drawings’ own texture',
  too_polished: 'keep the drawings’ own hand-made finish, not a smooth polished one'
};

/**
 * The same asks for a row a look mixed with a Studio Original takes from the Original (mix.ts originalAxesOf): the page
 * follows the STYLE SOURCES there, so the redraw is pulled back to them, never to the person's drawings.
 */
const STYLE_NOTE_FIX_SOURCES: Readonly<Partial<Record<StyleFlag, readonly [TraitAxis, string]>>> = {
  thin_lines: ['lines', 'draw the lines as thick as in the STYLE SOURCES'],
  thick_lines: ['lines', 'draw the lines as thin as in the STYLE SOURCES'],
  shading: ['fill', 'keep fills as flat as the STYLE SOURCES, with no added shading'],
  off_palette: ['colour', 'use only the STYLE SOURCES’ colours'],
  wrong_colour_mode: ['colour', 'keep the STYLE SOURCES’ colour mode (colour, or black and white, as they are)'],
  too_detailed: ['detail', 'keep no more detail than the STYLE SOURCES have'],
  texture_lost: ['texture', 'bring back the STYLE SOURCES’ own texture']
};

/**
 * The compiled prompt's line for a Redraw closer: "Correct only: …. Keep everything else as it is." `sources`: the rows a
 * mixed look takes from a Studio Original (their asks name the STYLE SOURCES).
 */
export const styleNoteLine = (flags: readonly StyleFlag[], opts: { sources?: readonly TraitAxis[] } = {}): string => {
  const known = STYLE_FLAGS.filter((f) => flags.includes(f));
  if (!known.length) return '';
  const sources = new Set(opts.sources ?? []);
  const ask = (f: StyleFlag): string => {
    const alt = STYLE_NOTE_FIX_SOURCES[f];
    return alt && sources.has(alt[0]) ? alt[1] : STYLE_NOTE_FIX[f];
  };
  return `Correct only: ${known.map(ask).join('; ')}. Keep everything else as it is.`;
};

// ── Keep going ────────────────────────────────────────────────────────────────

/**
 * What Keep going on a Style check starts: the rest of the run page 1 stopped (its pages, then the cover), drawn the
 * way the run was (a new take stays a new take). Only the cover left: the cover alone. Nothing left: null.
 */
export const styleKeepAction = (card: Pick<StyleCheckCard, 'rest' | 'cover' | 'force'>): Extract<SpendAction, { type: 'render_pages' | 'render_cover' }> | null => {
  const rest = (card.rest ?? []).filter((id) => typeof id === 'string' && id);
  if (rest.length) return { type: 'render_pages', pageIds: rest, includeCover: card.cover === true, ...(card.force ? { force: true } : {}) };
  return card.cover ? { type: 'render_cover' } : null;
};

/**
 * What of a Style check's rest still waits for Keep going: its pages still in the comic and its cover, each not drawing
 * now and not drawn since the run stopped (`card.at`; an older card: `since`, the verdict's time). A page drawn meanwhile
 * (on its own, or by an earlier Keep going) is never drawn again by it: a new take stays one take.
 */
export const styleRestWaiting = (
  doc: Pick<ComicDoc, 'pages' | 'cover'>,
  card: Pick<StyleCheckCard, 'rest' | 'cover' | 'force' | 'at'>,
  since?: number
): Pick<StyleCheckCard, 'rest' | 'cover' | 'force'> => {
  const from = typeof card.at === 'number' ? card.at : since;
  const waits = (r: RenderState | undefined): boolean => {
    if (!r || r.status === 'queued' || r.status === 'rendering') return false;
    const at = r.asset?.at;
    return !(typeof from === 'number' && typeof at === 'number' && at >= from);
  };
  const rest = (card.rest ?? []).filter((id) => typeof id === 'string' && waits(doc.pages.find((p) => p.id === id)?.render));
  const cover = card.cover === true && waits(doc.cover?.render);
  return { rest, cover, ...(card.force && rest.length ? { force: true } : {}) };
};

/** Something of the card's rest still waits (Keep going would draw it). */
export const styleRestWaits = (doc: Pick<ComicDoc, 'pages' | 'cover'>, card: Pick<StyleCheckCard, 'rest' | 'cover' | 'force' | 'at'>, since?: number): boolean => {
  const w = styleRestWaiting(doc, card, since);
  return (w.rest?.length ?? 0) > 0 || w.cover === true;
};

/**
 * The card's run was a row of a plan of work that has ended since (End plan, or another plan took its place): Keep going
 * has nothing to resume, so nothing more runs from it.
 */
export const styleCheckPlanEnded = (doc: Pick<ComicDoc, 'workPlan'>, card: Pick<StyleCheckCard, 'planId'>): boolean => {
  if (!card.planId) return false;
  const plan = doc.workPlan;
  return !plan || plan.id !== card.planId || (plan.status !== 'paused' && plan.status !== 'running');
};

/**
 * Keep going on page 1 (the card, or a plan's Resume after page 1's miss): the pilot reads 'kept', and its drift finding
 * is set aside, so the page the person kept serves as the reference for the next page like any other page (a 'style'
 * finding otherwise keeps it out: visualReferenceQc.ts). The tile still says Drifting, with Redraw closer.
 */
export const styleKeptOps = (doc: Pick<ComicDoc, 'pages'>, pilot: StylePilot, at: number): DocOp[] => {
  const page = doc.pages.find((p) => p.id === pilot.pageId);
  const dismiss: DocOp[] = (page?.render.qc?.findings ?? [])
    .filter((f) => f.kind === 'style' && !f.dismissed)
    .map((f) => ({ op: 'finding', pageId: pilot.pageId, id: f.id, patch: { dismissed: true } }));
  return [{ op: 'style_pilot', pilot: { ...pilot, verdict: 'kept', at } }, ...dismiss];
};

/** The flags a Redraw closer of this page asks for: what its check found, or (a sameHand-only miss) the generic drift. */
export const redrawFlagsOf = (qc: Pick<QcReport, 'style' | 'handmade'> | undefined): StyleFlag[] => {
  const s = qcStyleOf(qc);
  if (!s) return ['too_polished'];
  return s.fit.flags.length ? [...s.fit.flags] : ['too_polished'];
};
