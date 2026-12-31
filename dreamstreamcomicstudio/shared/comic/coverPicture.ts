// What goes with a cover's picture when another takes its place and when it comes back. Pure.
//
// A painted cover carries its title in the art; one cut from a page (or drawn textless) has none, so the title is laid
// over it. The comic holds one setting for that (cover.lettering), so each picture remembers how it was shown when it
// left (RenderVersion.shown) and brings that along when it comes back: never two titles, never none.

import { archiveOf, coverSpecHash, type ArchivedVersion, type ComicDoc, type Cover, type CoverShown, type RenderVersion } from './doc.js';
import { normalizeCoverSource } from './release/card.js';
import { canServeToOwner } from './safety.js';

type Version = Pick<RenderVersion, 'path' | 'origin' | 'parentPath' | 'aspect'>;

/** Every picture the cover has: the one it shows, its versions and the archived ones. */
const coverPictures = (doc: ComicDoc): Version[] => {
  const r = doc.cover.render;
  return [...(r.asset ? [{ path: r.asset.path, origin: r.origin, parentPath: r.parentPath, aspect: r.aspect }] : []), ...(r.history ?? []), ...archiveOf(doc).filter((v) => v.targetKey === 'cover')];
};

/**
 * Whether this picture of the cover (default: the one it shows) was cut from a page, or edited or fitted from such a cut.
 * A cut starts from a page's drawing, which is no version of the cover, except where that very page picture was the cover
 * before (origin 'adopted'); a fit starts from a cover, and says its shape.
 */
export const isCoverCut = (doc: ComicDoc, path = doc.cover?.render?.asset?.path): boolean => {
  const pictures = path ? coverPictures(doc) : [];
  let at = pictures.find((v) => v.path === path);
  for (let i = 0; at && i < 40; i += 1) {
    const from: Version | undefined = at.parentPath ? pictures.find((v) => v.path === at!.parentPath) : undefined;
    if (!from) return at.origin === 'derived' && !!at.parentPath;
    if (at.origin === 'derived' && from.origin === 'adopted' && !at.aspect) return true;
    at = from;
  }
  return false;
};

/** How the comic shows the cover's picture now: what the picture keeps when another takes its place. */
export const coverShownNow = ({ cover }: Pick<ComicDoc, 'cover'>): CoverShown => ({
  ...(cover.lettering ? { lettering: cover.lettering } : {}),
  ...(cover.readerAlt ? { alt: cover.readerAlt } : {}),
  ...(cover.render.kept ? { kept: true as const } : {})
});

/**
 * How a picture that comes back was shown: its own record, else a cut's, else what the cut that replaced it recorded,
 * else (saved before versions had one) the title setting it was drawn with, when the comic still says what it said then.
 */
const shownOf = (before: ComicDoc, version: RenderVersion | ArchivedVersion): CoverShown | undefined => {
  if (version.shown) return version.shown;
  if (isCoverCut(before, version.path)) return { lettering: 'overlay' };
  const prev = before.cover.source?.prev;
  if (prev?.path === version.path) return { ...(prev.lettering ? { lettering: prev.lettering } : {}), ...(prev.readerAlt ? { alt: prev.readerAlt } : {}) };
  const other = before.cover.lettering === 'overlay' ? 'in_art' : 'overlay';
  if (!version.specHash || coverSpecHash({ ...before, cover: { ...before.cover, lettering: other } }) !== version.specHash) return undefined;
  return { lettering: other, ...(before.cover.readerAlt ? { alt: before.cover.readerAlt } : {}) };
};

/**
 * The cover with the title and the description of the picture that came back (`cover` already shows it). One that fits
 * the comic as it is (`fits`) fits its title setting too, so only the description comes with it.
 */
export const withCoverShown = (before: ComicDoc, cover: Cover, version: RenderVersion | ArchivedVersion, fits: boolean): Cover => {
  const shown = fits ? version.shown : shownOf(before, version);
  if (!shown || before.handmade) return cover;
  const next: Cover = { ...cover };
  // As it was, also when the comic never said: a published comic put back as it was has not changed.
  if (!fits && shown.lettering) next.lettering = shown.lettering;
  else if (!fits) delete next.lettering;
  if (shown.alt) next.readerAlt = shown.alt;
  else delete next.readerAlt;
  return next;
};

/**
 * What "Back to the cover you had" goes back to, while the cover shows a cut from a page: the picture it replaced, or
 * nothing when there was none. `held`: that picture is held back by the safety check, so there is nothing to go back to.
 * null when the cover shows something else by now, or the picture is gone.
 */
export const coverBefore = (doc: ComicDoc): { version: RenderVersion; kept: boolean } | { none: true } | { held: true } | null => {
  const source = normalizeCoverSource(doc.cover?.source);
  const shown = doc.cover?.render?.asset?.path;
  if (!source || !shown || !isCoverCut(doc)) return null;
  const others = doc.cover.render.history.filter((v) => v.path !== shown);
  const wanted = source.prev?.path;
  // A cut made before the comic recorded what it replaced goes back to the newest other version.
  if (!wanted && (source.prev?.none || !others.length)) return { none: true };
  const version = wanted ? others.find((v) => v.path === wanted) : others[0];
  if (!version) return null;
  return canServeToOwner(version) ? { version, kept: source.prev?.kept === true } : { held: true };
};
