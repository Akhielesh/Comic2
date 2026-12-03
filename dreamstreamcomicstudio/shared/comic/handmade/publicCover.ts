// What shared and public copies show as a handmade book's cover (product spec §4.12, §9 rule 6). Pure, no pixels.
//
// The child's cover is the comic's cover as it is, and at the bottom of it the child wrote their name. Every copy that
// leaves the private lane (the snapshot the public reader reads, the link's preview card, the publish gate's cover
// check) takes its cover from publicCoverOf(doc): the cover with the by-line box filled with the notebook's own paper
// (the cover photo's `publicFlat`) while "Hide the artist's name on the cover" is on and the cover is the child's;
// otherwise the cover as it is. When the masked copy is wanted but is not made for the cover, the box and the paper as
// they are now, nothing goes out: the cover is withheld (never the plain cover by mistake).
//
// The box is only ever trusted for the cover image it was made on. The family's own box (drawn or adjusted) is kept with
// the cover image it was drawn on (share.boxOn); the box the cover's reading found is the cover photo's only while that
// reading is current (the photo and its corners as they were read) and the comic's cover is that photo's straight page.
// Turning the cover, fixing its corners or picking another version of it leaves no box: the cover is withheld from
// shared copies and the family is asked to draw one again (never the name masked at the old place). The masked copy is
// made on the server (server/src/comic/handmade/flatten.ts makePublicFlat) for maskKeyOf (the cover image, the box, the
// paper), so a moved box or a new cover image makes it out of date at once.
//
// "There's no name" is the family's answer for one cover photo (share.noNameFor): a different photo made the cover later
// is hidden by default again.
//
// A child's cover whose photo left the book (the cover photo removed from the bench while its straight page stays the
// comic's cover, book.ts isHandmadeCover) is hidden the same way: there is no photo to hold the box or the masked copy,
// so the box is kept with the cover image alone and the masked copy on `share` (share.publicFlat), never refused.

import type { AssetRef, ComicDoc } from '../doc.js';
import { currentFlat, isHandmadeCover, photoById, publicFlatsOf } from './book.js';
import { coverReadIsCurrent, hash16 } from './reading.js';
import type { Box1000, HandmadeBook, HandmadePhoto, PaperSpec } from './types.js';

/** How far the paper reaches past the box, per mille of the page on each side (a pen stroke's width and a little). The
 *  server's mask (mask.ts) and the studio's live preview use the same reach. */
export const MASK_PAD = 12;

/** The box as it is filled: grown by MASK_PAD on each side (per mille, may reach past the page; the fill is clipped). */
export const maskedBoxOf = (box: Box1000): Box1000 => [box[0] - MASK_PAD, box[1] - MASK_PAD, box[2] + 2 * MASK_PAD, box[3] + 2 * MASK_PAD];

type CoverDoc = Pick<ComicDoc, 'handmade' | 'cover'>;

/** Shared copies hide the artist's name: the switch, unless the family said this cover photo has no name on it. */
export const hidesByline = (book: Pick<HandmadeBook, 'share' | 'coverPhotoId'> | undefined): boolean => {
  if (!book) return false;
  const { hideByline, noNameFor } = book.share;
  if (noNameFor) return noNameFor !== book.coverPhotoId;
  return hideByline;
};

/** The family said the cover photo there is now has no name on it ("There's no name"). */
export const saidNoName = (book: Pick<HandmadeBook, 'share' | 'coverPhotoId'> | undefined): boolean => !!book?.share.noNameFor && book.share.noNameFor === book.coverPhotoId;

/**
 * The family's box, while the comic's cover is still the image it was drawn on (and the cover photo it was drawn on is
 * the cover photo; a child's cover whose photo left the book keeps the box drawn on that image, whatever photo it was).
 */
export const familyBoxOf = (doc: CoverDoc): Box1000 | undefined => {
  const book = doc.handmade;
  const path = doc.cover?.render?.asset?.path;
  const s = book?.share;
  if (!book || !s?.box || !path || s.boxOn !== path) return undefined;
  return (book.coverPhotoId ? s.boxFor === book.coverPhotoId : orphanCover(doc)) ? s.box : undefined;
};

/** The comic's cover is the child's, and no photo of the book is the cover any more (its photo left the book). */
export const orphanCover = (doc: CoverDoc): boolean => !!doc.handmade && !doc.handmade.coverPhotoId && isHandmadeCover(doc);

