// One tile. It listens to its own state only, so a refresh of one tile renders one card.
import React, { memo, useLayoutEffect, useRef } from 'react';
import type { ChatArtifact } from '../../../apiTypes';
import type { BoardSection, BoardTile as Tile, TileDensity, TileSize } from '../../../shared/board/types';
import { tileIdentityOf } from '../../../shared/board/ops';
import { placesAway } from '../../../shared/places/keep';
import { PINNED_TILE, tileRefreshMs } from '../../../services/customDashboards';
import { cn } from '../../../lib/utils';
import { isStale, useRefreshWhenStale } from '../../ds';
import { CLIP_TEXT, FOCUS_RING, MUTED, TWO_LINE_TEXT } from '../studioDesign';
import { renderArtifactNode } from '../artifacts/ChatArtifacts';
import { DensityProvider } from '../artifacts/kit';
import { TRIP_TILE } from '../../../services/board/tripBoard';
import { AI_CHAT_TILE, CALENDAR_TILE, EMAIL_COMPOSE_TILE, EMAIL_TILE, EMBED_TILE, GAME_TILE } from '../widgetCatalog';
import type { BoardActions } from './boardActions';
import { PersonalTile } from './data/PersonalTile';
import { PERSONAL_TOOLS } from './data/personalTiles';
import { FaceView } from './FaceView';
import { faceOf, sinceWords } from './tileFace';
import { densityFor, isWide, roomSize, type BoardCols } from './tileSizes';
import { tileStore, useTileLive, type TileLive } from './tileStore';
import { loadingWords, tileName } from './tileWords';
import { BARE_CARD, CardWindow, TileShell } from './TileShell';
import { AiChatTile } from './tiles/AiChatTile';
import { CalendarTile } from './tiles/CalendarTile';
import { EmailComposeTile, EmailTile } from './tiles/EmailTile';
import { EmbedTile, VideoPoster } from './tiles/EmbedTile';
import { GameTile } from './tiles/GameTile';
import { TileLoading, TileNotice } from './tiles/TileState';
import { TripBoardTile } from './tiles/TripBoardTile';

const OWN_CONTENT = new Set<string>([AI_CHAT_TILE, PINNED_TILE, EMBED_TILE, GAME_TILE, EMAIL_TILE, EMAIL_COMPOSE_TILE, CALENDAR_TILE, TRIP_TILE, ...PERSONAL_TOOLS]);

/** True for a tile whose content comes from a live tool, read through the tile store. */
export const isLiveTile = (tile: Pick<Tile, 'tool'>): boolean => !OWN_CONTENT.has(tile.tool);

export const Card = memo<{ artifact: ChatArtifact; density: TileDensity }>(function Card({ artifact, density }) {
  const card = renderArtifactNode(artifact);
  if (card) return <DensityProvider value={density}>{card}</DensityProvider>;
  // An empty tile looks broken; say what happened instead.
  return (
    <div className={PAD}>
      <TileNotice title="Nothing to show" text="This kind of card cannot be shown on a board yet." />
    </div>
  );
});

/** Keeps a tile fresh: on first view, and on a return once it is older than its kind goes stale. Never on a clock. */
const KeepFresh: React.FC<{ target: React.RefObject<HTMLElement | null>; tile: Tile; lastAt?: string }> = ({ target, tile, lastAt }) => {
  useRefreshWhenStale(target, { lastAt, staleAfterMs: tileRefreshMs(tile.tool), refresh: () => void tileStore.read(tile.id, tile) });
  return null;
};

const NOTE = 'mx-3 mb-2 flex min-h-5 shrink-0 items-center gap-2 text-xs leading-4';
const LINK = cn('shrink-0 rounded-[var(--ds-radius-sm)] text-xs font-medium text-[var(--ds-ink)] underline underline-offset-2 coarse:min-h-[var(--ds-density-touch)] coarse:px-1', FOCUS_RING);

const LiveNote: React.FC<{ tile: Tile; live: TileLive; locked: boolean; actions: BoardActions }> = ({ tile, live, locked, actions }) => {
  if (live.previous && live.phase === 'loading')
    return (
      <p role="status" className={cn(NOTE, MUTED)}>
        <span className={cn('ds-shimmer-text', CLIP_TEXT)}>Loading {tileName(tile)}</span>
      </p>
    );
  if (live.previous && live.failure)
    return (
      <div role="alert" className={NOTE}>
        <span className={cn('flex-1 text-[var(--ds-ink)]', TWO_LINE_TEXT)}>
          Could not load {tileName(tile)}. {live.failure.text}
        </span>
        {!locked && (
          <>
            <button type="button" className={LINK} onClick={() => actions.keepPrevious(tile.id)}>
              Keep {live.previous.label || 'the old one'}
            </button>
            <button type="button" className={LINK} onClick={() => actions.edit(tile.id)}>
              Edit
            </button>
          </>
        )}
      </div>
    );
  if (live.failure && live.asOf)
    return (
      <div role="alert" className={NOTE} title={live.failure.text}>
        <span className={cn('flex-1', CLIP_TEXT, MUTED)}>Couldn’t refresh. Showing {sinceWords(live.asOf, new Date())} data</span>
        <button type="button" className={LINK} onClick={() => actions.refresh(tile.id)}>
          Retry
        </button>
      </div>
    );
  if (live.change)
    return (
      <p key={live.changes} role="status" className={cn(NOTE, 'ds-fade-in', MUTED)}>
        <span className={CLIP_TEXT}>{live.change.text}</span>
      </p>
    );
  return null;
};

