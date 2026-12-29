// The shape a page image is asked for: the comic's own page shape when the model lists it, else the nearest it draws.
//
// One case is kept as it was. GPT Image 2.6 drew a 4:5 page at 3:4 (and a 5:4 one at 4:3) until those shapes were listed
// for it. A comic with pages drawn that way goes on in the shape its pages have, so a new page still sits beside them; a
// comic with nothing drawn gets the shape it asked for.

import { coverSpecHash, pageSpecHash, type AspectRatio, type ComicDoc, type RenderState } from './doc.js';
import { nearestAspect, type ImageModelSpec } from './models.js';

/** What this comic's drawn pages say about `before`, the shape the model drew the comic's page shape at earlier. */
const keepsShape = (doc: ComicDoc, want: AspectRatio, before: AspectRatio): boolean => {
  const asBefore: ComicDoc = { ...doc, format: { ...doc.format, pageAspect: before } };
  const drawn: Array<{ render: RenderState; hash: (d: ComicDoc) => string }> = [
    ...doc.pages.map((page) => ({ render: page.render, hash: (d: ComicDoc) => pageSpecHash(d, page) })),
    { render: doc.cover.render, hash: coverSpecHash }
  ].filter((d) => Boolean(d.render?.asset && d.render.aspect));
  // A page already drawn in the comic's own shape: the rest join it.
  if (drawn.some((d) => d.render.aspect === want)) return false;
  const earlier = drawn.filter((d) => d.render.aspect === before);
  if (!earlier.length) return false;
  if (earlier.some((d) => d.render.specHash === d.hash(doc))) return true;
  // Drawn while the comic really was in that shape, and the person has changed it since: the new shape is what they want.
  return !earlier.some((d) => d.render.specHash === d.hash(asBefore));
};

/** The page shape a drawing on `spec` asks for in this comic. */
export const drawnPageAspect = (doc: ComicDoc, spec: ImageModelSpec): AspectRatio => {
  const want = doc.format.pageAspect || '2:3';
  const before = spec.earlierShapes?.[want];
  return before && keepsShape(doc, want, before) ? before : nearestAspect(spec, want);
};
