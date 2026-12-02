// Which handmade books are measured against the child's cover (Handmade Books). One rule for the quote of a checked
// image (plan.ts handmadeQcExtraUsd), the page check that reads the cover (server jobs.ts letterPage), the style
// meter's fit it merges, and what the check is billed: so a quote and the work never disagree.

import type { ComicDoc } from '../doc.js';
import { HANDMADE_PRESET_ID } from '../stylePresets.js';

/**
 * The book's pages are measured against the cover: its own handmade look on ruled paper, with the paper and the hand
 * measured (what the server's paper finish and style meter need: server/src/comic/handmade/paper.ts paperOfDoc).
 */
export const handmadeMeasured = (doc: Pick<ComicDoc, 'handmade' | 'style'>): boolean =>
  !!doc.handmade?.paper && doc.style?.paperGround === 'ruled' && doc.style.presetId === HANDMADE_PRESET_ID && typeof doc.handmade.hand?.strokeW === 'number';

/**
 * A measured book whose page check also reads the child's cover (the style board) as THE ARTIST'S OWN DRAWING: each
 * check of a drawn page costs HANDMADE_QC_EXTRA_USD more. False for every other comic.
 */
export const handmadeCheckReadsCover = (doc: Pick<ComicDoc, 'handmade' | 'style'>): boolean => handmadeMeasured(doc) && !!doc.style.board?.path;
