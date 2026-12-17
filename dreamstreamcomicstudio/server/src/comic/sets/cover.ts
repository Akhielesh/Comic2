// A collection's cover (PUB-3; docs/features/series-and-collections.md): the stories' covers laid out by software — a
// grid, a fan, a hero with a strip, or a mosaic (shared/comic/release/collection.ts mosaicRects, the same boxes the
// studio's live preview draws) — on the wrapper's paper. Free: sharp only, inside the 3-slot sharp gate, never a model.
//
// It reads ONLY the stories' covers already copied into the collection's own published folder (pub/<key>/m/…, the copies
// refresh.ts makes from each story's PUBLISHED cover), so a handmade book's masked public cover (NB-5) is what appears,
// and a story taken down or held is never drawn (its copy is removed first). The words (masthead, issue line, cover
// lines) are not drawn into the picture: readers get them live over it, in the wrapper's face. It writes the result into
// the same folder as derived art: pub/<key>/cover-<hash>.webp (960×1440) and a 480 variant. The name is fixed by the
// layout and the covers it shows, so the same cover is never drawn twice.

import crypto from 'node:crypto';
import type { AssetRef } from '../../../../shared/comic/doc.js';
import { mosaicRects, WRAPPERS } from '../../../../shared/comic/release/collection.js';
import type { MosaicLayout, SetWrapper } from '../../../../shared/comic/release/set.js';
import { withSharpSlot } from '../imageMeasure.js';
import { logger } from '../../lib/logger.js';
import type { AssetStore } from '../types.js';

export const SET_COVER_W = 960;
export const SET_COVER_H = 1440;
const SMALL_W = 480;

const sha12 = (s: string) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 12);

/** Where a composed cover lives: one name per layout, wrapper and the covers it shows. */
export const setCoverPath = (assetKey: string, layout: MosaicLayout, wrapper: SetWrapper, covers: readonly string[]): string =>
  `pub/${assetKey}/cover-${sha12(`${layout}|${wrapper}|${covers.join('|')}`)}.webp`;
/** Whether a path is a composed set cover in this folder (a refresh removes an old one when its covers change). */
export const isSetCoverPath = (assetKey: string, path: string | undefined): boolean => !!path && path.startsWith(`pub/${assetKey}/cover-`) && path.endsWith('.webp');

const fromDataUrl = (dataUrl: string): Buffer => {
  const comma = dataUrl.indexOf(',');
  return Buffer.from(comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl, 'base64');
};

type Assets = Pick<AssetStore, 'loadDataUrl' | 'putObject'>;

/**
 * Draw the cover from the copied covers (in story order) and store it with its 480 variant. Returns the stored asset, or
 * null when nothing could be drawn (no covers, or every one unreadable): the caller then uses a story's own copy. A cover
 * already in `have` is returned without drawing it again.
 */
export async function composeSetCover(
  assets: Assets,
  args: { assetKey: string; layout: MosaicLayout; wrapper: SetWrapper; covers: readonly string[]; have?: ReadonlySet<string>; now?: number }
): Promise<AssetRef | null> {
  const rects = mosaicRects(args.layout, args.covers.length);
  const covers = args.covers.slice(0, rects.length);
  if (!covers.length) return null;
  const path = setCoverPath(args.assetKey, args.layout, args.wrapper, covers);
  const small = path.replace(/\.webp$/, `_w${SMALL_W}.webp`);
  const asset: AssetRef = { path, w: SET_COVER_W, h: SET_COVER_H, source: 'derived', at: args.now ?? Date.now(), variants: [{ path: small, w: SMALL_W, h: SMALL_W * 1.5 }] };
  if (args.have?.has(path)) return asset;
  const buffers: (Buffer | null)[] = [];
  for (const p of covers) {
    try {
      buffers.push(fromDataUrl(await assets.loadDataUrl(p)));
    } catch {
      buffers.push(null);
    }
  }
  if (!buffers.some(Boolean)) return null;
  try {
    const { default: sharp } = await import('sharp');
    const paper = WRAPPERS[args.wrapper].paper;
    const layers: { input: Buffer; left: number; top: number }[] = [];
    for (const [i, r] of rects.entries()) {
      const buf = buffers[i];
      if (!buf) continue;
      const w = Math.max(8, Math.round(r.w * SET_COVER_W));
      const h = Math.max(8, Math.round(r.h * SET_COVER_H));
      const tile = await withSharpSlot(() =>
        sharp(buf, { limitInputPixels: 64_000_000 })
          .resize(w, h, { fit: 'cover', position: 'attention' })
          .ensureAlpha()
          .rotate(r.rotate ?? 0, { background: { r: 0, g: 0, b: 0, alpha: 0 } })
          .png()
          .toBuffer({ resolveWithObject: true })
      ).catch(() => null);
      if (!tile) continue;
      // A tilted card grows its box: keep its centre where the layout put it, inside the cover.
      const left = Math.round(r.x * SET_COVER_W + w / 2 - tile.info.width / 2);
      const top = Math.round(r.y * SET_COVER_H + h / 2 - tile.info.height / 2);
      const clampedLeft = Math.min(Math.max(left, -tile.info.width + 1), SET_COVER_W - 1);
      const clampedTop = Math.min(Math.max(top, -tile.info.height + 1), SET_COVER_H - 1);
      // sharp refuses an overlay that hangs off the canvas: cut it to the part that shows.
      const cut = await withSharpSlot(() => {
        const x0 = Math.max(0, -clampedLeft);
        const y0 = Math.max(0, -clampedTop);
        const cw = Math.min(tile.info.width - x0, SET_COVER_W - Math.max(0, clampedLeft));
        const ch = Math.min(tile.info.height - y0, SET_COVER_H - Math.max(0, clampedTop));
        return sharp(tile.data).extract({ left: x0, top: y0, width: Math.max(1, cw), height: Math.max(1, ch) }).png().toBuffer();
      }).catch(() => null);
      if (cut) layers.push({ input: cut, left: Math.max(0, clampedLeft), top: Math.max(0, clampedTop) });
    }
    if (!layers.length) return null;
    const full = await withSharpSlot(() =>
      sharp({ create: { width: SET_COVER_W, height: SET_COVER_H, channels: 3, background: paper } })
        .composite(layers)
        .webp({ quality: 84 })
        .toBuffer()
    );
    const reduced = await withSharpSlot(() => sharp(full).resize(SMALL_W, SMALL_W * 1.5).webp({ quality: 80 }).toBuffer());
    await assets.putObject(path, full, 'image/webp');
    await assets.putObject(small, reduced, 'image/webp');
    return asset;
  } catch (err) {
    logger.warn('comic_set_cover_failed', { message: (err as Error)?.message });
    return null;
  }
}
