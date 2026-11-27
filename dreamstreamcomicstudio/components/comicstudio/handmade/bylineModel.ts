// The artist's name on a handmade book's cover, as the by-line card and the share sheet say it (pure, tested): how shared
// copies show the cover right now (publicCover.ts publicCoverState), in one sentence and one status word, the box over
// the name and where it came from, and what the preview shows (the server's masked copy once it is made for the box as
// it is; until then the same paper drawn live over the cover).

import type { ComicDoc } from '../../../shared/comic/doc';
import { isHandmadeCover } from '../../../shared/comic/handmade/book';
import { bylineBoxOf, bylineBoxSource, maskedBoxOf, maskPlanOf, publicCoverState, type PublicCoverState } from '../../../shared/comic/handmade/publicCover';
import type { Box1000, PaperSpec } from '../../../shared/comic/handmade/types';

export type BylineTone = 'hidden' | 'shown' | 'needs' | 'working';

export interface BylineView {
  state: PublicCoverState;
  /** Shared copies hide the artist's name (the switch). */
  hide: boolean;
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
  const box = bylineBoxOf(book);
  const source = bylineBoxSource(book);
  const found = book.cover?.photoId === book.coverPhotoId ? book.cover?.byline?.box : undefined;
  const plan = maskPlanOf(doc);
  const masked = plan && plan.photo.publicFlat && plan.photo.publicFlatKey === plan.key ? plan.photo.publicFlat.path : undefined;
  const hide = book.share.hideByline;
  const out: BylineView = {
    state,
    hide,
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
  if (!hide) return { ...out, sentence: 'Shared copies show the cover as it is, with the artist’s name on it.', status: 'Shown on shared copies', tone: 'shown' };
  if (!box) return { ...out, sentence: 'We didn’t find a name on the cover. If there is one, draw a box over it.', status: 'Not hidden yet', tone: 'needs' };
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

/** The box a family starts from when they draw one: the bottom of the cover, where a by-line usually is. */
export const DEFAULT_BYLINE_BOX: Box1000 = [250, 860, 500, 90];
