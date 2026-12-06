// The Studio Originals as looks (docs/features/style-from-drawings.md § Studio Originals as looks): each kit's crops are
// cut from the bundled pages on this machine (originalsRoot, read only; nothing is fetched), after the page's sha256
// matches the kit (shared/comic/originalStyles.ts): a changed page fails closed and nothing is added. The same cut is
// what scripts/ops/originalStyleKits.ts measured into the data file, so a crop's stored fingerprint is the one the
// measuring job would give it.

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import type { StyleFingerprint } from '../../../../shared/comic/doc.js';
import type { OriginalKitCrop, PublishableOriginalKey } from '../../../../shared/comic/originalStyles.js';
import { MEASURE_LONG, measureStyle } from '../../../../shared/comic/style/fingerprint.js';
import { WEBP_EFFORT, WEBP_QUALITY } from '../assets.js';
import { decodeRgba } from '../handmade/flatten.js';
import { SHARP_INPUT, withSharpSlot } from '../imageMeasure.js';
import type { EncodedImage } from '../types.js';
import { sha256 } from './book.js';

/** A kit's page did not match its hash (or was not there): nothing from it is used. */
export class KitPageMismatch extends Error {
  constructor() {
    super('A Studio Original page changed since its look was made.');
  }
}

export const kitPagePath = (root: string, key: PublishableOriginalKey, page: number): string => join(root, key, `p${String(page).padStart(2, '0')}.webp`);

/** The page's bytes when its sha256 is the kit's (else KitPageMismatch). */
export const readKitPage = async (root: string, key: PublishableOriginalKey, crop: Pick<OriginalKitCrop, 'page' | 'sha256'>): Promise<Buffer> => {
  let bytes: Buffer;
  try {
    bytes = await readFile(kitPagePath(root, key, crop.page));
  } catch {
    throw new KitPageMismatch();
  }
  if (!crop.sha256 || sha256(bytes) !== crop.sha256) throw new KitPageMismatch();
  return bytes;
};

/** The crop's pixel rectangle on a page of w×h (Box1000 is [x, y, w, h] in thousandths). */
export const cropRect = (box: OriginalKitCrop['box'], w: number, h: number): { left: number; top: number; width: number; height: number } => {
  const left = Math.max(0, Math.min(w - 1, Math.round((box[0] * w) / 1000)));
  const top = Math.max(0, Math.min(h - 1, Math.round((box[1] * h) / 1000)));
  const width = Math.max(1, Math.min(w - left, Math.round((box[2] * w) / 1000)));
  const height = Math.max(1, Math.min(h - top, Math.round((box[3] * h) / 1000)));
  return { left, top, width, height };
};

/** Cut one crop from its page as a metadata-free WebP at source resolution (inside a sharp slot). */
export const cutKitCrop = (page: Buffer, box: OriginalKitCrop['box']): Promise<EncodedImage> =>
  withSharpSlot(async () => {
    const meta = await sharp(page, SHARP_INPUT).metadata();
    const rect = cropRect(box, meta.width || 1, meta.height || 1);
    const { data, info } = await sharp(page, SHARP_INPUT)
      .extract(rect)
      .webp({ quality: WEBP_QUALITY, effort: WEBP_EFFORT })
      .toBuffer({ resolveWithObject: true });
    return { buffer: data, mime: 'image/webp' as const, w: info.width, h: info.height, bytes: data.byteLength };
  });

/** A cut crop's fingerprint, measured exactly as the measuring job measures a drawing (style/measure.ts). */
export const measureKitCrop = async (crop: Buffer): Promise<StyleFingerprint> => measureStyle(await decodeRgba(crop, MEASURE_LONG * 2));
