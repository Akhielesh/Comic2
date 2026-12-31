// What a stretch of code can be, as the worker writes it down (codeColours.ts) and the page draws it
// (components/reader/lines/RowsPane.tsx). Apart, so the page does not load the highlighter to know the names.

/** A stretch's place in this list is what is written down. Each has a class in components/reader/lines/lines.css. */
export const CODE_PARTS = ['', 'word', 'text', 'number', 'comment', 'name', 'type', 'field', 'meta', 'added', 'removed', 'strong', 'title'] as const;
export type CodePart = (typeof CODE_PARTS)[number];

export interface CodeColours {
  /** Three numbers for each stretch, in reading order and never over one another: from, to, part. */
  stretches: Uint32Array;
}
