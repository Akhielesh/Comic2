// The page design op (LAY-4): one `page_design` sets (or clears) the comic's page design. A design is drawn around
// the pages at render time (plate.ts) and never rewrites a page, so the op touches doc.pageDesign only and its
// inverse is exact: the design as it was. The client sends it with a `letter_style` in the same batch when the Type
// changes, so one Undo puts both back. Sanitized in server/src/comic/sanitize/panels.ts (catalog ids and known words).

import { normalizePageDesign, type ComicDoc, type PageDesign } from '../doc.js';
import type { DocOp } from '../ops.js';
import { designable } from './designs.js';

export type DesignOp = {
  op: 'page_design';
  /** The comic's page design (null clears it: the pages are shown as drawn, Classic). */
  design: PageDesign | null;
};

export const DESIGN_CLIENT_OPS = ['page_design'] as const;

/** Sets or clears the design. A handmade book or a webtoon has none; a malformed design changes nothing. */
export const applyDesignOp = (doc: ComicDoc, op: DesignOp): ComicDoc => {
  if (op.design === null) {
    if (doc.pageDesign === undefined) return doc;
    const next = { ...doc };
    delete next.pageDesign;
    return next;
  }
  if (!designable(doc)) return doc;
  const design = normalizePageDesign(op.design);
  if (!design) return doc;
  return { ...doc, pageDesign: design };
};

/** The exact inverse: the design as it is now (null when the comic has none). */
export const invertDesignOp = (doc: ComicDoc, _op: DesignOp): DocOp[] => [{ op: 'page_design', design: doc.pageDesign ? { ...doc.pageDesign } : null }];
