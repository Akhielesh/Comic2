// A page's own drawing for a small picture of it (CompositionThumb `art`): the drawing at thumbnail size and where each
// panel sits on it now. Nothing for a page with no drawing, or one the studio may not show.

import { artModeOf, type ComicDoc, type Page } from '../../../shared/comic/doc';
import { panelBoxesFor } from '../../../shared/comic/pageGeometry';
import { frameAffine } from '../../../shared/comic/panelize/space';
import { canServeToOwner } from '../../../shared/comic/safety';
import type { StudioController } from '../types';
import type { ThumbArt } from './CompositionThumb';

/** Thumbs here are about 120 px wide at most, twice that on a sharp screen. */
const ART_WIDTH = 240;

export function pageArtOf(studio: Pick<StudioController, 'urlFor'>, doc: ComicDoc, page: Page): ThumbArt | undefined {
  const asset = page.render?.asset;
  if (!asset?.path || !canServeToOwner(asset)) return undefined;
  const url = studio.urlFor(asset, { width: ART_WIDTH });
  if (!url) return undefined;
  // In its frames a panel shows a cut of the drawing (or another picture, which stays a plain frame here).
  const cuts = artModeOf(page) === 'panels' ? page.panels.map((p) => (p.frame?.src ? undefined : frameAffine(doc, page, p)?.cut)) : panelBoxesFor(doc, page);
  return { url, cuts };
}
