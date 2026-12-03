// The artist's name on a handmade book's cover, as the by-line card and the share sheet say it (pure, tested): how shared
// copies show the cover right now (publicCover.ts publicCoverState), in one sentence and one status word, the box over
// the name and where it came from, and what the preview shows (the server's masked copy once it is made for the box as
// it is; until then the same paper drawn live over the cover).

import type { ComicDoc } from '../../../shared/comic/doc';
import { isHandmadeCover } from '../../../shared/comic/handmade/book';
import { bylineBoxOf, bylineBoxSource, foundBoxOf, hidesByline, maskedBoxOf, maskPlanOf, orphanCover, planIsMade, publicCoverState, saidNoName, type PublicCoverState } from '../../../shared/comic/handmade/publicCover';
import type { NamesCheck } from '../../../shared/comic/handmade/privacy';
import type { Box1000, PaperSpec } from '../../../shared/comic/handmade/types';

export type BylineTone = 'hidden' | 'shown' | 'needs' | 'working';

export interface BylineView {
  state: PublicCoverState;
  /** Shared copies hide the artist's name (the switch). */
  hide: boolean;
  /** The family said this cover has no name on it ("There's no name"). */
  noName: boolean;
  /** The cover photo (the one "There's no name" answers for). */
  coverPhotoId?: string;
  /** The box over the name now, and where it came from. */
  box?: Box1000;
  source: 'family' | 'found' | 'none';
  /** The box the cover's reading found (Use the found box). */
  foundBox?: Box1000;
  /** The cover as it is (the comic's cover image), and its shape (width / height). */
  coverPath: string;
  aspect: number;
  /** The server's masked copy, when it is made for the box as it is now. */
  maskedPath?: string;
  /** The notebook's paper, for the live preview. */
  paper?: PaperSpec;
  sentence: string;
  status: string;
  tone: BylineTone;
}

/** The by-line card's view, or null when the comic's cover is not the child's own (nothing of theirs to hide). */
export const bylineViewOf = (doc: Pick<ComicDoc, 'handmade' | 'cover'>): BylineView | null => {
  const book = doc.handmade;
  const cover = doc.cover?.render?.asset;
  if (!book || !cover?.path || !isHandmadeCover(doc)) return null;
  const state = publicCoverState(doc);
  const box = bylineBoxOf(doc);
  const source = bylineBoxSource(doc);
  const found = foundBoxOf(doc);
  const plan = maskPlanOf(doc);
  const masked = plan && planIsMade(plan) ? plan.holder.publicFlat!.path : undefined;
  const hide = hidesByline(book);
  const noName = saidNoName(book);
  const out: BylineView = {
    state,
    hide,
    noName,
    ...(book.coverPhotoId ? { coverPhotoId: book.coverPhotoId } : {}),
    source,
    coverPath: cover.path,
    aspect: cover.w && cover.h ? cover.w / cover.h : 3 / 4,
    ...(box ? { box } : {}),
    ...(found ? { foundBox: found } : {}),
    ...(masked ? { maskedPath: masked } : {}),
    ...(book.paper ? { paper: book.paper } : {}),
    sentence: '',
    status: '',
    tone: 'hidden'
  };
  if (noName) return { ...out, sentence: 'You said there’s no name on this cover. Shared copies show it as it is.', status: 'No name on the cover', tone: 'shown' };
  if (!hide) return { ...out, sentence: 'Shared copies show the cover as it is, with the artist’s name on it.', status: 'Shown on shared copies', tone: 'shown' };
  if (!box) {
    // A box that was for the cover as it was (turned, re-cropped, or another version of it since): drawn again.
    // A cover whose photo left the book keeps no box the reading found on that photo: the family draws it.
    const sentence = orphanCover(doc)
      ? 'The cover’s photo left the book, so draw a box over the artist’s name on the cover. Shared copies leave the cover out until then.'
      : book.share.box || (book.cover?.byline && book.cover.photoId === book.coverPhotoId)
        ? 'The cover changed since the name was boxed. Draw the box over the name again; shared copies leave the cover out until then.'
        : 'We didn’t find a name on the cover. If there is one, draw a box over it.';
    return { ...out, sentence, status: 'Not hidden yet', tone: 'needs' };
  }
  const sentence = 'The name at the bottom of the cover is the artist’s. Shared copies hide it.';
  return state === 'masked' ? { ...out, sentence, status: 'Hidden on shared copies', tone: 'hidden' } : { ...out, sentence, status: 'Hiding it on shared copies…', tone: 'working' };
};

/** Where the paper goes on the preview (per mille of the cover, the server's reach), clipped to the page. */
export const previewPatchOf = (box: Box1000): { x: number; y: number; w: number; h: number } => {
  const [x, y, w, h] = maskedBoxOf(box);
  const x0 = Math.max(0, x);
  const y0 = Math.max(0, y);
  return { x: x0, y: y0, w: Math.min(1000, x + w) - x0, h: Math.min(1000, y + h) - y0 };
};

/** The ruled lines (per mille of the page height) that cross a patch, laid in the page's own coordinates. */
export const previewRulesOf = (paper: PaperSpec | undefined, patch: { y: number; h: number }): number[] => {
  const rule = paper?.rule;
  if (!rule || rule.pitch <= 0) return [];
  const out: number[] = [];
  for (let k = 0; k < 200; k += 1) {
    const at = (rule.first + k * rule.pitch) * 1000;
    if (at > patch.y + patch.h) break;
    if (at >= patch.y) out.push(Math.round(at * 10) / 10);
  }
  return out;
};

/** What the preview says to a screen reader: the cover as shared copies show it, in the state it is in. */
export const previewAltOf = (view: Pick<BylineView, 'hide' | 'state' | 'box'>): string => {
  if (!view.hide) return 'The cover as shared copies show it';
  if (!view.box || view.state === 'no_box') return 'The cover. The artist’s name isn’t hidden yet: draw a box over it';
  return 'The cover as shared copies show it, with the artist’s name hidden';
};

/** The box a family starts from when they draw one: the bottom of the cover, where a by-line usually is. */
export const DEFAULT_BYLINE_BOX: Box1000 = [250, 860, 500, 90];

/** Why Publish waits for the family, in words (null: nothing holds it). */
export const handmadeShareHold = (byline: BylineView | null, names: NamesCheck, acknowledged: boolean): string | null => {
  if (byline?.hide && !byline.box) return 'Draw a box over the artist’s name to hide it, or choose to show the name.';
  if (names.byline.length && !acknowledged) {
    return names.byline.every((m) => m.place === 'cover_art')
      ? 'The artist’s name is in the title drawn on the cover. Make the box cover it, or share with the name in it.'
      : 'The artist’s name is in the words. Change them, or share with the name in it.';
  }
  return null;
};
