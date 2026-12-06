// "Your drawings" (style-from-drawings.md): what the Style tile, the composer's nudge and the Pages line show, as plain
// data and words. Pure; the components (YourDrawingsTile, StyleNudge, PagesTab) and their tests share it.

import type { StudioCaps } from '../../../shared/comic/capabilities';
import { styleSamplesOn } from '../../../shared/comic/capabilities';
import type { ComicDoc, Page, RefAsset } from '../../../shared/comic/doc';
import { capFor } from '../../../shared/comic/refs';
import type { DocOp } from '../../../shared/comic/ops';
import type { StyleStrength } from '../../../shared/comic/style/ops';
import { isDrawingRef, samplesLed, styleSamplesOf } from '../../../shared/comic/style/sampleSet';

export const STYLE_OWNER = { kind: 'style' } as const;

/** What a picture in Style is called: a drawing unless the free upload check read it as a photo. */
export type RefNoun = 'drawing' | 'photo';
export const refNoun = (r: Pick<RefAsset, 'photo'>): RefNoun => (r.photo === true ? 'photo' : 'drawing');

export const DRAWINGS_COPY = {
  overline: 'Your drawings',
  led: (n: number) => `Led by your drawings (${n})`,
  inStyle: (n: number) => (n === 1 ? '1 drawing in Style' : `${n} drawings in Style`),
  empty: 'Add one to three of your own drawings, and every page is drawn the way you draw.',
  allHidden: 'Every drawing is hidden, so the style words lead for now. Show one to draw from it.',
  drawLike: 'Draw like these',
  drawnPagesNote: (n: number) => `${n === 1 ? 'The page already drawn' : `The ${n} pages already drawn`} will show out of date. Nothing is redrawn until you approve it.`,
  add: 'Add drawings',
  full: (cap: number) => `Style holds ${cap} pictures (the limit)`,
  strengthLabel: 'How close to your drawings',
  exact: 'Exactly like mine',
  inspired: 'Inspired by them',
  stop: 'Stop drawing like these',
  kept: 'Kept, not sent',
  first: 'Sent first',
  star: (i: number, noun: RefNoun = 'drawing') => `Send ${noun} ${i} first`,
  hide: (i: number, noun: RefNoun = 'drawing') => `Keep ${noun} ${i} but don't send it`,
  remove: (i: number, noun: RefNoun = 'drawing') => `Remove ${noun} ${i}`,
  manage: 'All pictures in Style',
  removed: 'Drawing removed. It stays in your uploads.',
  nowLead: 'Your drawings lead the look.',
  wordsLead: 'The style words lead again. Your drawings are kept in Style.',
  nowUsing: (name: string) => `Now using “${name}”. Your drawings are kept in Style.`,
  stripName: 'Your drawings in Style',
  nudge: 'Draw my comic like these drawings?',
  nudgeUse: 'Use my drawings',
  nudgeLater: 'Not now',
  pagesLine: (n: number) => (n === 1 ? 'Drawn from 1 of your drawings' : `Drawn from ${n} of your drawings`)
} as const;

export const STRENGTH_OPTIONS: readonly { value: StyleStrength; label: string }[] = [
  { value: 'exact', label: DRAWINGS_COPY.exact },
  { value: 'inspired', label: DRAWINGS_COPY.inspired }
];

export interface DrawingsView {
  /** COMIC_STYLE_SAMPLES is on for this person (off: nothing of this shows). */
  on: boolean;
  /** Every picture in Style, in Style's order (hidden ones and veiled ones included: the strip shows and removes them). */
  refs: RefAsset[];
  /** How many would be sent (servable and not hidden). */
  sent: number;
  /** The comic says its drawings lead (style.lead). */
  leads: boolean;
  /** …and at least one can be sent (what the pages are actually drawn from). */
  led: boolean;
  strength: StyleStrength;
  /** The read saw published art: Inspired only (owner decision 10), so the strength control is locked at Inspired. */
  published: boolean;
  /** Pages already drawn (the "out of date" note before the drawings lead). */
  drawnPages: number;
  cap: number;
}

/** The comic's strength as it draws: published art is always Inspired (the server keeps it so). */
const strengthOf = (doc: ComicDoc): StyleStrength => (doc.style.profile?.published === true ? 'inspired' : (doc.style.strength ?? 'exact'));

export const drawingsView = (doc: ComicDoc, caps: StudioCaps | null | undefined): DrawingsView => {
  const on = styleSamplesOn(caps);
  const refs = (doc.style.refs ?? []).filter((r) => !!r.path);
  return {
    on,
    refs,
    sent: styleSamplesOf(doc).filter((r) => !r.hidden).length,
    leads: doc.style.lead === 'samples',
    led: samplesLed(doc, on),
    strength: strengthOf(doc),
    published: doc.style.profile?.published === true,
    drawnPages: doc.pages.filter((p) => p.render.status === 'ready').length,
    cap: capFor(STYLE_OWNER)
  };
};

/** The ops that make the drawings lead in the comic's strength (or Exactly like mine; Inspired for published art). */
export const leadOps = (doc: ComicDoc, strength?: StyleStrength): DocOp[] => [{ op: 'style_lead', lead: 'samples', strength: strength ?? strengthOf(doc) }];

/** The composer's "Use my drawings": the sent inbox drawings moved to Style and made to lead, in one batch. */
export const takeDrawingsOps = (doc: ComicDoc, paths: readonly string[]): DocOp[] => [
  ...paths.map((path): DocOp => ({ op: 'ref_transfer', from: { kind: 'inbox' }, to: STYLE_OWNER, path })),
  ...leadOps(doc)
];

/**
 * The inbox drawings the composer's nudge may offer: sent, read by the free upload check as a drawing, room left in Style.
 * Empty when the flag is off or the drawings already lead.
 */
export const nudgeDrawings = (doc: ComicDoc | null | undefined, caps: StudioCaps | null | undefined, sentPaths: readonly string[]): string[] => {
  if (!doc || !styleSamplesOn(caps) || doc.style.lead === 'samples') return [];
  const inbox = doc.refInbox ?? [];
  const room = Math.max(0, capFor(STYLE_OWNER) - (doc.style.refs?.length ?? 0));
  return sentPaths.filter((p) => isDrawingRef(inbox.find((r) => r.path === p))).slice(0, room);
};

/**
 * How many of the person's drawings in Style a drawn page carried (VersionMeta.refPaths: what was actually attached).
 * A picture the upload check read as a photo is not called a drawing. 0 when none, or with the flag off.
 */
export const pageDrawingsCount = (doc: ComicDoc, page: Pick<Page, 'render'>, caps: StudioCaps | null | undefined): number => {
  if (!styleSamplesOn(caps) || page.render.status !== 'ready' || !page.render.refPaths?.length) return 0;
  const drawings = new Set((doc.style.refs ?? []).filter((r) => r.photo !== true).map((r) => r.path));
  return page.render.refPaths.filter((p) => drawings.has(p)).length;
};
