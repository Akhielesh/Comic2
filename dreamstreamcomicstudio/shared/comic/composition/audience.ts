// Who a book's layouts are for (LAY-1): kids get fewer, bigger cards, no jargon and calm compositions (energy 3 or less,
// in the Picture book, Quiet and Classic families). Pure.

import type { StudioCaps } from '../capabilities.js';
import type { ComicDoc, ComicKind, Format } from '../doc.js';
import { isKidsAudience } from '../safety.js';
import { defaultLayoutFormat, hasStartingFamily } from './family.js';

export type LayoutCaps = Partial<Pick<StudioCaps, 'ratingCeiling' | 'youngCreator' | 'simple'>> | null | undefined;

/**
 * Kids layouts: an account whose rating ceiling is PG or below (under 13, or not known), a kids book (isKidsAudience),
 * a young creator, or a comic set to the simple voice where the simple voices are on.
 */
export const layoutAudienceOf = (doc: Pick<ComicDoc, 'brief' | 'format'> & { settings?: Pick<ComicDoc['settings'], 'voice'> }, caps?: LayoutCaps): boolean =>
  youngLayoutsFor(doc, caps) || isKidsAudience(doc);

/**
 * The person making the book is young or asked for the simple voice. A grown-up laying out a book for children gets the
 * calm picks first, but every layout to choose from.
 */
export const youngLayoutsFor = (doc: { settings?: Pick<ComicDoc['settings'], 'voice'> }, caps?: LayoutCaps): boolean =>
  caps?.ratingCeiling === 'PG' || caps?.ratingCeiling === 'G' || caps?.youngCreator === true || (caps?.simple === true && doc.settings?.voice === 'simple');

/**
 * What a change of kind does to the page family: a comic that still has the one it started with takes the new kind's (a
 * manga lays out like a manga). A family the person chose stays, and a comic without one stays without.
 */
export const layoutForKind = (doc: Parameters<typeof layoutAudienceOf>[0], kind: ComicKind, caps?: LayoutCaps): Partial<Pick<Format, 'layoutFamily' | 'layoutVariety'>> => {
  const was = doc.format;
  if (kind === was.kind || !was.layoutFamily || !hasStartingFamily(was)) return {};
  const next = defaultLayoutFormat(kind, layoutAudienceOf({ ...doc, format: { ...was, kind } }, caps));
  return next.layoutFamily === was.layoutFamily && next.layoutVariety === was.layoutVariety ? {} : next;
};
