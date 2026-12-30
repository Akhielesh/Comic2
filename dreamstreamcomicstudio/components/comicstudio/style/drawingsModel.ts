// "Your drawings" (style-from-drawings.md): what the Style tile, the composer's nudge and the Pages line show, as plain
// data and words. Pure; the components (YourDrawingsTile, StyleNudge, PagesTab) and their tests share it.

import type { StudioCaps } from '../../../shared/comic/capabilities';
import { styleSamplesOn } from '../../../shared/comic/capabilities';
import type { ComicDoc, Page, RefAsset } from '../../../shared/comic/doc';
import { capFor } from '../../../shared/comic/refs';
import type { DocOp } from '../../../shared/comic/ops';
import type { StyleStrength } from '../../../shared/comic/style/ops';
import { isDrawingRef, samplesLed, styleSamplesOf } from '../../../shared/comic/style/sampleSet';
import { getStylePreset } from '../../../shared/comic/stylePresets';

export const STYLE_OWNER = { kind: 'style' } as const;

/**
 * A Library look's picture in Style (a Studio Original's crop, a preset's preview; style/mix.ts isLibraryLook, kept
 * inline here so the nudge and the Pages line never load the Originals' data): its look's name and the item that adopts
 * it again for free (library_use). Null for the person's own pictures.
 */
export interface LibraryLookRef {
  /** `original:<key>` or `preset:<id>` (sourceRules itemIdOf). */
  itemId: string;
  title: string;
}
export const libraryLookOf = (r: Pick<RefAsset, 'provenance'>): LibraryLookRef | null => {
  const p = r.provenance;
  if (p?.kind === 'original') return { itemId: p.item ?? `original:${p.key}`, title: p.title };
  if (p?.kind === 'preset') return { itemId: p.item ?? `preset:${p.presetId}`, title: getStylePreset(p.presetId)?.name ?? 'this look' };
  return null;
};

/** What a picture in Style is called: a Library look's picture, else a drawing unless the upload check read it as a photo. */
export type RefNoun = 'drawing' | 'photo' | 'picture';
export const refNoun = (r: Pick<RefAsset, 'photo' | 'provenance'>): RefNoun => (libraryLookOf(r) ? 'picture' : r.photo === true ? 'photo' : 'drawing');

/** The pictures of one Library look in Style (every crop of the same Original, or the same preset's preview). */
export const sameLookRefs = (doc: Pick<ComicDoc, 'style'>, itemId: string): RefAsset[] => (doc.style.refs ?? []).filter((r) => libraryLookOf(r)?.itemId === itemId);

/** "Remove the look of …": every picture of that look out of Style, in one patch (its Undo adopts the look again). */
export const removeLookOps = (doc: Pick<ComicDoc, 'style'>, itemId: string): DocOp[] =>
  sameLookRefs(doc, itemId).map((r): DocOp => ({ op: 'ref_remove', owner: STYLE_OWNER, path: r.path }));

export const DRAWINGS_COPY = {
  overline: 'Your drawings',
  led: (n: number) => `Led by your drawings (${n})`,
  inStyle: (n: number) => (n === 1 ? '1 drawing in Style' : `${n} drawings in Style`),
  /** Only a Library look leads (no picture of the person's own). */
  lookLed: (title: string) => `Led by the look of ${title}`,
  /** Only a Library look is in Style, not leading. */
  lookInStyle: (title: string) => `The look of ${title} is in Style`,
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
  /** A Library look's picture: the trash takes the whole look away (one look, one Undo). */
  removeLook: (title: string) => `Remove the look of ${title}`,
  manage: 'All pictures in Style',
  removed: 'Drawing removed. It stays in your uploads.',
  removedPhoto: 'Photo removed. It stays in your uploads.',
  /** The whole Library look taken away; Undo adopts it again (free). */
  lookOff: (title: string, mineLead: boolean) => `The look of ${title} is off.${mineLead ? ' Your drawings lead.' : ''}`,
  nowLead: 'Your drawings lead the look.',
  wordsLead: 'The style words lead again. Your drawings are kept in Style.',
  nowUsing: (name: string) => `Your book now uses “${name}”. Your drawings are kept in Style.`,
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
  /** How many of those are the person's own (a Library look's pictures are not "your drawings"). */
  ownSent: number;
  /** How many pictures in Style are the person's own. */
  own: number;
  /** The Library look in Style, when there is one (its first picture's). */
  look: LibraryLookRef | null;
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
  const sent = styleSamplesOf(doc).filter((r) => !r.hidden);
  const lookRef = refs.find((r) => !!libraryLookOf(r));
  return {
    on,
    refs,
    sent: sent.length,
    ownSent: sent.filter((r) => !libraryLookOf(r)).length,
    own: refs.filter((r) => !libraryLookOf(r)).length,
    look: lookRef ? libraryLookOf(lookRef) : null,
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
 * A picture the upload check read as a photo is not called a drawing, nor is a Library look's picture (a Studio
 * Original's crop, a preset's preview). 0 when none, or with the flag off.
 */
export const pageDrawingsCount = (doc: ComicDoc, page: Pick<Page, 'render'>, caps: StudioCaps | null | undefined): number => {
  if (!styleSamplesOn(caps) || page.render.status !== 'ready' || !page.render.refPaths?.length) return 0;
  const drawings = new Set((doc.style.refs ?? []).filter((r) => r.photo !== true && !libraryLookOf(r)).map((r) => r.path));
  return page.render.refPaths.filter((p) => drawings.has(p)).length;
};
