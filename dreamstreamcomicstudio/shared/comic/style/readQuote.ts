// What studying the drawings costs, as every surface quotes it (style-from-drawings.md § What I learned): the server's
// gate and plan row (server/src/comic/style/readRun.ts quoteStyleRead, with the reading route's own model and key), and the
// Look card's [Read my drawings · ≈X] on the client (the default reading model, so a server price that grew asks again).
// One price function underneath (priceBook.ts estimateStyleRead); the set as it is now, read before, costs nothing.

import type { ComicDoc } from '../doc.js';
import type { SpendEstimate } from '../models.js';
import { estimateStyleRead } from '../priceBook.js';
import { handSamplesOf, profileKeyOf } from './sampleSet.js';
import { hasRead, readSamplesOf } from './traits.js';

/** The set as it is now has a read (the same drawings again cost nothing). */
export const styleReadCurrent = (doc: Pick<ComicDoc, 'style'>): boolean => {
  const profile = doc.style.profile;
  return hasRead(profile) && profile!.readKey === profileKeyOf(handSamplesOf(doc));
};

/** The read of this comic's drawings, priced: $0 when the set as it is now is read already. */
export const quoteStyleReadOf = (doc: Pick<ComicDoc, 'style'>, opts: { byok?: boolean; model?: string } = {}): SpendEstimate =>
  styleReadCurrent(doc) ? estimateStyleRead([]) : estimateStyleRead(readSamplesOf(doc), opts);
