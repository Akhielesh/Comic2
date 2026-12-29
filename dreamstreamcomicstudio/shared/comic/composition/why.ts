// The Director's reason for a page's layout (LAY-1): written from the catalog and the page's beat, never stored and
// never the model's own words. "Big reveal: one big picture, two small reactions, for the reveal". Kids read the plain
// name and reason, without the beat.

import type { LayoutBeat } from '../doc.js';
import type { CompositionEntry } from './catalog.js';

export const BEAT_WORDS: Readonly<Record<LayoutBeat, string>> = {
  open: 'the opening',
  establish: 'a new place',
  talk: 'the conversation',
  build: 'the build-up',
  action: 'the action',
  reveal: 'the reveal',
  quiet: 'a quiet moment',
  montage: 'a run of moments',
  turn: 'the turn',
  climax: 'the big moment',
  close: 'the ending'
};

/** The beat in a word or two, under a small picture of the page. */
export const BEAT_LABELS: Readonly<Record<LayoutBeat, string>> = {
  open: 'Opening',
  establish: 'New place',
  talk: 'Talk',
  build: 'Build-up',
  action: 'Action',
  reveal: 'Reveal',
  quiet: 'Quiet',
  montage: 'Moments',
  turn: 'Turn',
  climax: 'Big moment',
  close: 'Ending'
};

/** The name people see (kids: the plain one). */
export const compositionName = (entry: CompositionEntry, kids = false): string => (kids ? (entry.kidName ?? entry.name) : entry.name);

/** "Big reveal: one big picture, two small reactions, for the reveal". */
export const whyLine = (entry: CompositionEntry, beat?: LayoutBeat, kids = false): string => {
  const why = kids ? (entry.kidWhy ?? entry.why) : entry.why;
  const forBeat = !kids && beat && entry.beats.includes(beat) ? `, for ${BEAT_WORDS[beat]}` : '';
  return `${compositionName(entry, kids)}: ${why}${forBeat}`;
};