/** The box the cover's reading found, while that reading is current and the comic's cover is the page it was read on. */
export const foundBoxOf = (doc: CoverDoc): Box1000 | undefined => {
  const book = doc.handmade;
  const found = book?.cover?.byline?.box;
  if (!book || !found || book.cover?.photoId !== book.coverPhotoId || !coverReadIsCurrent(book)) return undefined;
  const flat = currentFlat(photoById(book, book.coverPhotoId));
  return flat && flat.path === doc.cover?.render?.asset?.path ? found : undefined;
};

/** The box over the artist's name on the cover image there is now: the family's, else the reading's (or none). */
export const bylineBoxOf = (doc: CoverDoc): Box1000 | undefined => familyBoxOf(doc) ?? foundBoxOf(doc);

/** Where the box came from: the family drew it, the reading found it, or there is none. */
export const bylineBoxSource = (doc: CoverDoc): 'family' | 'found' | 'none' => (familyBoxOf(doc) ? 'family' : foundBoxOf(doc) ? 'found' : 'none');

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

/** Where a masked copy is kept: the cover photo's own, or (a cover whose photo left the book) the book's share. */
export type MaskHolder = Pick<HandmadePhoto, 'publicFlat' | 'publicFlatKey'>;

/** What the masked cover has to be made from now, or null when no masked copy is wanted (the name shown, or no box). */
export interface MaskPlan {
  /** The cover photo that keeps the copy; absent for a child's cover whose photo left the book (share keeps it). */
  photo?: HandmadePhoto;
  /** The copy kept for the cover now (it is current when its key is `key`). */
  holder: MaskHolder;
  /** The cover image the copy is made from (the comic's cover as it is now). */
  cover: AssetRef;
  box: Box1000;
  key: string;
}

/** The masked copy is made for the cover, box and paper as they are now. */
export const planIsMade = (plan: MaskPlan): boolean => !!plan.holder.publicFlat && plan.holder.publicFlatKey === plan.key;

const alreadyMasked = (book: HandmadeBook, path: string): boolean => publicFlatsOf(book).some((a) => a.path === path);

export const maskPlanOf = (doc: CoverDoc): MaskPlan | null => {
  const book = doc.handmade;
  const cover = doc.cover?.render?.asset;
  if (!book || !cover?.path || !hidesByline(book) || !isHandmadeCover(doc)) return null;
  // A copy already masked (a doc as readers get it) needs nothing more.
  if (alreadyMasked(book, cover.path)) return null;
  const photo = book.photos.find((p) => p.id === book.coverPhotoId);
  const box = bylineBoxOf(doc);
  if (!box || (!photo && !orphanCover(doc))) return null;
  return { ...(photo ? { photo } : {}), holder: photo ?? book.share, cover, box, key: maskKeyOf(cover, box, book.paper) };
};

/** How shared copies show the cover right now (the share sheet, the by-line card and the readiness say it in words). */
export const publicCoverState = (doc: CoverDoc): PublicCoverState => {
  const cover = doc.cover?.render?.asset;
  if (!cover?.path) return 'none';
  const book = doc.handmade;
  if (!book || !isHandmadeCover(doc)) return 'plain';
  if (alreadyMasked(book, cover.path)) return 'masked';
  if (!hidesByline(book)) return 'shown';
  const plan = maskPlanOf(doc);
  if (!plan) return 'no_box';
  return planIsMade(plan) ? 'masked' : 'pending';
};

/**
 * The cover every shared copy takes: the masked copy while the name is hidden, the cover as it is otherwise, and
 * undefined when the masked copy is wanted but not current (withheld: no plain cover ever goes out in its place).
 */
export const publicCoverOf = (doc: CoverDoc): AssetRef | undefined => {
  const cover = doc.cover?.render?.asset;
  const state = publicCoverState(doc);
  if (state === 'plain' || state === 'shown') return cover;
  if (state !== 'masked') return undefined;
  if (alreadyMasked(doc.handmade!, cover!.path)) return cover;
  return maskPlanOf(doc)!.holder.publicFlat;
};

/**
 * The doc as readers get it: its cover render pointed at publicCoverOf (the masked copy), or with no cover art when the
 * cover is withheld. Never committed; the publication path reads it so everything after it sees one cover.
 */
export const withPublicCover = <D extends CoverDoc>(doc: D): D => {
  const live = doc.cover?.render?.asset;
  if (!live) return doc;
  const out = publicCoverOf(doc);
  if (out?.path === live.path) return doc;
  if (out) return { ...doc, cover: { ...doc.cover, render: { ...doc.cover.render, asset: out } } };
  return { ...doc, cover: { ...doc.cover, render: { status: 'none', history: [] } } };
};
