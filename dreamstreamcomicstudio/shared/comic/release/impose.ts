// Print & keep (PUB-4): saddle-stitch imposition for the home booklet. Sheets are printed on both sides, stacked, folded
// in half and stapled on the fold; page 1 lands on the front, the last page on the back. For 8 pages:
//   sheet 1 front [8, 1], back [2, 7]; sheet 2 front [6, 3], back [4, 5]
// (each pair is [left half, right half] as the sheet lies printed side up). A count that is not a multiple of 4 is padded
// with blank pages at the end ("My notes"), so the story's own last page stays just before them. Pure.

import { padCount } from './print.js';

/** One printed side: the page numbers (1-based) on its left and right halves; a number past `pages` is a padding page. */
export type BookletSide = [number, number];
export interface BookletSheet {
  front: BookletSide;
  back: BookletSide;
}

/** The sheets of a booklet of `pages` pages, outermost first. */
export function saddleStitch(pages: number): BookletSheet[] {
  const total = padCount(pages, 4);
  const sheets: BookletSheet[] = [];
  for (let i = 0; i < total / 4; i += 1) {
    const a = 2 * i + 1; // the right half of the front
    const z = total - 2 * i; // the left half of the front
    sheets.push({ front: [z, a], back: [a + 1, z - 1] });
  }
  return sheets;
}

/** Every printed side in print order (front, back, front, back…): what the PDF's pages are. */
export const bookletSides = (pages: number): BookletSide[] => saddleStitch(pages).flatMap((s) => [s.front, s.back]);
