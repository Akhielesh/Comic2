// The Page design sheet's model (LAY-4; docs/features/page-compositions.md § Page designs): which designs the sheet
// lists (seven, or four big ones for young voices), what each card says to a screen reader, the comic each card's
// mini-page is drawn from, and the ops a tap or a tweak sends. Pure: the sheet renders it and sends the ops through
// studio.patch (one Undo each).
//
//   • A card sets the design as the catalog has it (the person's tweaks belong to the design they were made on);
//     Classic clears it (the pages as drawn, exactly as before designs).
//   • A design pairs its Type with a balloon lettering look (TYPE_PRESET). When a pick or a Type tweak changes the
//     Type, the lettering look follows in the same batch, so one Undo puts both back. Only for words lettered over the
//     art; the person's own lettering tweaks are kept.
//   • The Words row is offered only where the words can leave the art (not lettered into the picture).

import { emptyRender, type ComicDoc, type DesignFolio, type DesignFrames, type DesignHead, type DesignType, type DesignWords, type Page, type PageDesign, type PageDesignId, type PaperId, type LayoutFamilyId, type LayoutVariety, type OriginalDesignId } from '../../../shared/comic/doc';
import {
  DESIGNS,
  designEntry,
  designOf,
  designWith,
  KIDS_DESIGN_IDS,
  PAPER_LABEL,
  TYPE_LABEL,
  wordsCanMove,
  type ResolvedDesign
} from '../../../shared/comic/composition/designs';
import type { DocOp } from '../../../shared/comic/ops';
import { currentDesignId, designPhrase, designPickOps, folioShown, folioSwitchOps, pairedLettering, withDesign } from '../../../shared/comic/composition/designPick';
import { isLibraryDesign, LIBRARY_DESIGN_IDS, ORIGINAL_DESIGNS } from '../../../shared/comic/composition/originalDesigns';
import { familyAllowed } from '../../../shared/comic/composition/change';

// The pick logic is shared with the Director and the draft (LAY-5): one batch of ops wherever a design is picked.
export { currentDesignId, designPhrase, designPickOps, withDesign };

