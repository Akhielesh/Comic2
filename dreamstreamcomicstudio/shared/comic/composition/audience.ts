// Who a book's layouts are for (LAY-1): kids get fewer, bigger cards, no jargon and calm compositions (energy 3 or less,
// in the Picture book, Quiet and Classic families). Pure.

import type { StudioCaps } from '../capabilities.js';
import type { ComicDoc } from '../doc.js';
import { isKidsAudience } from '../safety.js';

export type LayoutCaps = Partial<Pick<StudioCaps, 'ratingCeiling' | 'youngCreator' | 'simple'>> | null | undefined;

/**
 * Kids layouts: an account whose rating ceiling is PG or below (under 13, or not known), a kids book (isKidsAudience),
 * a young creator, or a comic set to the simple voice where the simple voices are on.
 */
export const layoutAudienceOf = (doc: Pick<ComicDoc, 'brief' | 'format'> & { settings?: Pick<ComicDoc['settings'], 'voice'> }, caps?: LayoutCaps): boolean =>
  caps?.ratingCeiling === 'PG' ||
  caps?.ratingCeiling === 'G' ||
  caps?.youngCreator === true ||
  (caps?.simple === true && doc.settings?.voice === 'simple') ||
  isKidsAudience(doc);
