// One drawn page or cover as a picture. Its space is reserved in the page's own shape and washed in the book's colours
// before a byte arrives, then the art fades in over it. The small file shows first; the larger one joins the srcset once
// it is signed, so a sharp screen swaps up without a blank moment and a small tile never pulls the full page.

import React from 'react';
import type { AssetRef } from '../../../shared/comic/doc';
import { ART_PLACEHOLDER } from '../../chat/studioDesign';
import { RevealImage, artBoxStyle, revealKeyOf } from '../../ds/CoverImage';
import { VIEW_MAX_W, frameSources } from '../board/ImageFrame';
import { tileSources, type IsUnsignable, type TileSources } from '../conversation/cards/renderTile';
import type { StudioController } from '../types';
import { cx } from '../conversation/ui';

/** The sources for one page at the size it is shown: up to 480 px wide for a tile, up to 1080 for the page itself. */
export const pageSources = (
  urlFor: StudioController['urlFor'],
  asset: AssetRef | null | undefined,
  sizes: string,
  opts: { large?: boolean; isUnsignable?: IsUnsignable } = {}
): TileSources => {
  const small = tileSources(urlFor, asset, sizes, opts.isUnsignable);
  if (!opts.large || small.heavy) return small;
  const big = frameSources(urlFor, asset, { maxW: VIEW_MAX_W, sizes });
  if (!big.srcSet || big.srcSet === small.srcSet) return small;
  return {
    url: small.url ?? big.url,
    srcSet: [small.srcSet, big.srcSet].filter(Boolean).join(', '),
    sizes,
    heavy: false
  };
};

export const PageArt: React.FC<{
  sources: TileSources;
  asset?: AssetRef | null;
  /** CSS aspect ratio of the page ("2 / 3"). */
  aspect: string;
  tint?: string;
  alt?: string;
  priority?: boolean;
  /** What stands here when there is no picture to show: the planned layout, the cover's title. */
  fallback: React.ReactNode;
  /** Over the art: a held label, a drawing pill, the panel being read about. */
  children?: React.ReactNode;
  className?: string;
  'data-held-back'?: 'true';
}> = ({ sources, asset, aspect, tint, alt = '', priority, fallback, children, className, ...rest }) => (
  <span {...rest} className={cx('relative block w-full overflow-hidden', ART_PLACEHOLDER, className)} style={artBoxStyle(aspect, tint)}>
    {sources.url ? (
      <RevealImage src={sources.url} srcSet={sources.srcSet} sizes={sources.sizes} alt={alt} revealKey={revealKeyOf(asset?.path, sources.url)} priority={priority} heavy={sources.heavy} fallback={fallback} />
    ) : (
      fallback
    )}
    {children}
  </span>
);
