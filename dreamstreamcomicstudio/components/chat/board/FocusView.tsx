// One tile, in full: the whole card, with room to read and use it.
import React from 'react';
import { Pencil, RefreshCw } from 'lucide-react';
import type { BoardTile } from '../../../shared/board/types';
import { cn } from '../../../lib/utils';
import { Dialog, DialogContent, DialogHeader, DialogTitle, IconButton } from '../../ds';
import { CLIP_TEXT, MUTED, WRAP_TEXT } from '../studioDesign';
import { Ago } from './Ago';
import { Card, OwnContent, canEditTile, canRefreshTile, isLiveTile } from './BoardTile';
import type { BoardActions } from './boardActions';
import { TileFrameContext, useTileFrame } from './data/parts';
import { BARE_CARD } from './TileShell';
import { whyHere } from './TileMenu';
import { useTileLive } from './tileStore';
import { loadingWords, tileName } from './tileWords';
import { TileLoading, TileNotice } from './tiles/TileState';

export const FocusView: React.FC<{ tile: BoardTile; locked: boolean; actions: BoardActions; onClose: () => void }> = ({ tile, locked, actions, onClose }) => {
  const live = useTileLive(tile.id);
  const name = tileName(tile);
  const busy = live.phase === 'loading';
  const { frame, headerRef, metaRef, actionsRef } = useTileFrame(name);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="lg" aria-describedby={undefined} className="max-w-3xl p-0 sm:p-0">
        <DialogHeader className="px-5 pb-0 pt-5">
          <div ref={headerRef} className="relative flex min-w-0 items-center gap-2 pr-8">
            <DialogTitle className={cn('min-w-0', WRAP_TEXT)}>{name}</DialogTitle>
            <span ref={metaRef} className={cn('text-[13px] leading-5 empty:hidden', MUTED, CLIP_TEXT)} />
            <span ref={actionsRef} className="flex shrink-0 items-center empty:hidden" />
            {canRefreshTile(tile) && (
              <IconButton size="sm" label="Refresh" disabled={busy} onClick={() => actions.refresh(tile.id)}>
                <RefreshCw className={cn(busy && 'animate-spin motion-reduce:animate-none')} />
              </IconButton>
            )}
            {!locked && canEditTile(tile) && (
              <IconButton size="sm" label="Edit" onClick={() => actions.edit(tile.id)}>
                <Pencil />
              </IconButton>
            )}
          </div>
          <p className={cn('m-0 text-xs leading-4', MUTED, WRAP_TEXT)}>
            {isLiveTile(tile) && live.asOf && <Ago iso={live.asOf} prefix="Updated " className="mr-2" />}
            {tile.why && whyHere(tile)}
          </p>
          {live.failure && live.artifact && (
            <p role="alert" className={cn('m-0 text-[13px] leading-5 text-[var(--ds-ink)]', WRAP_TEXT)}>
              Couldn’t refresh. {live.failure.text}
            </p>
          )}
        </DialogHeader>
        <div className="flex min-h-40 min-w-0 flex-col pb-2">
          {!isLiveTile(tile) ? (
            <TileFrameContext.Provider value={frame}>
              <OwnContent full tile={tile} size="xl" w={6} h={2} cols={6} actions={actions} round={live.round ?? 0} />
            </TileFrameContext.Provider>
          ) : live.artifact ? (
            <div className={BARE_CARD}>
              <Card artifact={live.artifact} density="detailed" />
            </div>
          ) : live.failure ? (
            <div className="flex flex-1 flex-col px-5 pb-3">
              <TileNotice tone="alert" title={`Could not load ${name}`} text={live.failure.text} actions={[{ label: 'Retry', onClick: () => actions.refresh(tile.id) }]} />
            </div>
          ) : (
            <div className="flex min-h-64 flex-1 flex-col px-5 pb-3">
              <TileLoading words={loadingWords(tile)} size="xl" since={live.since} />
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};
