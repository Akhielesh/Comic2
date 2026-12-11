// A collection's cover (PUB-3): the stories' covers laid out (release/collection.ts mosaicRects, the same boxes the
// server draws), or the published cover picture, with the masthead, the issue line and the cover lines set live in the
// wrapper's masthead face. One component for the studio's preview, the wrapper and layout tiles, the Director's card and
// the public collection page. Content: the wrapper's paper and ink, the same in both themes.

import React, { useMemo } from 'react';
import { COVER_INKS, mosaicRects, WRAPPERS } from '../../../shared/comic/release/collection';
import type { MosaicLayout, SetWrapper } from '../../../shared/comic/release/set';
import { mastheadFaces, mastheadPreset } from '../../../shared/comic/lettering/masthead';
import { resolveLetteringFont } from '../../../shared/comic/lettering/fonts';
import type { FontId } from '../../../shared/comic/lettering/style';
import { cn } from '../../../lib/utils';
import { RADIUS_CONTROL } from '../../chat/studioDesign';
import { useLetteringFontsReady } from '../lettering/useLetteringFontsReady';

export interface CollectionCoverProps {
  wrapper: SetWrapper;
  /** The stories' cover pictures, in story order (a mosaic is drawn from them). */
  covers?: readonly (string | undefined)[];
  layout?: MosaicLayout;
  /** One picture for the whole cover (the published cover, or a story's own): drawn as it is. */
  image?: string;
  masthead?: string;
  issueLine?: string;
  lines?: readonly string[];
  /** Small tiles leave the cover lines out (they would be unreadable). */
  compact?: boolean;
  className?: string;
  /** The picture's description (the page's own cover); the tiles are decoration. */
  alt?: string;
}

export const CollectionCover: React.FC<CollectionCoverProps> = ({ wrapper, covers = [], layout = 'grid', image, masthead, issueLine, lines = [], compact = false, className, alt }) => {
  const theme = WRAPPERS[wrapper];
  const preset = mastheadPreset(theme.preset);
  const faces = useMemo(() => mastheadFaces(theme.preset) as FontId[], [theme.preset]);
  useLetteringFontsReady(faces, { weights: [400, 700] });
  const title = preset.title;
  const family = resolveLetteringFont(title.font, 'speech', 'en', { weight: title.weight }).family;
  const kicker = resolveLetteringFont(preset.kicker.font, 'speech', 'en', { weight: preset.kicker.weight }).family;
  const shown = covers.filter((c): c is string => !!c);
  const rects = image ? [] : mosaicRects(layout, shown.length);
  const stroke = title.textStroke ? `${Math.max(0.5, title.textStroke.width * 6)}px ${title.textStroke.color}` : undefined;
  // The masthead's light letters sit over the stories' covers and the paper gutters between them: a title with no outline
  // of its own (the magazine's serif nameplate) gets the soft dark band too, so it reads on any cover and any gutter.
  const band = !!preset.band || !title.textStroke;
  const lettering: React.CSSProperties = {
    fontFamily: `"${family}", ${title.font === 'kalam' ? 'cursive' : 'sans-serif'}`,
    fontWeight: title.weight,
    color: title.textColor,
    textTransform: title.textCase === 'upper' ? 'uppercase' : undefined,
    WebkitTextStroke: stroke,
    paintOrder: 'stroke fill',
    textShadow: title.shadow ? `${title.shadow.dx * 20}px ${title.shadow.dy * 20}px 0 ${title.shadow.color}` : undefined
  };
  return (
    <div
      className={cn('relative aspect-[2/3] w-full overflow-hidden', RADIUS_CONTROL, className)}
      style={{ background: theme.paper, containerType: 'inline-size' }}
      data-collection-cover={wrapper}
      role={alt ? 'img' : undefined}
      aria-label={alt}
    >
      {image ? (
        <img src={image} alt="" className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        rects.map((r, i) => (
          <img
            key={`${shown[i]}-${i}`}
            src={shown[i]}
            alt=""
            loading="lazy"
            className="absolute object-cover"
            style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%`, transform: r.rotate ? `rotate(${r.rotate}deg)` : undefined, boxShadow: r.rotate ? `0 2px 8px ${COVER_INKS.cardShadow}` : undefined }}
          />
        ))
      )}
      {band && <div aria-hidden className="absolute inset-x-0 top-0 h-[24%]" style={{ background: `linear-gradient(${COVER_INKS.band}, transparent)` }} />}
      <div className="absolute inset-x-[5%] top-[3%] text-center" aria-hidden={!!alt}>
        {issueLine && (
          <p className="m-0 truncate" style={{ fontFamily: `"${kicker}", sans-serif`, fontWeight: 700, color: preset.kicker.textColor, fontSize: '4.2cqw', WebkitTextStroke: preset.kicker.textStroke ? `1px ${preset.kicker.textStroke.color}` : undefined, paintOrder: 'stroke fill' }}>
            {issueLine}
          </p>
        )}
        {masthead && (
          <p className="m-0 line-clamp-2 [overflow-wrap:anywhere]" style={{ ...lettering, fontSize: masthead.length > 18 ? '9.5cqw' : '13cqw', lineHeight: title.lineHeight }} dir="auto">
            {masthead}
          </p>
        )}
      </div>
      {!compact && lines.length > 0 && (
        <ul className="absolute bottom-[3%] left-[5%] right-[5%] m-0 list-none space-y-[0.6cqw] p-0" aria-hidden={!!alt}>
          {lines.map((l) => (
            <li key={l} className="truncate" style={{ fontFamily: `"${kicker}", sans-serif`, fontWeight: 700, fontSize: '4cqw', color: COVER_INKS.line, textShadow: `0 1px 3px ${COVER_INKS.halo}` }} dir="auto">
              {l}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default CollectionCover;
