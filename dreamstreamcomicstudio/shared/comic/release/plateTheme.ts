// PUB-2: the colours the book's software pages (title page, Previously…, Meet the cast, The End, back cover) print in.
// A comic with a page design (LAY-4) prints them on that design's paper in its ink, so a series' plates match its
// pages issue after issue; every other comic keeps the plates' own paper and ink exactly as before.
//
// These are CONTENT colours (a printed page), identical in light and dark themes, on screen and in every export. The
// plates' own palette, terracotta rule included, lives with the plates (components/comicstudio/timeline/plates.ts
// PLATE_COLORS), where the app's colour guards count it; this module only decides which palette a doc prints in.

import type { ComicDoc } from '../doc.js';
import { designOf, paperTone, PLATE_INK, PLATE_INK_SOFT } from '../composition/designs.js';

export interface PlateColors {
  paper: string;
  ink: string;
  muted: string;
  faint: string;
  accent: string;
}

/** The faint step on a design's paper: the soft ink, lighter (credits' "Made with" line). */
const DESIGN_FAINT = '#8d857b';

/**
 * The colours a doc's plates print in: its page design's paper and ink (with the plates' own rule colour), else `own`,
 * the plates' own palette, unchanged.
 */
export function plateThemeOf(doc: Pick<ComicDoc, 'pageDesign' | 'handmade' | 'format' | 'style'>, own: Readonly<PlateColors>): Readonly<PlateColors> {
  const design = designOf(doc);
  if (!design) return own;
  return { paper: paperTone(design), ink: PLATE_INK, muted: PLATE_INK_SOFT, faint: DESIGN_FAINT, accent: own.accent };
}
