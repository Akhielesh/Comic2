// KitArt (STY-5; style-from-drawings.md § Studio Originals as looks): the small picture of a Studio Original's look on
// the surfaces where a look is offered (a refusal note's closest looks, a chat question's look option). It paints the
// kit's static thumbnail only (public/assets/original-looks/<key>.webp, cut from the kit's crop nearest 4:3), sitting
// on the kit's own measured colours until it decodes, and on those colours alone when the file cannot load. No figure,
// no lettering, no request to the backend. Its alt text names the trait the crop shows ("Texture: cut paper"), never a
// character; pass "" where the surrounding control already names the look.

import React, { useState } from 'react';
import { kitOf, type OriginalStyleKit } from '../../../shared/comic/originalStyles';
import { cn } from '../../../lib/utils';

/** The crop the thumbnail was cut from: the one whose shape is nearest 4:3 (scripts/ops/originalStyleKits.ts). */
export const kitThumbCrop = (kit: OriginalStyleKit) =>
  kit.crops.reduce((best, c) => (Math.abs(Math.log(c.w / c.h / (4 / 3))) < Math.abs(Math.log(best.w / best.h / (4 / 3))) ? c : best), kit.crops[0]!);

/** The kit's own colours as a soft wash (its first measured colours), shown before and instead of the picture. */
export const kitSwatch = (kit: OriginalStyleKit): string => {
  const [a = '#e8e2d6', b = a] = kit.profile.palette;
  return `linear-gradient(135deg, ${a}, ${b})`;
};

export interface KitArtProps {
  /** The kit key ("harbor"); a key with no kit paints nothing. */
  kitKey: string;
  /** Defaults to the thumbnail crop's alt ("Texture: cut paper"); "" when the control around it names the look. */
  alt?: string;
  className?: string;
}

export const KitArt: React.FC<KitArtProps> = ({ kitKey, alt, className }) => {
  const kit = kitOf(kitKey);
  const [failed, setFailed] = useState<string | null>(null);
  if (!kit) return null;
  const label = alt ?? kitThumbCrop(kit).alt;
  const named = label ? { role: 'img' as const, 'aria-label': label } : { 'aria-hidden': true as const };
  if (failed !== kit.thumb) {
    return (
      <img
        key={kit.thumb}
        src={kit.thumb}
        alt={label}
        loading="lazy"
        decoding="async"
        draggable={false}
        data-kit-art={kit.key}
        className={cn('block h-full w-full', !/\bobject-/.test(className || '') && 'object-cover', className)}
        style={{ background: kitSwatch(kit) }}
        onError={() => setFailed(kit.thumb)}
      />
    );
  }
  return <span {...named} data-kit-art={kit.key} data-kit-swatch="" className={cn('block h-full w-full', className)} style={{ background: kitSwatch(kit) }} />;
};

export default KitArt;
