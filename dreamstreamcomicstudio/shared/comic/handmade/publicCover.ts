// What shared and public copies show as a handmade book's cover (product spec §4.12, §9 rule 6). Pure, no pixels.
//
// The child's cover is the comic's cover as it is, and at the bottom of it the child wrote their name. Every copy that
// leaves the private lane (the snapshot the public reader reads, the link's preview card, the publish gate's cover
// check) takes its cover from publicCoverOf(doc): the cover with the by-line box filled with the notebook's own paper
// (the cover photo's `publicFlat`) while "Hide the artist's name on the cover" is on and the cover is the child's;
// otherwise the cover as it is. When the masked copy is wanted but is not made for the cover, the box and the paper as
// they are now, nothing goes out: the cover is withheld (never the plain cover by mistake).
//
// The box is the family's own (drawn or adjusted, for the photo that is the cover) or else the one the cover's reading
// found. The masked copy is made on the server (server/src/comic/handmade/flatten.ts makePublicFlat) for maskKeyOf
// (the cover image, the box, the paper), so a moved box or a new cover image makes it out of date at once.

import type { AssetRef, ComicDoc } from '../doc.js';
import { isHandmadeCover } from './book.js';
import { hash16 } from './reading.js';
import type { Box1000, HandmadeBook, HandmadePhoto, PaperSpec } from './types.js';

/** How far the paper reaches past the box, per mille of the page on each side (a pen stroke's width and a little). The
 *  server's mask (mask.ts) and the studio's live preview use the same reach. */
export const MASK_PAD = 12;

/** The box as it is filled: grown by MASK_PAD on each side (per mille, may reach past the page; the fill is clipped). */
export const maskedBoxOf = (box: Box1000): Box1000 => [box[0] - MASK_PAD, box[1] - MASK_PAD, box[2] + 2 * MASK_PAD, box[3] + 2 * MASK_PAD];

/** The box over the artist's name on the cover now: the family's (drawn on this cover photo), else the reading's. */
export const bylineBoxOf = (book: HandmadeBook | undefined): Box1000 | undefined => {
  if (!book) return undefined;
  const cover = book.coverPhotoId;
  if (book.share.box && book.share.boxFor && book.share.boxFor === cover) return book.share.box;
  const found = book.cover?.byline?.box;
  return found && book.cover?.photoId === cover ? found : undefined;
};

/** Where the box came from: the family drew it, the reading found it, or there is none. */
export const bylineBoxSource = (book: HandmadeBook | undefined): 'family' | 'found' | 'none' => {
  if (!book) return 'none';
  if (book.share.box && book.share.boxFor === book.coverPhotoId) return 'family';
  return bylineBoxOf(book) ? 'found' : 'none';
};

/** The key a masked cover is made for: the cover image, the box and the paper it is filled with. */
export const maskKeyOf = (cover: Pick<AssetRef, 'path'>, box: Box1000, paper: PaperSpec | undefined): string =>
  hash16(JSON.stringify(['mask1', cover.path, box, paper ?? null]));

export type PublicCoverState =
  /** No cover art at all. */
  | 'none'
  /** Not the child's cover (any other comic, or a cover drawn by the studio): it goes out as it is. */
  | 'plain'
  /** The child's cover with the artist's name hidden: the masked copy is made and current. */
  | 'masked'
  /** The family chose to show the name: the child's cover goes out as it is. */
  | 'shown'
  /** The name is to be hidden and there is a box, but the masked copy is not made for it yet (the cover waits). */
  | 'pending'
  /** The name is to be hidden but there is no box over it: the cover is left out of shared copies until there is. */
  | 'no_box';

/** What the masked cover has to be made from now, or null when no masked copy is wanted (the name shown, or no box). */
export interface MaskPlan {
  photo: HandmadePhoto;
  /** The cover image the copy is made from (the comic's cover as it is now). */
  cover: AssetRef;
  box: Box1000;
  key: string;
}

export const maskPlanOf = (doc: Pick<ComicDoc, 'handmade' | 'cover'>): MaskPlan | null => {
  const book = doc.handmade;
  const cover = doc.cover?.render?.asset;
  if (!book || !cover?.path || !book.share.hideByline || !isHandmadeCover(doc)) return null;
  // A copy already masked (a doc as readers get it) needs nothing more.
  if (book.photos.some((p) => p.publicFlat?.path === cover.path)) return null;
  const photo = book.photos.find((p) => p.id === book.coverPhotoId);
  const box = bylineBoxOf(book);
  if (!photo || !box) return null;
  return { photo, cover, box, key: maskKeyOf(cover, box, book.paper) };
};

/** How shared copies show the cover right now (the share sheet, the by-line card and the readiness say it in words). */
export const publicCoverState = (doc: Pick<ComicDoc, 'handmade' | 'cover'>): PublicCoverState => {
  const cover = doc.cover?.render?.asset;
  if (!cover?.path) return 'none';
  const book = doc.handmade;
  if (!book || !isHandmadeCover(doc)) return 'plain';
  if (book.photos.some((p) => p.publicFlat?.path === cover.path)) return 'masked';
  if (!book.share.hideByline) return 'shown';
  const plan = maskPlanOf(doc);
  if (!plan) return 'no_box';
  return plan.photo.publicFlat && plan.photo.publicFlatKey === plan.key ? 'masked' : 'pending';
};

/**
 * The cover every shared copy takes: the masked copy while the name is hidden, the cover as it is otherwise, and
 * undefined when the masked copy is wanted but not current (withheld: no plain cover ever goes out in its place).
 */
export const publicCoverOf = (doc: Pick<ComicDoc, 'handmade' | 'cover'>): AssetRef | undefined => {
  const cover = doc.cover?.render?.asset;
  const state = publicCoverState(doc);
  if (state === 'plain' || state === 'shown') return cover;
  if (state !== 'masked') return undefined;
  const book = doc.handmade!;
  const already = book.photos.find((p) => p.publicFlat?.path === cover!.path);
  if (already) return cover;
  return maskPlanOf(doc)!.photo.publicFlat;
};

/**
 * The doc as readers get it: its cover render pointed at publicCoverOf (the masked copy), or with no cover art when the
 * cover is withheld. Never committed; the publication path reads it so everything after it sees one cover.
 */
export const withPublicCover = <D extends Pick<ComicDoc, 'handmade' | 'cover'>>(doc: D): D => {
  const live = doc.cover?.render?.asset;
  if (!live) return doc;
  const out = publicCoverOf(doc);
  if (out?.path === live.path) return doc;
  if (out) return { ...doc, cover: { ...doc.cover, render: { ...doc.cover.render, asset: out } } };
  return { ...doc, cover: { ...doc.cover, render: { status: 'none', history: [] } } };
};
