// LAY-5 (page-compositions.md § The Originals' designs): the nine publishable Studio Originals' page designs, captured
// from their own pages. Each joins the designs catalog (designs.ts) under the Original's key, labelled "As in <title>"
// (owner decision 11; never a held book's). Numbers come from the measured pages
// (scripts/ops/measureOriginalLayouts.ts → __fixtures__/originalDesigns.json, which only tests read): the paper is the
// median colour of the margin pixels, margins and the words band are the medians of where frames and text sit, the
// running head and page number are where the pages put them. Words, type and frame look are hand-assigned from the books.
// Margins and bands are fractions of the plate's WIDTH (designs.ts), so a page of the design's own shape reproduces the
// Original's page (originalDesigns.parity.test.ts).
//
// Kept small and hand-written: designs.ts (and so the first load) carries these rows; the fixture never does.

import type { AspectRatio, DesignFolio, DesignFrames, DesignHead, DesignType, DesignWords, LayoutFamilyId, LayoutVariety, OriginalDesignId, PaperId } from '../doc.js';
import type { DesignEntry } from './designs.js';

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
  family: LayoutFamilyId,
  variety: LayoutVariety,
  aspect: AspectRatio
];

// prettier-ignore
const ROWS: readonly Row[] = [
  ['orchard', 'The Last Orchard on Six', 'cream', '#f3e6c8', 'tagged_strips', 'editorial', 'clean', 'title', 'outer', 'top', 0.042, 0.078, 0.058, 0.05, 'editorial', 'steady', '3:4'],
  ['fox', 'The Fox Who Borrowed Tomorrow', 'cream', '#f9efda', 'prose_under', 'book', 'none', 'none', 'center', 'bottom', 0.114, 0.031, 0.106, 0.127, 'quiet', 'steady', '2:3'],
  ['table-nine', 'Table Nine Is Missing', 'cream', '#f7edd9', 'tagged_strips', 'editorial', 'clean', 'title', 'outer', 'top', 0.025, 0.039, 0.019, 0.087, 'classic', 'steady', '2:3'],
  ['harbor', 'The Harbor That Listened', 'cream', '#f8ebc9', 'tagged_strips', 'book', 'clean', 'title', 'none', 'bottom', 0.039, 0.037, 0.047, 0.134, 'cinematic', 'steady', '4:5'],
  ['margin', 'The Girl in the Margin', 'white', '#fdfdfd', 'balloons', 'comic', 'clean', 'none', 'none', 'bottom', 0.046, 0.058, 0.089, 0, 'manga', 'varied', '3:4'],
  ['parrots', 'The Weaver and the Seventh Parrot', 'cream', '#ffedce', 'prose_under', 'book', 'none', 'none', 'center', 'bottom', 0.086, 0.025, 0.111, 0.083, 'picturebook', 'steady', '9:16'],
  ['glass-hills', 'West of the Glass Hills', 'cream', '#f7e9cc', 'tagged_strips', 'editorial', 'clean', 'title', 'none', 'bottom', 0.031, 0.047, 0.069, 0.069, 'cinematic', 'steady', '16:9'],
  ['night-atlas', 'The Night Garden Atlas', 'newsprint', '#e9e4cf', 'captions_under', 'book', 'none', 'none', 'none', 'bottom', 0.056, 0.017, 0.039, 0.047, 'quiet', 'steady', '3:2'],
  ['hat-shop', 'Four Letters and a Hat Shop', 'cream', '#fff2d2', 'balloons', 'comic', 'shadow', 'none', 'none', 'bottom', 0.034, 0.013, 0.117, 0, 'classic', 'steady', '3:4']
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
  ROWS.map((r) => [r[0], { entry: entryOf(r), title: r[1], family: r[14], variety: r[15], aspect: r[16] }])
) as Record<OriginalDesignId, OriginalDesign>;

/**
 * The lines "Use this page design" writes into New comic's idea after the book's Format line (originalLooks.ts) and the
 * draft reads back (draftLines.ts, directorDraft.ts): the design, the book's layout family and the page shape its design
 * leaves for the pictures. Ids and a ratio only.
 */
export const designBriefLines = (id: OriginalDesignId): string => {
  const o = ORIGINAL_DESIGNS[id];
  return `Design: ${id}\nLayout: ${o.family}\nPage shape: ${o.aspect}`;
};

/** The Library row's order (the Library's own: the Originals as published). */
export const LIBRARY_DESIGN_IDS: readonly OriginalDesignId[] = ROWS.map((r) => r[0]);

const libraryIds: ReadonlySet<string> = new Set(LIBRARY_DESIGN_IDS);
/** Whether a design id is one of the Originals' captured designs. */
export const isLibraryDesign = (id: string | undefined): id is OriginalDesignId => !!id && libraryIds.has(id);
