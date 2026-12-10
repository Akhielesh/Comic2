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

import { BASE_LETTERING_PRESET_IDS, type LetteringPresetId } from '../../../shared/comic/lettering/style';
import { emptyRender, letterStyleOf, type ComicDoc, type DesignFolio, type DesignFrames, type DesignHead, type DesignType, type DesignWords, type Page, type PageDesign, type PageDesignId, type PaperId } from '../../../shared/comic/doc';
import {
  DESIGNS,
  designEntry,
  designOf,
  designWith,
  KIDS_DESIGN_IDS,
  PAPER_LABEL,
  TYPE_LABEL,
  TYPE_PRESET,
  wordsCanMove,
  type ResolvedDesign
} from '../../../shared/comic/composition/designs';
import type { DocOp } from '../../../shared/comic/ops';

/** The design the pages wear now ('classic' when none). */
export const currentDesignId = (doc: ComicDoc): PageDesignId => designOf(doc)?.id ?? 'classic';

/** The Type the pages are lettered with now (Comic without a design). */
const typeOf = (doc: ComicDoc): DesignType => designOf(doc)?.type ?? 'comic';

/** The comic as it would look in this stored design (null: Classic, the pages as drawn). */
export const withDesign = (doc: ComicDoc, design: PageDesign | null): ComicDoc => {
  if (design) return { ...doc, pageDesign: design };
  if (doc.pageDesign === undefined) return doc;
  const next = { ...doc };
  delete next.pageDesign;
  return next;
};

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

const letteringOp = (doc: ComicDoc, presetId: LetteringPresetId): DocOp[] =>
  letterStyleOf(doc).presetId === presetId ? [] : [{ op: 'letter_style', patch: { presetId, keepOverrides: true, auto: null } }];

/** The lettering look a Type change brings along (same batch, one Undo), or nothing. */
const pairedLettering = (doc: ComicDoc, from: DesignType, to: DesignType): DocOp[] => {
  if (from === to || doc.format?.lettering !== 'overlay') return [];
  return letteringOp(doc, TYPE_PRESET[to]);
};

/** A base lettering look the comic wears now (a Pro or unknown look is not put back by Classic: it is never swapped). */
const baseLookOf = (doc: ComicDoc): LetteringPresetId | undefined => {
  const id = letterStyleOf(doc).presetId;
  return (BASE_LETTERING_PRESET_IDS as readonly string[]).includes(id) ? id : undefined;
};

/** A tapped card: the design as the catalog has it (Classic clears it), and the lettering its Type pairs with. The
 *  first design remembers the comic's own lettering look (manga, noir…), so Classic puts that back rather than the
 *  comic default; a look the person changed since (not the paired one any more) is theirs and stays. */
export function designPickOps(doc: ComicDoc, id: PageDesignId): DocOp[] {
  if (id === currentDesignId(doc)) return [];
  // Remembered only when it is not the comic default (Classic's own pairing brings that back anyway).
  const own = baseLookOf(doc);
  const before = doc.pageDesign ? doc.pageDesign.letteringBefore : own !== TYPE_PRESET.comic ? own : undefined;
  if (id === 'classic') {
    const from = typeOf(doc);
    const back =
      before && doc.format?.lettering === 'overlay'
        ? letterStyleOf(doc).presetId === TYPE_PRESET[from]
          ? letteringOp(doc, before)
          : []
        : pairedLettering(doc, from, 'comic');
    return [{ op: 'page_design', design: null }, ...back];
  }
  const design = designWith(id, before ? { letteringBefore: before } : {});
  return [{ op: 'page_design', design }, ...pairedLettering(doc, typeOf(doc), typeOf(withDesign(doc, design)))];
}

export type DesignTweaks = {
  paper: PaperId;
  grain: boolean;
  words: DesignWords;
  type: DesignType;
  frames: DesignFrames;
  folio: DesignFolio;
  head: DesignHead;
};
export type TweakKey = keyof DesignTweaks;

/** The rows' values: the design as drawn (the person's tweaks, else the design's own, frames led by the drawings). */
export const tweaksOf = (d: ResolvedDesign): DesignTweaks => ({ paper: d.paper, grain: d.grain, words: d.words, type: d.type, frames: d.frames, folio: d.folio, head: d.head });

/** A tweak row changed: the design with that one setting (a Type change brings its lettering along). */
export function designTweakOps<K extends TweakKey>(doc: ComicDoc, key: K, value: DesignTweaks[K]): DocOp[] {
  const d = designOf(doc);
  if (!d || d[key] === value) return [];
  if (key === 'words' && !wordsCanMove(doc)) return [];
  const { id, ...stored } = d.stored;
  const design = designWith(id, { ...stored, [key]: value });
  // The design's own frame look, picked while the drawings lead with another: kept as the person's pick.
  if (key === 'frames' && design.frames === undefined && d.frames !== value) design.frames = value as DesignFrames;
  if (JSON.stringify(design) === JSON.stringify(d.stored)) return [];
  return [{ op: 'page_design', design }, ...(key === 'type' ? pairedLettering(doc, d.type, value as DesignType) : [])];
}