export interface BoardTileProps {
  tile: Tile;
  size: TileSize;
  /** The space it really got, in cells: a tile can be widened to close a gap. */
  w: number;
  h: number;
  cols: BoardCols;
  sections: readonly BoardSection[];
  locked: boolean;
  actions: BoardActions;
}

const PAD = 'flex min-h-0 flex-1 flex-col px-3 pb-3';

const LiveTile: React.FC<BoardTileProps> = ({ tile, size, w, h, cols, sections, locked, actions }) => {
  const root = useRef<HTMLElement>(null);
  const live = useTileLive(tile.id);
  const identity = tileIdentityOf(tile);
  const aimed = useRef<string | null>(null);

  useLayoutEffect(() => {
    const edited = aimed.current !== null && aimed.current !== identity;
    aimed.current = identity;
    tileStore.aim(tile.id, tile);
    // Someone just pointed this tile at something else and is waiting for it: read now, on screen or not.
    if (edited) {
      const now = tileStore.get(tile.id);
      if (now.phase !== 'ready' || isStale(now.asOf, tileRefreshMs(tile.tool))) void tileStore.read(tile.id, tile);
    }
    // The identity is what decides; the object is new after any board change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tile.id, identity]);

  const name = tileName(tile);
  const known = live.key === identity ? live : undefined;
  // A card without what its service only lends is read again when the board is opened, however new it is.
  const old = !!known?.previous || placesAway(known?.artifact);
  const face = known?.artifact && (size === 's' || size === 'm') ? faceOf(known.artifact) : null;
  const wide = isWide(w, cols, size);
  const density = densityFor(size);

  let body: React.ReactNode = null;
  if (known?.artifact) {
    body = (
      <div className={cn('flex min-h-0 flex-1 flex-col transition-opacity duration-[var(--ds-motion-slow)] motion-reduce:transition-none', known.previous && 'opacity-50')}>
        {face ? (
          <button type="button" onClick={() => actions.open(tile.id)} aria-label={`Open ${name}`} className={cn(PAD, 'cursor-pointer text-left', known.failure || known.change ? 'pb-1' : '', FOCUS_RING, 'focus-visible:-outline-offset-2')}>
            <FaceView face={face} wide={wide} across={cols > 2 && w === cols} tall={h > 1} snug={!!known.change || !!known.failure} pulse={known.change ? known.changes : 0} />
          </button>
        ) : (
          <CardWindow scroll={size === 'xl'} name={name} onOpen={() => actions.open(tile.id)}>
            <Card artifact={known.artifact} density={density} />
          </CardWindow>
        )}
      </div>
    );
  } else if (known?.phase === 'failed' && known.failure) {
    const { fix, text } = known.failure;
    const retry = { label: 'Retry', onClick: () => actions.refresh(tile.id) };
    const edit = { label: 'Edit', onClick: () => actions.edit(tile.id) };
    body = (
      <div className={PAD}>
        <TileNotice tone="alert" title={`Could not load ${name}`} text={text} actions={locked ? [retry] : fix === 'edit' ? [edit, retry] : [retry, edit]} />
      </div>
    );
  } else if (known?.phase === 'loading') {
    body = (
      <div className={PAD}>
        <TileLoading words={loadingWords(tile)} size={size} since={known.since} />
      </div>
    );
  }

  return (
    <TileShell
      ref={root}
      tile={tile}
      size={size}
      sections={sections}
      locked={locked}
      narrow={cols === 2 && w === 1}
      actions={actions}
      canRefresh
      canEdit
      asOf={known?.previous ? undefined : known?.asOf}
      busy={known?.phase === 'loading' && !!known.artifact}
      live={known?.failure || known?.previous ? undefined : face?.live ?? (known?.artifact ? faceOf(known.artifact)?.live : undefined)}
      changes={known?.changes}
      note={known?.artifact ? <LiveNote tile={tile} live={known} locked={locked} actions={actions} /> : null}
    >
      {known && known.phase !== 'opening' && <KeepFresh target={root} tile={tile} lastAt={old ? undefined : known.asOf} />}
      {body}
    </TileShell>
  );
};

export interface OwnContentProps extends Pick<BoardTileProps, 'tile' | 'size' | 'w' | 'h' | 'cols' | 'actions'> {
  round: number;
  /** In the focus view the page scrolls, so nothing is cut. */
  full?: boolean;
}

/** Tiles that load or draw themselves: mail, calendar, a video, a game, a pinned card, the person's own data. */
export const OwnContent: React.FC<OwnContentProps> = ({ tile, size, w, h, cols, actions, round, full = false }) => {
  const name = tileName(tile);
  const density = full ? 'detailed' : densityFor(size);
  const open = () => actions.open(tile.id);
  const windowed = (node: React.ReactNode) => (
    <DensityProvider value={density}>
      {full ? (
        <div className={BARE_CARD}>{node}</div>
      ) : (
        <CardWindow scroll={size === 'xl'} name={name} onOpen={open}>
          {node}
        </CardWindow>
      )}
    </DensityProvider>
  );
  if (PERSONAL_TOOLS.has(tile.tool)) {
    const drawn = full ? 'xl' : roomSize(size, w, h, cols);
    return <PersonalTile tile={tile} size={drawn} density={full ? density : densityFor(drawn)} onImport={actions.importData} />;
  }
  switch (tile.tool) {
    case PINNED_TILE: {
      if (!tile.snapshot)
        return (
          <div className={PAD}>
            <TileNotice title="This card is empty" text="Pin it again from the chat it came from." />
          </div>
        );
      const face = !full && (size === 's' || size === 'm') ? faceOf(tile.snapshot) : null;
      if (!face) return windowed(<Card artifact={tile.snapshot as ChatArtifact} density={density} />);
      return (
        <button type="button" onClick={open} aria-label={`Open ${name}`} className={cn(PAD, 'cursor-pointer text-left', FOCUS_RING, 'focus-visible:-outline-offset-2')}>
          <FaceView face={face} wide={isWide(w, cols, size)} across={cols > 2 && w === cols} tall={h > 1} pulse={0} />
        </button>
      );
    }
    case TRIP_TILE:
      return <TripBoardTile tile={tile} wide={isWide(w, cols, size)} across={cols > 2 && w === cols} tall={h > 1} full={full} actions={actions} />;
    case EMAIL_TILE:
      return <EmailTile tile={tile} size={size} round={round} onConnect={actions.connect} frame={windowed} />;
    case CALENDAR_TILE:
      return <CalendarTile tile={tile} size={size} round={round} onConnect={actions.connect} frame={windowed} />;
    case EMAIL_COMPOSE_TILE:
      return windowed(<EmailComposeTile tile={tile} />);
    case GAME_TILE:
      return windowed(<GameTile tile={tile} />);
    case EMBED_TILE:
      return (
        <div className={cn(PAD, full && 'aspect-video')}>
          {full ? <EmbedTile tile={tile} play /> : size === 's' || size === 'm' ? <VideoPoster tile={tile} narrow={cols === 2 && w === 1} onPlay={open} /> : <EmbedTile tile={tile} />}
        </div>
      );
    default:
      return (
        <div className={cn(PAD, full && 'min-h-72')}>
          <AiChatTile />
        </div>
      );
  }
};

/** True for a tile that can be asked to load again. */
export const canRefreshTile = (tile: Pick<Tile, 'tool'>): boolean => isLiveTile(tile) || tile.tool === EMAIL_TILE || tile.tool === CALENDAR_TILE;
export const canEditTile = (tile: Pick<Tile, 'tool'>): boolean => tile.tool !== PINNED_TILE && tile.tool !== AI_CHAT_TILE && tile.tool !== TRIP_TILE;

const USED_AGAIN_MS = 30 * 60_000;
/** When each of the person's own tiles last counted as opened: ticking ten things off is one visit, not ten. */
const usedAt = new Map<string, number>();

const OwnTile: React.FC<BoardTileProps> = ({ tile, size, w, h, cols, sections, locked, actions }) => {
  const live = useTileLive(tile.id);
  const noteUse = (event: React.MouseEvent) => {
    if (!(event.target as Element).closest?.('button, input, textarea, a, [role="checkbox"], [role="button"]')) return;
    const now = Date.now();
    if (now - (usedAt.get(tile.id) ?? 0) < USED_AGAIN_MS) return;
    usedAt.set(tile.id, now);
    actions.used(tile.id);
  };
  const content = <OwnContent tile={tile} size={size} w={w} h={h} cols={cols} actions={actions} round={live.round ?? 0} />;
  return (
    <TileShell tile={tile} size={size} sections={sections} locked={locked} narrow={cols === 2 && w === 1} actions={actions} canRefresh={canRefreshTile(tile)} canEdit={canEditTile(tile)}>
      {PERSONAL_TOOLS.has(tile.tool) ? (
        <div className="contents" onClickCapture={noteUse}>
          {content}
        </div>
      ) : (
        content
      )}
    </TileShell>
  );
};

export const BoardTile = memo<BoardTileProps>(function BoardTile(props) {
  return isLiveTile(props.tile) ? <LiveTile {...props} /> : <OwnTile {...props} />;
});
