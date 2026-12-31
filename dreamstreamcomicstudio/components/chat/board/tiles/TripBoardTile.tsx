// A researched trip on a board. Extra large it is not a tile at all: it is the page, full width above the other tiles.
// In any smaller size it is an ordinary tile with the dates, the price and the picks, and opens in full.
import React, { Suspense, lazy, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Check, Info, Luggage } from 'lucide-react';
import type { BoardSection, BoardTile } from '../../../../shared/board/types';
import { sizeOf } from '../../../../shared/board/tileKinds';
import { whenWords } from '../../../../shared/board/data/tripBoard';
import type { DatasetOf } from '../../../../shared/board/data/types';
import { claimBoards } from '../../../../services/customDashboards';
import { getDataset } from '../../../../services/board/datasets';
import { asOnScreen, lentFacts, useLentFacts } from '../../../../services/board/lentFacts';
import { TRIP_TILE, claimTripsOf, savePicksToTrip, useTripBoard, useTripInMine, type PicksResult, type TripBoardState } from '../../../../services/board/tripBoard';
import { cn } from '../../../../lib/utils';
import { Button, ErrorBoundary } from '../../../ds';
import { FOCUS_RING, MUTED, WRAP_TEXT } from '../../studioDesign';
import type { BoardActions } from '../boardActions';
import { agedBoard } from '../../trip/seek';
import { FaceView } from '../FaceView';
import { tripFace } from '../tileFace';
import { TileMenu } from '../TileMenu';
import { tileName } from '../tileWords';
import { TileLoading, TileNotice, TilePad } from './TileState';
import { TripGlance } from './TripGlance';

const TripBoardView = lazy(() => import('../../trip/TripBoardView').then((m) => ({ default: m.TripBoardView })));

/** True for a tile that is drawn as the board's page instead of in the grid. */
export const isTripPage = (tile: BoardTile): boolean => tile.tool === TRIP_TILE && sizeOf(tile) === 'xl';

// ------------------------------------------------------------ what it says ------

interface Line { key: string; text: string; action?: { label: string; onClick: () => void } }

/** What to know before the plan itself: dates still open, a lock, marks that lost their place, a change that was not stored. */
const linesFor = (trip: TripBoardState): Line[] => {
  const { board, when, lost } = trip;
  if (!board || !when) return [];
  const gone = [...lost.picks.map((p) => p.title), ...lost.notes.map((n) => `${n.title} (your note: ${n.text})`)];
  const locked = trip.locked ? 'This board is locked. You can look at other dates, but nothing is written down.' : '';
  return [
    ...(trip.unsaved ? [{ key: 'unsaved', text: 'This browser would not store your last change. It is kept in this tab only.' }] : []),
    ...(locked ? [{ key: 'locked', text: locked }] : []),
    ...(trip.dates === 'open' && !locked ? [{ key: 'dates', text: `Shown for ${whenWords(when)}, until you choose.`, action: { label: 'Use these dates', onClick: () => trip.setWhen(when) } }] : []),
    ...(gone.length ? [{ key: 'gone', text: `The newest research no longer has ${gone.length === 1 ? 'one thing' : `${gone.length} things`} you marked: ${gone.join(', ')}.`, ...(trip.clearLost ? { action: { label: 'Clear', onClick: trip.clearLost } } : {}) }] : [])
  ];
};

