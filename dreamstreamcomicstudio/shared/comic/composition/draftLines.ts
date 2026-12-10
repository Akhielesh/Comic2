// The Library's layout lines in a draft idea (LAY-1): "Start a comic like this" writes "Layout: <family>" and
// "Page shape: <w:h>" beside its Format and Art direction lines (components/comicstudio/library/originalLooks.ts), and the
// Director's draft reads them (server/src/comic/directorDraft.ts). LAY-5 adds "Design: <id>" ("Use this page design").
// Only a known family, a known page aspect and a catalog design id count; anything else on those lines is ignored and
// never echoed. Pure.

import { LAYOUT_FAMILY_IDS, PAGE_DESIGN_IDS, type AspectRatio, type LayoutFamilyId, type PageDesignId } from '../doc.js';
import { LAYOUT_FAMILIES } from './family.js';

/** "Layout: editorial" (a family id or its name, "Picture book"). */
export const LAYOUT_FAMILY_LINE = /^layout:[ \t]*([\p{L} ]{1,24}?)\.?[ \t]*$/gimu;
/** "Page shape: 3:4". */
export const PAGE_SHAPE_LINE = /^page shape:[ \t]*(\d{1,2}:\d{1,2})\.?[ \t]*$/gim;
/** "Design: hat-shop" (LAY-5): a page design's catalog id. */
export const DESIGN_LINE = /^design:[ \t]*([a-z][a-z_-]{1,23})\.?[ \t]*$/gim;
/** Any of these lines, for the code that keeps them out of the story text. */
export const LAYOUT_LINE_LABEL = /^(?:layout|page shape|design):/i;

/** The page aspects a draft line may set (the book's portrait, square and landscape shapes; the tall and wide ones
 *  the Originals' designs bring: Parrots' 9:16, Glass Hills' 16:9). */
export const DRAFT_PAGE_SHAPES: readonly AspectRatio[] = ['2:3', '3:4', '4:5', '9:16', '1:1', '5:4', '4:3', '3:2', '16:9'];

const last = (idea: string, re: RegExp): string | undefined => {
  let hit: string | undefined;
  for (const m of idea.matchAll(re)) hit = m[1];
  return hit;
};

/** A family id from a line's words: its id or its name, any case ("Picture book", "picturebook"). */
export const familyFromWords = (words: string | undefined): LayoutFamilyId | undefined => {
  const key = (words ?? '').toLowerCase().replace(/\s+/g, '');
  if (!key) return undefined;
  return LAYOUT_FAMILY_IDS.find((id) => id === key || LAYOUT_FAMILIES[id].name.toLowerCase().replace(/\s+/g, '') === key);
};

/** The idea's (last) layout and page-shape lines, when they name a known family and a known shape. */
export const draftLayoutOf = (idea: string): { layoutFamily?: LayoutFamilyId; pageAspect?: AspectRatio } => {
  const family = familyFromWords(last(idea, LAYOUT_FAMILY_LINE));
  const shape = last(idea, PAGE_SHAPE_LINE);
  const aspect = shape && (DRAFT_PAGE_SHAPES as readonly string[]).includes(shape) ? (shape as AspectRatio) : undefined;
  return { ...(family ? { layoutFamily: family } : {}), ...(aspect ? { pageAspect: aspect } : {}) };
};

/** The idea's (last) design line, when it names a page design in the catalog (any other word is ignored). */
export const draftDesignOf = (idea: string): PageDesignId | undefined => {
  const id = last(idea, DESIGN_LINE)?.toLowerCase();
  return id && (PAGE_DESIGN_IDS as readonly string[]).includes(id) ? (id as PageDesignId) : undefined;
};
