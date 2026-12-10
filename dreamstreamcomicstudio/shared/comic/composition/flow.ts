// The reading path of a composition (LAY-1): its frames must read in panel order, a Z for left-to-right books and its
// mirror for right-to-left ones, by the editor's own reading order (editor/readingOrder.ts).

import type { Box } from '../doc.js';
import { readingOrderOf } from '../editor/readingOrder.js';

/** True when frames given in panel order read in that order. */
export const flowReads = (boxes: readonly Box[], rtl = false): boolean => readingOrderOf(boxes, rtl).every((v, i) => v === i);
