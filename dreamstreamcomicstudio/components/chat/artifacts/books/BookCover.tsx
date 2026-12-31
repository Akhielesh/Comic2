// A book as it lies on a table: its own cover, or, when the catalogue has no picture, its title set in type on a tint that
// is always the same for that book. Both have the same size, spine and edge, so a wall of them is one wall.
import React from 'react';
import { cn } from '../../../../lib/utils';
import { titleKey } from '../../../../shared/books/match';
import { coverUrl } from '../../../../shared/books/ways';
import { RevealImage } from '../../../ds/CoverImage';
import { HUE_MARK, HUE_SOFT_BG, INK, MUTED } from '../../studioDesign';

/** 0 to 6: the tint of a title, the same wherever it stands. */
export const bookHue = (title: string): number => {
  let h = 7;
  for (const c of titleKey(title)) h = (h * 31 + c.codePointAt(0)!) >>> 0;
  return h % 7;
};

/** mark and small are too narrow for words and carry the title's first letter; the title always stands beside them. */
export type CoverSize = 'mark' | 'small' | 'wall' | 'large';

/** Set as large as its longest word allows: a share of the cover's own width, never under 12 px. */
const titleType = (title: string): React.CSSProperties => {
  const longest = Math.max(4, ...title.split(/[\s-]+/).map((w) => w.length));
  return { fontSize: `clamp(0.75rem, ${Math.min(15, 128 / longest).toFixed(1)}cqw, 1.625rem)`, lineHeight: 1.2 };
};

export const BookCover: React.FC<{ title: string; by?: string; cover?: number; size?: CoverSize; priority?: boolean; className?: string }> = ({ title, by, cover, size = 'wall', priority, className }) => {
  const hue = bookHue(title);
  const band = titleKey(title).length % 3;
  const words = title.split(/:\s/)[0];
  const set = (
    <span className={cn('absolute inset-0 flex flex-col overflow-hidden', HUE_SOFT_BG[hue])}>
      <span className={cn('absolute inset-x-0', HUE_MARK.dot[hue], band === 0 ? 'top-0 h-[7%]' : band === 1 ? 'bottom-0 h-1/4' : 'top-0 h-1/5')} />
      {size === 'mark' || size === 'small' ? (
        <span className={cn('absolute left-[22%] font-semibold leading-none', band === 1 ? 'top-[12%]' : 'bottom-[10%]', size === 'mark' ? 'text-base' : 'text-2xl', INK)}>{[...titleKey(title)][0]?.toUpperCase()}</span>
      ) : (
        <span className={cn('flex min-h-0 flex-1 flex-col gap-1 p-[8%] pl-[12%]', band === 0 ? 'pt-[18%]' : band === 2 ? 'pt-[40%]' : 'pb-[42%]')}>
          <span className={cn('relative line-clamp-5 text-pretty font-semibold tracking-[-0.01em] [hyphens:auto] [overflow-wrap:anywhere]', INK)} style={titleType(words)}>{words}</span>
          {by ? <span className={cn('relative line-clamp-2 text-xs leading-4', MUTED)}>{by}</span> : null}
        </span>
      )}
    </span>
  );
  const src = coverUrl(cover, size === 'large' ? 'L' : 'M');
  return (
    <span aria-hidden className={cn('book-cover relative block aspect-[2/3] w-full overflow-hidden', className)}>
      {/* The type stands first, so a cover says which book it is before its picture has come, and when it never does. */}
      {set}
      {src ? <RevealImage src={src} revealKey={`${cover}-${size}`} alt="" fit="cover" priority={priority} referrerPolicy="no-referrer" fallback={null} /> : null}
    </span>
  );
};
