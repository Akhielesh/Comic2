// LAY-5 (page-compositions.md § The Originals' designs): what "Use this page design" writes into New comic for each of
// the nine publishable Studio Originals: the design's id, the book's layout family and the page shape its design leaves
// for the pictures. The app's first load reads these lines (App → originalLooks.ts, for a Library or End card pick), so
// they live apart from the designs themselves: the measured rows, words and frame looks stay in originalDesigns.ts,
// which builds each design from these and is only loaded with the design surfaces.

import type { AspectRatio, LayoutFamilyId, OriginalDesignId } from '../doc.js';

/** An Original design's layout family (LAY-1) and the catalog page shape nearest the art area it leaves. */
export interface OriginalDesignBrief {
  family: LayoutFamilyId;
  aspect: AspectRatio;
}

/** In the Library's own order (the Originals as published). */
export const ORIGINAL_DESIGN_BRIEFS: Readonly<Record<OriginalDesignId, OriginalDesignBrief>> = {
  orchard: { family: 'editorial', aspect: '3:4' },
  fox: { family: 'quiet', aspect: '2:3' },
  'table-nine': { family: 'classic', aspect: '2:3' },
  harbor: { family: 'cinematic', aspect: '4:5' },
  margin: { family: 'manga', aspect: '3:4' },
  parrots: { family: 'picturebook', aspect: '9:16' },
  'glass-hills': { family: 'cinematic', aspect: '16:9' },
  'night-atlas': { family: 'quiet', aspect: '3:2' },
  'hat-shop': { family: 'classic', aspect: '3:4' }
};

/**
 * The lines "Use this page design" writes into New comic's idea after the book's Format line (originalLooks.ts) and the
 * draft reads back (draftLines.ts, directorDraft.ts): the design, the book's layout family and the page shape its design
 * leaves for the pictures. Ids and a ratio only.
 */
export const designBriefLines = (id: OriginalDesignId): string => {
  const o = ORIGINAL_DESIGN_BRIEFS[id];
  return `Design: ${id}\nLayout: ${o.family}\nPage shape: ${o.aspect}`;
};

/** The Library row's order (the Library's own: the Originals as published). */
export const LIBRARY_DESIGN_IDS: readonly OriginalDesignId[] = Object.keys(ORIGINAL_DESIGN_BRIEFS) as OriginalDesignId[];

const libraryIds: ReadonlySet<string> = new Set(LIBRARY_DESIGN_IDS);
/** Whether a design id is one of the Originals' captured designs. */
export const isLibraryDesign = (id: string | undefined): id is OriginalDesignId => !!id && libraryIds.has(id);
