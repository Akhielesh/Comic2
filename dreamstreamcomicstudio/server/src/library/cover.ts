// A cover picture, made small and re-encoded, whatever it was: a book's own cover image, or the first page a reader drew.
import sharp from 'sharp';
import { SHARP_INPUT, withSharpSlot } from '../comic/imageMeasure.js';
import { checkImageBytes } from '../services/sharpGuard.js';
import { LIBRARY_COVER_MAX_BYTES, LIBRARY_COVER_WIDTH } from '../../../shared/library/limits.js';

/** The cover as a small WebP, or null when the bytes are not a picture worth showing. */
export const smallCover = async (bytes: Buffer): Promise<Buffer | null> => {
  if (!checkImageBytes(bytes).ok) return null;
  try {
    return await withSharpSlot(async () => {
      const { width = 0, height = 0 } = await sharp(bytes, SHARP_INPUT).metadata();
      if (Math.min(width, height) < 48) return null;
      const picture = sharp(bytes, SHARP_INPUT).rotate().resize({ width: LIBRARY_COVER_WIDTH, height: LIBRARY_COVER_WIDTH * 2, fit: 'inside', withoutEnlargement: true });
      for (const quality of [80, 60, 40]) {
        const out = await picture.clone().webp({ quality }).toBuffer();
        if (out.length <= LIBRARY_COVER_MAX_BYTES) return out;
      }
      return null;
    });
  } catch {
    return null;
  }
};
