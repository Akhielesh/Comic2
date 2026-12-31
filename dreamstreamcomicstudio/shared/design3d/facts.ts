// A design in the few words its card leads with, for the places that have room for one line: a small board tile and what
// a tile says. Worked out from the parts, as the card does; a design with nothing to draw has none.

import { normalizeDesignData } from './normalize.js';
import { massWords, sizeWords, solveDesign } from './solve.js';

export interface DesignFacts {
  title: string;
  /** "13 parts". A shape that only cuts an opening is no part, as on the card. */
  parts: string;
  /** "318 × 318 × 92 mm". */
  size: string;
  /** "about 486 g": the card calls it an estimate, so does this. */
  mass: string;
}

export const designFacts = (raw: unknown): DesignFacts | null => {
  const data = normalizeDesignData(raw);
  if (!data) return null;
  const { parts, size, mass } = solveDesign(data);
  return parts.length ? { title: data.title, parts: `${parts.length} part${parts.length === 1 ? '' : 's'}`, size: sizeWords(size), mass: `about ${massWords(mass)}` } : null;
};
