// LAY-5 (page-compositions.md § The Originals' designs): the nine publishable Studio Originals' page designs, captured
// from their own pages. Each joins the designs catalog (designs.ts) under the Original's key, labelled "As in <title>"
// (owner decision 11; never a held book's). Numbers come from the measured pages
// (scripts/ops/measureOriginalLayouts.ts → __fixtures__/originalDesigns.json, which only tests read): the paper is the
// median colour of the margin pixels, margins and the words band are the medians of where frames and text sit, the
// running head and page number are where the pages put them. Words, type and frame look are hand-assigned from the books.
// Margins and bands are fractions of the plate's WIDTH (designs.ts), so a page of the design's own shape reproduces the
// Original's page (originalDesigns.parity.test.ts).
//
// Kept small and hand-written: designs.ts carries these rows; the fixture never does. Each book's layout family and page
// shape come from originalDesignBriefs.ts, the few words "Use this page design" writes, which the app's first load reads
// without these rows.

import type { AspectRatio, DesignFolio, DesignFrames, DesignHead, DesignType, DesignWords, LayoutFamilyId, LayoutVariety, OriginalDesignId, PaperId } from '../doc.js';
import type { DesignEntry } from './designs.js';
import { ORIGINAL_DESIGN_BRIEFS } from './originalDesignBriefs.js';

export { designBriefLines, isLibraryDesign, LIBRARY_DESIGN_IDS } from './originalDesignBriefs.js';

/** An Original's design plus how its pages are laid out: what "Use this page design" and "Use its layouts too" carry. */
export interface OriginalDesign {
  entry: DesignEntry;
  /** The book's title, as the Library shows it. */
  title: string;
  /** The book's layout family and variety (LAY-1): steady for one-layout books, varied for Margin. */
  family: LayoutFamilyId;
  variety: LayoutVariety;
  /** The page shape (catalog) nearest the art area the design leaves on the Original's page. */
  aspect: AspectRatio;
}

type Row = [
  id: OriginalDesignId,
  title: string,
  paper: PaperId,
  tone: string,
  words: DesignWords,
  type: DesignType,
  frames: DesignFrames,
  head: DesignHead,
  folio: DesignFolio,
  folioAt: 'top' | 'bottom',
  side: number,
  top: number,
  bottom: number,
  band: number,
  variety: LayoutVariety
];

// prettier-ignore
const ROWS: readonly Row[] = [
  ['orchard', 'The Last Orchard on Six', 'cream', '#f3e6c8', 'tagged_strips', 'editorial', 'clean', 'title', 'outer', 'top', 0.042, 0.078, 0.058, 0.05, 'steady'],
  ['fox', 'The Fox Who Borrowed Tomorrow', 'cream', '#f9efda', 'prose_under', 'book', 'none', 'none', 'center', 'bottom', 0.114, 0.031, 0.106, 0.127, 'steady'],
  ['table-nine', 'Table Nine Is Missing', 'cream', '#f7edd9', 'tagged_strips', 'editorial', 'clean', 'title', 'outer', 'top', 0.025, 0.039, 0.019, 0.087, 'steady'],
  ['harbor', 'The Harbor That Listened', 'cream', '#f8ebc9', 'tagged_strips', 'book', 'clean', 'title', 'none', 'bottom', 0.039, 0.037, 0.047, 0.134, 'steady'],
  ['margin', 'The Girl in the Margin', 'white', '#fdfdfd', 'balloons', 'comic', 'clean', 'none', 'none', 'bottom', 0.046, 0.058, 0.089, 0, 'varied'],
  ['parrots', 'The Weaver and the Seventh Parrot', 'cream', '#ffedce', 'prose_under', 'book', 'none', 'none', 'center', 'bottom', 0.086, 0.025, 0.111, 0.083, 'steady'],
  ['glass-hills', 'West of the Glass Hills', 'cream', '#f7e9cc', 'tagged_strips', 'editorial', 'clean', 'title', 'none', 'bottom', 0.031, 0.047, 0.069, 0.069, 'steady'],
  ['night-atlas', 'The Night Garden Atlas', 'newsprint', '#e9e4cf', 'captions_under', 'book', 'none', 'none', 'none', 'bottom', 0.056, 0.017, 0.039, 0.047, 'steady'],
  ['hat-shop', 'Four Letters and a Hat Shop', 'cream', '#fff2d2', 'balloons', 'comic', 'shadow', 'none', 'none', 'bottom', 0.034, 0.013, 0.117, 0, 'steady']
];

const WORDS: Readonly<Record<DesignWords, string>> = {
  balloons: 'words in balloons',
  tagged_strips: 'each line set under the art with the speaker named',
  prose_under: 'the story set under each picture',
  captions_under: 'captions set under the pictures'
};

/** "As in <title>": the label every surface shows for an Original's design (owner decision 11). */
export const asInTitle = (title: string): string => `As in ${title}`;

const entryOf = (r: Row): DesignEntry => {
  const [id, title, paper, tone, words, type, frames, head, folio, folioAt, side, top, bottom, band] = r;
  return {
    id,
    label: asInTitle(title),
    summary: `Laid out as in ${title}: its own paper, ${WORDS[words]}${head !== 'none' ? ', the book title on top' : ''}${folio !== 'none' ? ', a page number' : ''}.`,
    paper,
    tone,
    grain: false,
    words,
    type,
    frames,
    folio,
    folioAt,
    head,
    margin: { side, top, bottom },
    // Pages stay one size at the measured band; long words grow it (never past the catalog's widest band).
    band: band > 0 ? { min: band, max: Math.min(0.46, Math.round(band * 250) / 100) } : { min: 0, max: 0 },
    rule: false
  };
};

export const ORIGINAL_DESIGNS: Readonly<Record<OriginalDesignId, OriginalDesign>> = Object.fromEntries(
  ROWS.map((r) => {
    const { family, aspect } = ORIGINAL_DESIGN_BRIEFS[r[0]];
    return [r[0], { entry: entryOf(r), title: r[1], family, variety: r[14], aspect }];
  })
) as Record<OriginalDesignId, OriginalDesign>;
