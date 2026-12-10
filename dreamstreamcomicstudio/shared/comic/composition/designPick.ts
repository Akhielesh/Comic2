// Picking a page design (LAY-4, shared since LAY-5 so the Page design sheet, the Director's set_page_design and the
// draft's `Design:` line write the same ops): the design as the catalog has it, plus the balloon lettering look its
// Type pairs with, in one batch (one Undo puts both back).
//
//   • A pick sets the design as the catalog has it (the person's tweaks belong to the design they were made on);
//     Classic clears it (the pages as drawn, exactly as before designs).
//   • The lettering look follows the Type only for words lettered over the art; the person's own lettering tweaks are
//     kept. The first design remembers the comic's own lettering look, so Classic puts that back.

import { BASE_LETTERING_PRESET_IDS, type LetteringPresetId } from '../lettering/style.js';
import { letterStyleOf, type ComicDoc, type DesignType, type LayoutChangeCard, type PageDesign, type PageDesignId } from '../doc.js';
import type { DocOp } from '../ops.js';
import { designOf, designWith, TYPE_PRESET } from './designs.js';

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

const letteringOp = (doc: ComicDoc, presetId: LetteringPresetId): DocOp[] =>
  letterStyleOf(doc).presetId === presetId ? [] : [{ op: 'letter_style', patch: { presetId, keepOverrides: true, auto: null } }];

/** The lettering look a Type change brings along (same batch, one Undo), or nothing. */
export const pairedLettering = (doc: ComicDoc, from: DesignType, to: DesignType): DocOp[] => {
  if (from === to || doc.format?.lettering !== 'overlay') return [];
  return letteringOp(doc, TYPE_PRESET[to]);
};

/** A base lettering look the comic wears now (a Pro or unknown look is not put back by Classic: it is never swapped). */
const baseLookOf = (doc: ComicDoc): LetteringPresetId | undefined => {
  const id = letterStyleOf(doc).presetId;
  return (BASE_LETTERING_PRESET_IDS as readonly string[]).includes(id) ? id : undefined;
};

/** A tapped card (or a named design): the design as the catalog has it (Classic clears it), and the lettering its Type
 *  pairs with. The first design remembers the comic's own lettering look (manga, noir…), so Classic puts that back
 *  rather than the comic default; a look the person changed since (not the paired one any more) is theirs and stays. */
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

/** What a design change did, for the LayoutChangeCard (LAY-5): the stored design before and after (copies) and, when the
 *  pick changed it, the lettering look before and after, so the card's Undo puts both back. */
export function designChangeOf(before: ComicDoc, after: ComicDoc): NonNullable<LayoutChangeCard['design']> {
  const letterBefore = letterStyleOf(before).presetId;
  const letterAfter = letterStyleOf(after).presetId;
  return {
    before: before.pageDesign ? { ...before.pageDesign } : null,
    after: after.pageDesign ? { ...after.pageDesign } : null,
    ...(letterBefore !== letterAfter ? { letterBefore, letterAfter } : {})
  };
}
