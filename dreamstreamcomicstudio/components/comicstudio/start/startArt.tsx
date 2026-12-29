// The pictures on New comic's chips: a little page of each kind and a moment for each feel (public/assets/comic-start),
// cut and set from the sample comics the app already ships (public/assets/comic-sample). Each is decoration: the control
// around it carries the words. An undecided chip shows a few of its choices together.

import React from 'react';
import type { ComicKind } from '../../../shared/comic/doc';
import type { StartFeelId } from '../../../shared/comic/startLines';
import { cn } from '../../../lib/utils';
import { SHADOW_SOFT } from '../../chat/studioDesign';
import { LookArt } from '../library/LookArt';

const ROOT = '/assets/comic-start';

/** Each file's own pixel size (startArt.test.ts checks them against public/). */
export const FORMAT_ART: Readonly<Record<ComicKind, { src: string; width: number; height: number }>> = {
  strip: { src: `${ROOT}/format-strip.webp`, width: 640, height: 176 },
  comic: { src: `${ROOT}/format-comic.webp`, width: 320, height: 480 },
  manga: { src: `${ROOT}/format-manga.webp`, width: 320, height: 480 },
  webtoon: { src: `${ROOT}/format-webtoon.webp`, width: 240, height: 640 },
  storybook: { src: `${ROOT}/format-storybook.webp`, width: 360, height: 480 }
};
export const FEEL_ART_SIZE = { width: 320, height: 240 } as const;
export const feelArtSrc = (feel: StartFeelId): string => `${ROOT}/feel-${feel}.webp`;

/** A page of this kind, whole, as large as its box allows. */
export const FormatArt: React.FC<{ kind: ComicKind }> = ({ kind }) => {
  const art = FORMAT_ART[kind];
  return (
    <span className="relative block h-full w-full" data-format-art={kind}>
      <span className="absolute inset-0 flex items-center justify-center">
        <img
          src={art.src}
          alt=""
          width={art.width}
          height={art.height}
          loading="lazy"
          decoding="async"
          draggable={false}
          data-comic-art=""
          className={cn('block select-none', SHADOW_SOFT, art.width > art.height ? 'h-auto w-[92%]' : 'h-[90%] w-auto')}
        />
      </span>
    </span>
  );
};

export const FeelArt: React.FC<{ feel: StartFeelId; className?: string }> = ({ feel, className }) => (
  <img
    src={feelArtSrc(feel)}
    alt=""
    {...FEEL_ART_SIZE}
    loading="lazy"
    decoding="async"
    draggable={false}
    data-comic-art=""
    className={cn('block h-full w-full select-none object-cover', className)}
  />
);

/** Undecided: three pages of different kinds, fanned. */
export const FormatFan: React.FC = () => (
  <span className="relative block h-full w-full" data-comic-art="">
    {(['manga', 'comic', 'storybook'] as const).map((kind, i) => (
      <img
        key={kind}
        src={FORMAT_ART[kind].src}
        alt=""
        width={FORMAT_ART[kind].width}
        height={FORMAT_ART[kind].height}
        loading="lazy"
        decoding="async"
        draggable={false}
        className={cn('absolute left-1/2 top-1/2 h-[66%] w-auto select-none', SHADOW_SOFT)}
        style={{ transform: `translate(-50%, -50%) translateX(${(i - 1) * 38}%) rotate(${(i - 1) * 8}deg)` }}
      />
    ))}
  </span>
);

const FOUR = 'grid h-full w-full grid-cols-2 grid-rows-2 overflow-hidden';
/** Undecided: four feels side by side. */
export const FeelMosaic: React.FC = () => (
  <span className={FOUR}>
    {(['funny', 'cozy', 'mysterious', 'exciting'] as const).map((feel) => (
      <FeelArt key={feel} feel={feel} className="min-h-0 min-w-0" />
    ))}
  </span>
);
/** Undecided: four looks side by side. */
export const LookMosaic: React.FC = () => (
  <span className={FOUR}>
    {(['retro-pop', 'manga-screentone', 'watercolor-storybook', 'indie-risograph'] as const).map((id) => (
      <LookArt key={id} presetId={id} size="tile" alt="" className="min-h-0 min-w-0" />
    ))}
  </span>
);

/** A Library book's own picture of its look. */
export const OriginalArt: React.FC<{ src: string }> = ({ src }) => (
  <img src={src} alt="" width={480} height={360} loading="lazy" decoding="async" draggable={false} data-comic-art="" className="block h-full w-full select-none object-cover" />
);

/** Undecided length: a page, a short stack and a taller one. */
export const OpenPages: React.FC<{ small?: boolean }> = ({ small }) => (
  <svg viewBox="0 0 72 44" width={small ? 40 : 84} height={small ? 25 : 52} aria-hidden focusable="false" className="text-[var(--ds-muted)]">
    {[
      [4, 1],
      [24, 2],
      [47, 3]
    ].map(([x, n]) =>
      Array.from({ length: n }, (_, i) => (
        <rect
          key={`${x}-${i}`}
          x={x + (n - 1 - i) * 3}
          y={14 - (n - 1 - i) * 3}
          width={15}
          height={22}
          rx={2}
          style={{ fill: 'var(--ds-surface)' }}
          stroke="currentColor"
          strokeWidth={1.4}
          opacity={i === n - 1 ? 1 : 0.6}
        />
      ))
    )}
  </svg>
);
