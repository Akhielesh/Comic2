// LookArt (stylepick SC-1): the one picture of a look on every surface where a look is chosen (the Style tab, the
// director's "Styles that fit" card, the composer Style panel, a question's preset option, the admin console).
//
// It paints static files only, named by lookSourcesOf (lookSources.ts): the picture is in the first render, with no
// placeholder before it, no library index and no call to the backend (so a style surface never wakes the container).
//   • A look with a real drawing shows it: tile (small), card (the whole sample page, two widths), large.
//   • A look without one, or whose file fails to load, shows its colours and what it is made with (LookColours). Never a
//     drawn stand-in: a made-up thumbnail reads as a picture of the look, and it is not one.
// Phrasing content only (img and span), so it sits in a button or the ds/MediaTile and PresetTile art slot. It fills the
// caller's box (give it `absolute inset-0` or a sized parent); the picture covers the box unless the caller passes its own
// object-fit. The img states its file's own pixel size (lookSources), so a caller with an auto height reserves the file's
// real aspect, and it sits on the look's swatch until the file decodes: never a grey well.

import React, { useState } from 'react';
import { getStylePreset } from '../../../shared/comic/stylePresets';
import { cn } from '../../../lib/utils';
import { LookColours } from './LookColours';
import { lookFileOf, lookSourcesOf, type LookArtSize } from './lookSources';

export type { LookArtSize } from './lookSources';

export interface LookArtProps {
  /** The look (a style preset id). */
  presetId: string;
  size: LookArtSize;
  /** Defaults to "<look name> sample"; pass "" when the surrounding control already names the look. */
  alt?: string;
  /** How wide the picture is drawn, for size "card" (it has two copies to choose from). */
  sizes?: string;
  className?: string;
}

const FILL = 'block h-full w-full';

export const LookArt: React.FC<LookArtProps> = ({ presetId, size, alt, sizes, className }) => {
  const preset = getStylePreset(presetId);
  const file = lookFileOf(lookSourcesOf(presetId), size);
  const src = file?.src;
  // The file that failed: a different look (a new src) tries its own picture again.
  const [failed, setFailed] = useState<string | null>(null);

  if (src && failed !== src) {
    return (
      <img
        key={src}
        src={src}
        srcSet={file?.srcSet}
        sizes={file?.srcSet ? (sizes ?? '320px') : undefined}
        alt={alt ?? (preset ? `${preset.name} sample` : '')}
        width={file?.size?.width}
        height={file?.size?.height}
        loading="lazy"
        decoding="async"
        draggable={false}
        data-look-art="art"
        data-look={presetId}
        className={cn(FILL, !/\bobject-/.test(className || '') && 'object-cover', className)}
        style={preset || file?.focus ? { background: preset?.swatch, objectPosition: file?.focus } : undefined}
        onError={() => setFailed(src)}
      />
    );
  }

  if (preset) return <LookColours preset={preset} label={alt ?? `${preset.name} colours`} className={className} />;

  return (
    <span
      {...(alt ? { role: 'img' as const, 'aria-label': alt } : { 'aria-hidden': true as const })}
      data-look-art="none"
      data-look={presetId}
      className={cn(FILL, 'rounded-[inherit] border border-[var(--ds-hairline)] bg-[var(--ds-well)]', className)}
    />
  );
};

export default LookArt;
