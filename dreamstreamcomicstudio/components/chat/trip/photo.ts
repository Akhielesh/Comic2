// A picture as it may be shown: an address that is safe to load, and somebody named for it.
import type { TripImage } from '../../../shared/trip/types';
import { safePictureSrc } from '../artifacts/imageResults.model';

export interface Photo extends TripImage {
  /** Safe to put in `src`. */
  src: string;
  small: string;
}

export const readPhoto = (image: TripImage | undefined): Photo | null => {
  const src = safePictureSrc(image?.url);
  // A picture nobody is named for is not ours to show.
  return image && src && image.credit.trim() ? { ...image, src, small: safePictureSrc(image.thumb) ?? src } : null;
};