/** The page the cards show: the person's own page 1 (an empty page when the book has none yet). */
export const previewPageOf = (doc: ComicDoc): Page =>
  doc.pages.find((p) => p.n === 1) ??
  doc.pages[0] ??
  ({ id: 'pg_preview', n: 1, summary: '', layout: '', panels: [], render: emptyRender(), balloons: [] } as unknown as Page);

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** Where the words go, said in full (the rows' short labels read as "under" what). */
const SPOKEN_WORDS: Readonly<Record<Exclude<DesignWords, 'balloons'>, string>> = {
  tagged_strips: 'each line under the art with its speaker named',
  prose_under: 'story text under the art',
  captions_under: 'captions under the art'
};

/** What a screen reader hears for a design: "Story text under, cream paper, book type, story text under the art". */
export function spokenDesign(doc: ComicDoc, design: PageDesign | null, opts: { kids?: boolean; current?: boolean } = {}): string {
  const d = designOf(withDesign(doc, design));
  const now = opts.current ? ', on the pages now' : '';
  if (!d) return `${designEntry('classic').label}, the pages as drawn${now}`;
  if (opts.kids) return `${d.label}. ${d.summary.replace(/\.$/, '')}${now}`;
  const words = d.words !== 'balloons' ? `, ${SPOKEN_WORDS[d.words]}` : '';
  return `${d.label}, ${lower(PAPER_LABEL[d.paper])} paper, ${lower(TYPE_LABEL[d.type])} type${words}${now}`;
}

export interface DesignChoice {
  id: PageDesignId;
  label: string;
  summary: string;
  spoken: string;
  current: boolean;
  /** The stored design the card stands for (the pages' own, tweaks and all, on the current card). */
  design: PageDesign | null;
}

/** The "From the Library" row (LAY-5): the nine Originals' captured designs, "As in <title>", for every voice. */
export function libraryChoices(doc: ComicDoc, kids: boolean): DesignChoice[] {
  const now = currentDesignId(doc);
  return LIBRARY_DESIGN_IDS.map((id) => {
    const entry = designEntry(id);
    const current = id === now;
    const design = current ? (doc.pageDesign ?? null) : designWith(id);
    return { id, label: entry.label, summary: entry.summary, current, design, spoken: spokenDesign(doc, design, { kids, current }) };
  });
}

/** "Use its layouts too" after an Original's design (LAY-5): its layout family and variety, when the book can take
 *  that family and does not already wear it (a handmade book or a webtoon never gets here: it has no design). Only with
 *  composed pages on (`layoutsOn`): off, a book that kept its design may still open the sheet, and the server refuses
 *  every new layout, so the button would be a dead one. */
export function libraryLayoutsOffer(doc: ComicDoc, kids: boolean, layoutsOn: boolean): { id: OriginalDesignId; family: LayoutFamilyId; variety: LayoutVariety; title: string } | undefined {
  if (!layoutsOn) return undefined;
  const id = currentDesignId(doc);
  if (!isLibraryDesign(id)) return undefined;
  const o = ORIGINAL_DESIGNS[id];
  if (doc.format?.layoutFamily === o.family && (doc.format?.layoutVariety ?? 'varied') === o.variety) return undefined;
  if (!familyAllowed(o.family, kids, doc.format?.kind)) return undefined;
  return { id, family: o.family, variety: o.variety, title: o.title };
}

/** The page design row of the layout card in chat (LAY-5, set_page_design): page 1 before and after, and their names
 *  ("As in Hat Shop", "Studio"; Classic for the pages as drawn). Undefined when the change left the design alone. */
export function designChangeRow(doc: ComicDoc, card: { design?: { before: PageDesign | null; after: PageDesign | null } }): { before: { label: string; doc: ComicDoc }; after: { label: string; doc: ComicDoc } } | undefined {
  const d = card.design;
  if (!d) return undefined;
  const side = (design: PageDesign | null) => ({ label: designEntry(design?.id ?? 'classic').label, doc: withDesign(doc, design) });
  return { before: side(d.before), after: side(d.after) };
}

/** The cards, in the catalog's order (young voices: Picture book, Studio, Classic and Poster, big). */
export function designChoices(doc: ComicDoc, kids: boolean): DesignChoice[] {
  const now = currentDesignId(doc);
  const ids = kids ? KIDS_DESIGN_IDS : DESIGNS.map((d) => d.id);
  return ids.map((id) => {
    const entry = designEntry(id);
    const current = id === now;
    const design = current ? (now === 'classic' ? null : (doc.pageDesign ?? null)) : id === 'classic' ? null : designWith(id);
    return { id, label: entry.label, summary: entry.summary, current, design, spoken: spokenDesign(doc, design, { kids, current }) };
  });
}

/** The Paper row's choice that stands for an Original's own paper: the tone measured from the book (LAY-5). */
export const OWN_PAPER = 'own';
export type DesignTweaks = {
  /** A swatch, or OWN_PAPER while an Original's measured tone is on the pages. */
  paper: PaperId | typeof OWN_PAPER;
  grain: boolean;
  words: DesignWords;
  type: DesignType;
  frames: DesignFrames;
  folio: DesignFolio;
  head: DesignHead;
};
export type TweakKey = keyof DesignTweaks;

/** The rows' values: the design as drawn (the person's tweaks, else the design's own, frames led by the drawings). An
 *  Original's measured paper tone reads as its own choice, so every swatch (its nearest one too) replaces it. */
export const tweaksOf = (d: ResolvedDesign): DesignTweaks => ({ paper: d.tone ? OWN_PAPER : d.paper, grain: d.grain, words: d.words, type: d.type, frames: d.frames, folio: d.folio, head: d.head });

/** Whether the design on the pages has a paper of its own to go back to (an Original's measured tone). */
export const ownPaperOf = (d: ResolvedDesign): string | undefined => designEntry(d.stored.id).tone;

/** A tweak row changed: the design with that one setting (a Type change brings its lettering along). */
export function designTweakOps<K extends TweakKey>(doc: ComicDoc, key: K, value: DesignTweaks[K]): DocOp[] {
  const d = designOf(doc);
  if (!d || (key === 'folio' ? folioShown(doc) : tweaksOf(d)[key]) === value) return [];
  if (key === 'folio' && doc.book?.pageNumbers !== undefined) {
    // The book has its own page-number switch: "None" is that switch, and the design keeps the place for when they come
    // back on; a place switches them on there.
    const place = value === 'none' || d.folio === value ? [] : [{ op: 'page_design' as const, design: designWith(d.stored.id, { ...d.stored, folio: value as DesignFolio }) }];
    return [...place, ...folioSwitchOps(doc, value as DesignFolio)];
  }
  if (key === 'words' && !wordsCanMove(doc)) return [];
  const { id, ...stored } = d.stored;
  if (key === 'paper' && value === OWN_PAPER) {
    // Back to the book's own paper: the swatch is dropped (only an Original has one to go back to).
    if (!ownPaperOf(d)) return [];
    const { paper: _swatch, ...rest } = stored;
    const design = designWith(id, rest);
    return JSON.stringify(design) === JSON.stringify(d.stored) ? [] : [{ op: 'page_design', design }];
  }
  const design = designWith(id, { ...stored, [key]: value });
  // The design's own frame look, picked while the drawings lead with another: kept as the person's pick.
  if (key === 'frames' && design.frames === undefined && d.frames !== value) design.frames = value as DesignFrames;
  if (JSON.stringify(design) === JSON.stringify(d.stored)) return [];
  return [{ op: 'page_design', design }, ...(key === 'type' ? pairedLettering(doc, d.type, value as DesignType) : [])];
}