const Lines: React.FC<{ trip: TripBoardState; className?: string }> = ({ trip, className }) => {
  const lines = linesFor(trip);
  if (!lines.length) return null;
  return (
    <ul className={cn('m-0 flex min-w-0 list-none flex-col gap-1.5 p-0', className)}>
      {lines.map((l) => (
        <li key={l.key} className="flex min-w-0 items-start gap-2 text-[13px] leading-5 text-[var(--ds-ink)]">
          <Info aria-hidden="true" className={cn('mt-0.5 size-4 shrink-0', MUTED)} />
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
            <p className={cn('m-0 min-w-0', WRAP_TEXT)}>{l.text}</p>
            {l.action && (
              <button type="button" onClick={l.action.onClick} className={cn('shrink-0 rounded-[var(--ds-radius-sm)] font-medium underline underline-offset-2 coarse:-my-3 coarse:min-h-[var(--ds-density-touch)]', FOCUS_RING)}>
                {l.action.label}
              </button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
};

/** One tap: the bookings to make, the days and the costs go into the person's own trip. Pressing it again brings that up to date. */
const SaveToMine: React.FC<{ tile: BoardTile; boardId: string; trip: TripBoardState; onSaved: (result: PicksResult) => void }> = ({ tile, boardId, trip, onSaved }) => {
  const mine = useTripInMine(tile.datasetId);
  if (!tile.datasetId || trip.locked) return null;
  if (mine === 'same')
    return (
      <p className={cn('m-0 flex items-center gap-1.5 text-[13px] leading-5', MUTED)}>
        <Check aria-hidden="true" className="size-4 shrink-0" />
        In your trip
      </p>
    );
  return (
    <Button variant="outline" size="sm" onClick={() => onSaved(savePicksToTrip(tile.datasetId!, boardId))}>
      <Luggage />
      {mine === 'behind' ? 'Update my trip' : trip.edits.picked.size ? 'Save my picks to my trip' : 'Save this plan to my trip'}
    </Button>
  );
};

/** A trip that cannot be drawn takes only its own place: the other tiles stay, and it can be tried again or taken off. */
const Guarded: React.FC<{ /** What it was drawn from: something new is drawn again. */ of: unknown; /** Only where nothing else on the screen can do it. */ onRemove?(): void; children: React.ReactNode }> = ({ of, onRemove, children }) => (
  <ErrorBoundary
    resetKeys={[of]}
    onError={(error) => console.warn(`[board] could not draw "${TRIP_TILE}":`, error)}
    fallback={({ reset }) => (
      <TilePad>
        <TileNotice
          tone="alert"
          title="This trip could not be shown"
          text="Everything else on the board still works. If it does not open, the chat it came from can plan it again."
          actions={[{ label: 'Try again', primary: true, onClick: reset }, ...(onRemove ? [{ label: 'Remove it from this board', onClick: onRemove }] : [])]}
        />
      </TilePad>
    )}
  >
    {children}
  </ErrorBoundary>
);

const Waiting: React.FC = () => <TileLoading words="Getting your trip" size="l" />;

/** Everything about the trip, or why it cannot be shown. */
const Plan: React.FC<{ tile: BoardTile; boardId?: string; trip: TripBoardState; locked: boolean; actions: BoardActions }> = ({ tile, boardId, trip, locked, actions }) => {
  // What a map service lends is asked for today, so only what the board itself holds has an age.
  const dated = useMemo(() => trip.board && agedBoard(trip.board), [trip.board]);
  const board = useLentFacts(dated, trip.when, true);
  if (trip.status === 'loading') return <Waiting />;
  if (trip.status === 'waiting')
    return (
      <TileNotice
        title="This trip was saved before you signed in"
        text="Keep it, and it goes to your account with its board."
        actions={[{ label: 'Keep this trip', primary: true, onClick: () => {
          claimTripsOf({ tiles: [tile] });
          if (boardId) claimBoards([boardId]);
        } }]}
      />
    );
  if (trip.status === 'missing' || !board || !trip.when)
    return (
      <TileNotice
        title="This trip is not on this device"
        text="It may still be on its way from your account, or it was removed. Opening the chat it came from lets you save it again."
        actions={locked ? [] : [{ label: 'Remove it from this board', onClick: () => actions.remove(tile.id) }]}
      />
    );
  return (
    <Guarded of={trip.board}>
      <Suspense fallback={<Waiting />}>
        <TripBoardView board={board} when={trip.when} onWhen={trip.setWhen} edits={trip.edits} mode="page" />
      </Suspense>
    </Guarded>
  );
};

// ---------------------------------------------------------------- the page ------

/** What the bar at the top of the board covers, so what sticks inside the trip sticks under it. On a phone the bar is at the bottom. */
const useBarHeight = (inside: React.RefObject<HTMLElement | null>): number => {
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const bar = inside.current?.closest('[data-board-scroller]')?.querySelector<HTMLElement>('[data-board-bar]');
    if (!bar) return;
    const read = () => setHeight(getComputedStyle(bar).position === 'sticky' ? bar.offsetHeight : 0);
    read();
    window.addEventListener('resize', read);
    const watcher = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read);
    watcher?.observe(bar);
    return () => {
      window.removeEventListener('resize', read);
      watcher?.disconnect();
    };
  }, [inside]);
  return height;
};

export interface TripPageProps {
  tile: BoardTile;
  boardId: string;
  sections: readonly BoardSection[];
  locked: boolean;
  lit: boolean;
  actions: BoardActions;
  onSaved: (result: PicksResult) => void;
}

const Page: React.FC<TripPageProps> = ({ tile, boardId, sections, locked, lit, actions, onSaved }) => {
  const root = useRef<HTMLElement>(null);
  const trip = useTripBoard(tile.datasetId, boardId);
  const bar = useBarHeight(root);
  const name = tileName(tile);
  return (
    <section
      ref={root}
      aria-label={name}
      data-tile-id={tile.id}
      data-lit={lit || undefined}
      style={{ '--trip-top': `${bar}px` } as React.CSSProperties}
      className={cn('min-w-0 pb-8', lit && 'outline outline-2 outline-offset-4 outline-[color:var(--ds-focus)]')}
    >
      <div className="mb-4 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
        <Lines trip={trip} className="flex-1 basis-72" />
        <div className="flex w-full flex-wrap items-center justify-between gap-1 [&>:last-child]:ms-auto sm:ms-auto sm:w-auto">
          {trip.status === 'ready' && <SaveToMine tile={tile} boardId={boardId} trip={trip} onSaved={onSaved} />}
          <TileMenu tile={tile} size="xl" sections={sections} locked={locked} canRefresh={false} canEdit={false} actions={actions} />
        </div>
      </div>
      <Plan tile={tile} boardId={boardId} trip={trip} locked={locked} actions={actions} />
    </section>
  );
};

export const TripPage: React.FC<TripPageProps> = (props) => (
  <Guarded of={props.tile} onRemove={props.locked ? undefined : () => props.actions.remove(props.tile.id)}>
    <Page {...props} />
  </Guarded>
);

// ---------------------------------------------------------------- the tile ------

export interface TripTileProps {
  tile: BoardTile;
  /** Half the board or more, the whole width, two rows or more: how much of the facts fits. */
  wide: boolean;
  across: boolean;
  tall: boolean;
  /** Opened in full, where nothing is cut. */
  full: boolean;
  actions: BoardActions;
}

const Tile: React.FC<TripTileProps> = ({ tile, wide, across, tall, full, actions }) => {
  const trip = useTripBoard(tile.datasetId);
  // The same trip may stand open on a page of its own, with fares that are only lent: the tile counts what it counts.
  useSyncExternalStore(lentFacts.subscribe, lentFacts.version, lentFacts.version);
  if (full)
    return (
      <div className="min-w-0 px-5 pb-5">
        <Lines trip={trip} className="pb-4" />
        <Plan tile={tile} trip={trip} locked={trip.locked} actions={actions} />
      </div>
    );
  const saved = tile.datasetId ? getDataset(tile.datasetId) : null;
  const data = trip.status === 'ready' && saved?.kind === 'tripboard' ? asOnScreen((saved as DatasetOf<'tripboard'>).data) : null;
  const face = data && tripFace(data);
  if (!face)
    return (
      <TilePad>
        <Plan tile={tile} trip={trip} locked={trip.locked} actions={actions} />
      </TilePad>
    );
  // Two rows hold more than six figures: the dates move here, and the picks are named.
  if (tall && data && trip.board && trip.when) return <TripGlance trip={{ ...trip, board: trip.board, when: trip.when }} saved={data} onOpen={() => actions.open(tile.id)} />;
  return (
    <button type="button" onClick={() => actions.open(tile.id)} aria-label={`Open ${tileName(tile)}`} className={cn('flex min-h-0 flex-1 cursor-pointer flex-col px-3 pb-3 text-left focus-visible:-outline-offset-2', FOCUS_RING)}>
      <FaceView face={face} wide={wide} across={across} tall={tall} pulse={0} />
    </button>
  );
};

export const TripBoardTile: React.FC<TripTileProps> = (props) => (
  <Guarded of={props.tile}>
    <Tile {...props} />
  </Guarded>
);
