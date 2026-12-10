// PUB-2: the colours the book's software pages (title page, Previously…, Meet the cast, The End, back cover) print in.
// A comic with a page design (LAY-4) prints them on that design's paper in its ink, so a series' plates match its
// pages issue after issue; every other comic keeps the plates' own paper and ink exactly as before.
//
// These are CONTENT colours (a printed page), identical in light and dark themes, on screen and in every export.

import type { ComicDoc } from '../doc.js';
import { designOf, paperTone, PLATE_INK, PLATE_INK_SOFT } from '../composition/designs.js';

export interface PlateColors {
  paper: string;
  ink: string;
  muted: string;
  faint: string;
  accent: string;
}

/** The plates' own colours (a comic without a page design). */
export const DEFAULT_PLATE_COLORS: Readonly<PlateColors> = Object.freeze({
  paper: '#f6f1e7',
  ink: '#221e19',
  muted: '#6a6157',
  faint: '#9a9084',
  accent: '#D97757'
});

/** The faint step on a design's paper: the soft ink, lighter (credits' "Made with" line). */
const DESIGN_FAINT = '#8d857b';

/** The colours a doc's plates print in: its page design's paper and ink, else the plates' own. */
export function plateThemeOf(doc: Pick<ComicDoc, 'pageDesign' | 'handmade' | 'format' | 'style'>): PlateColors {
  const design = designOf(doc);
  if (!design) return DEFAULT_PLATE_COLORS;
  return { paper: paperTone(design), ink: PLATE_INK, muted: PLATE_INK_SOFT, faint: DESIGN_FAINT, accent: DEFAULT_PLATE_COLORS.accent };
}
