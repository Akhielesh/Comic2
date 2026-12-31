import React from 'react';
import { ExternalLink, Play } from 'lucide-react';
import type { BoardTile } from '../../../../shared/board/types';
import { cn } from '../../../../lib/utils';
import { FOCUS_RING, MUTED, RADIUS_CONTROL, TWO_LINE_TEXT } from '../../studioDesign';
import { safeHref } from '../../artifacts/kit';
import { toVideoEmbed } from '../../videoEmbed';
import { TileNotice } from './TileState';

const urlOf = (tile: BoardTile) => (typeof tile.args.url === 'string' ? tile.args.url : '');

/** A small tile is too low for a player: it shows the picture, and Play opens the video in full. */
export const VideoPoster: React.FC<{ tile: BoardTile; narrow: boolean; onPlay: () => void }> = ({ tile, narrow, onPlay }) => {
  const embed = toVideoEmbed(urlOf(tile));
  if (!embed) return <EmbedTile tile={tile} />;
  const name = tile.label || 'Video';
  return (
    <button type="button" onClick={onPlay} aria-label={`Play ${name}`} className={cn('flex min-h-0 min-w-0 flex-1 items-stretch gap-3 text-left', RADIUS_CONTROL, FOCUS_RING)}>
      <span className={cn('relative flex h-full items-center justify-center overflow-hidden bg-black', RADIUS_CONTROL, narrow ? 'w-full' : 'aspect-video')}>
        {embed.provider === 'youtube' && <img src={`https://i.ytimg.com/vi/${embed.id}/mqdefault.jpg`} alt="" loading="lazy" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover" />}
        <span className="relative flex size-10 items-center justify-center rounded-full bg-black/70 text-white">
          <Play className="ml-0.5 size-4 fill-current" aria-hidden="true" />
        </span>
      </span>
      {!narrow && (
        <span className="flex min-w-0 flex-1 flex-col">
          <span className={cn('text-[13px] font-medium leading-5 text-[var(--ds-ink)]', TWO_LINE_TEXT)}>{name}</span>
          <span className={cn('text-xs leading-5', MUTED)}>{embed.provider === 'youtube' ? 'YouTube' : 'Vimeo'}</span>
        </span>
      )}
    </button>
  );
};

/** A video that plays in place when pressed. Boards hold several, so none starts by itself; `play` is for the one just opened. */
export const EmbedTile: React.FC<{ tile: BoardTile; play?: boolean }> = ({ tile, play = false }) => {
  const url = urlOf(tile);
  const embed = url ? toVideoEmbed(url) : null;
  if (embed) {
    const src = embed.provider === 'youtube' ? `https://www.youtube-nocookie.com/embed/${embed.id}?rel=0&modestbranding=1${play ? '&autoplay=1' : ''}` : `https://player.vimeo.com/video/${embed.id}${play ? '?autoplay=1' : ''}`;
    return (
      <div className={cn('min-h-0 flex-1 overflow-hidden bg-black', RADIUS_CONTROL)}>
        <iframe
          src={src}
          title={tile.label || 'Video'}
          loading="lazy"
          // The player is told which site shows it, never which page of it. Without that it refuses to play.
          referrerPolicy="strict-origin-when-cross-origin"
          allow="autoplay; accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
          allowFullScreen
          className="h-full w-full border-0"
        />
      </div>
    );
  }
  const href = safeHref(url);
  if (!href) return <TileNotice title="No link yet" text="Edit this tile and paste a video link." />;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={cn('flex items-start gap-1.5 self-start text-[13px] leading-5 text-[var(--ds-ink)] underline underline-offset-2', FOCUS_RING)}>
      <span className={TWO_LINE_TEXT}>{url}</span>
      <ExternalLink className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
    </a>
  );
};
