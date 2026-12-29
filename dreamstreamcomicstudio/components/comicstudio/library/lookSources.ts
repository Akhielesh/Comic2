// The pictures of a look (stylepick SC-1): the one place a look's static files are named. LookArt paints from here,
// and so does LibraryImage when a look's library preview (style.<id>) is missing or fails, so every surface shows the
// same art for a look, at once, with no library index and no call to the backend.
//
// Two places name files: the six Paper Boat looks (sampleArt.ts: a scene, and the same two pages drawn in each look),
// and LOOK_FILES (lookFiles.ts), the list to extend when another look gets a drawing. A look in neither has no picture
// here, and the surfaces show its colours and words instead. Each picture carries its file's pixel size, so the img
// reserves the file's own aspect before it arrives. Pure: no React, no fetch, no index.

import { stylePreviewId } from '../../../shared/comic/library';
import { LOOK_FILES, LOOK_ROOT, lookFileUrl, type LookFileEntry } from './lookFiles';
import { SAMPLE_THUMB_SIZE, isSampleLook, samplePageSize, samplePageUrl, sampleThumbnailUrl } from './sampleArt';

/** A file's size in pixels. */
export interface LookSize {
  width: number;
  height: number;
}

/** One picture at two widths. The same file at both widths means there is no larger copy. */
export interface LookPicture {
  w320: string;
  w640: string;
  /** The part a crop keeps (CSS object-position). */
  focus?: string;
  /** The picture's pixel size (both widths share its aspect); absent when the source does not say. */
  size?: LookSize;
}

export interface LookSources {
  /** The look drawn as a scene: what a tile shows. */
  scene?: LookPicture;
  /** A character portrait in the look (none bundled yet). */
  cast?: LookPicture;
  /** The look's whole sample page or drawing, small and large: what a gallery card shows. */
  card?: LookPicture;
  /** Full sample pages, largest pictures first. */
  pages: string[];
  /** The pixel size the look's sample pages share; absent when the source does not say. */
  pageSize?: LookSize;
}

export type LookArtSize = 'tile' | 'large' | 'card';

/** The file a size paints, with its pixel size when the source names it. */
export interface LookFile {
  src: string;
  size?: LookSize;
  /** A card's two copies, for the browser to choose from. */
  srcSet?: string;
  focus?: string;
}

/** The static pictures of one look (empty when it has none yet). `files`: a test seam for the list to extend. */
export function lookSourcesOf(presetId: string, files: Readonly<Record<string, LookFileEntry>> = LOOK_FILES): LookSources {
  const own = Object.prototype.hasOwnProperty.call(files, presetId) ? files[presetId] : undefined;
  if (own) {
    const { focus, width, height } = own;
    const picture: LookPicture = { w320: lookFileUrl(presetId, 480), w640: lookFileUrl(presetId, 960), size: { width, height }, ...(focus ? { focus } : {}) };
    return { scene: picture, card: picture, pages: [picture.w640], pageSize: { width, height } };
  }
  if (!isSampleLook(presetId)) return { pages: [] };
  const thumb = sampleThumbnailUrl(presetId);
  return {
    scene: { w320: thumb, w640: thumb, size: { ...SAMPLE_THUMB_SIZE } },
    card: { w320: `${LOOK_ROOT}/${presetId}-480.webp`, w640: samplePageUrl(presetId, 1), size: samplePageSize(presetId) },
    pages: [samplePageUrl(presetId, 1), samplePageUrl(presetId, 2)],
    pageSize: samplePageSize(presetId)
  };
}

/** Whether a real drawing of this look is bundled. */
export const hasLookArt = (presetId: string): boolean => !!lookSourcesOf(presetId).card;

/**
 * The file a size paints. A card reads the whole sample at both widths. A tile reads the scene at 320; large reads the
 * scene at 640, or the first sample page when the scene has no larger copy (or no scene exists) and the page is then the
 * only large picture.
 */
export function lookFileOf(sources: LookSources, size: LookArtSize): LookFile | undefined {
  const { scene, card, pages, pageSize } = sources;
  const focus = (size === 'card' ? card : scene)?.focus;
  const of = (src: string | undefined, at: LookSize | undefined): LookFile | undefined => (src ? { src, ...(at ? { size: at } : {}), ...(focus ? { focus } : {}) } : undefined);
  if (size === 'card') {
    const file = of(card?.w320, card?.size);
    return file && card?.size ? { ...file, srcSet: `${card.w320} 480w, ${card.w640} ${card.size.width}w` } : file;
  }
  if (size === 'tile') return of(scene?.w320, scene?.size);
  if (scene && scene.w640 !== scene.w320) return of(scene.w640, scene.size);
  if (pages[0]) return of(pages[0], pageSize);
  return of(scene?.w640, scene?.size);
}

/** The URL a size paints (lookFileOf without the size). */
export function lookPictureOf(sources: LookSources, size: LookArtSize): string | undefined {
  return lookFileOf(sources, size)?.src;
}

/** The look a library preview id names: "style.<presetId>" gives the preset id; any other id (a cast bust too) none. */
export function lookIdOfPreview(libraryId: string): string | undefined {
  const prefix = stylePreviewId('');
  if (!libraryId.startsWith(prefix)) return undefined;
  const id = libraryId.slice(prefix.length);
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) && stylePreviewId(id) === libraryId ? id : undefined;
}
