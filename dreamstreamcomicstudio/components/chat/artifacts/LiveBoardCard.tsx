import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  LayoutDashboard, ArrowUpRight, Undo2, Plus, CloudSun, LineChart, Newspaper, MapPin, Map as MapIcon,
  Plane, Coins, Navigation, CalendarDays, Mail, Activity, Bitcoin, Check
} from 'lucide-react';
import type { LiveBoardArtifact } from '../../../apiTypes';
import {
  findDashboardByKey, getDashboard, isAsMade, onDashboardsChanged, requestOpenDashboard, saveBoard, takeBackBoard, upsertLiveBoard, type CustomDashboard
} from '../../../services/customDashboards';
import { cardSave, hasArrived, keepCardSave, takeArrival, type CardSave } from '../../../services/board/arrived';
import { BOARD_HISTORY_CHANGED, boardHistory, undoChange } from '../../../services/board/commit';
import { announce } from '../../ds/announce';
import type { ArtifactTurn } from './ChatArtifacts';
import { Surface, SurfaceTitle, SurfaceSubtitle } from './kit';
import { Button } from '../../ds/Button';
import { CHIP, RADIUS_CONTROL, ACCENT_SOFT_BG, INK, MUTED, TONE_TEXT, WRAP_TEXT } from '../studioDesign';
import { cn } from '../../../lib/utils';

// Loaded only when chat changes a board: reading the change's words is not part of every conversation.
const BoardUpdateCard = lazy(() => import('../board/agent/BoardUpdateCard').then((m) => ({ default: m.BoardUpdateCard })));

// A live board the AI pinned (pin_live_board, or plan_trip for a trip). The board is SAVED to
// Dashboards once, as the answer comes in — the user asked the AI to follow something, so it
// just happens — and the card is the receipt: what's on the board, Open, and Undo. Undo takes back what
// this answer did and nothing else: a board that was here before goes back to how it was, and a board
// the answer made is removed only while nobody has changed it.
// A chat opened again saves nothing by itself: the card shows the board that is here, or offers to save it.
// `preview` (the Gallery) renders the card without touching the user's dashboards.

const TILE_ICON: Record<string, React.FC<{ className?: string }>> = {
  get_weather: CloudSun,
  get_stock: LineChart,
  compare_stocks: LineChart,
  build_portfolio: LineChart,
  get_ticker_tape: Activity,
  crypto_price: Bitcoin,
  get_news: Newspaper,
  find_places: MapPin,
  show_map: MapIcon,
  get_directions: Navigation,
  get_flight_status: Plane,
  convert_currency: Coins,
  exchange_rate: Coins,
  calendar_agenda: CalendarDays,
  email_inbox: Mail
};

const toInput = (data: LiveBoardArtifact) => ({
  key: data.key,
  name: data.name,
  icon: data.icon,
  reason: data.reason,
  tiles: (data.tiles || []).map((t) => ({ tool: t.tool, args: t.args || {}, label: t.label, density: t.density }))
});

type Status = 'loading' | 'saved' | 'undone' | 'failed' | 'removed' | 'absent' | 'preview';

const FULL = 'Not saved: this browser’s storage is full. Nothing changed.';

const saveFrom = (data: LiveBoardArtifact): CardSave => {
  const { board, created, entryId, reason, leftOut } = upsertLiveBoard(toInput(data));
  if (reason) return { problem: reason === 'locked' ? `${board.name} is locked, so nothing changed. Unlock it, then try again.` : FULL };
  return { ...(created ? { made: board } : entryId ? { change: { boardId: board.id, entryId } } : {}), ...(leftOut ? { leftOut } : {}) };
};

const canUndo = (save: CardSave | undefined): boolean =>
  !!save && !save.undone && !save.problem && (save.made ? isAsMade(save.made) : !!save.change && boardHistory(save.change.boardId).some((e) => e.id === save.change!.entryId));

/** A saved board, or a change to one the person already has. */
export const LiveBoardCard: React.FC<{ data: LiveBoardArtifact; preview?: boolean; turn?: ArtifactTurn }> = ({ data, preview, turn }) =>
  data?.update ? (
    <Suspense fallback={null}>
      <BoardUpdateCard update={data.update} arrived={hasArrived(data)} preview={preview} turn={turn} />
    </Suspense>
  ) : (
    <SavedBoardCard data={data} preview={preview} />
  );

const SavedBoardCard: React.FC<{ data: LiveBoardArtifact; preview?: boolean }> = ({ data, preview }) => {
  const [now, setNow] = useState<{ board?: CustomDashboard; save?: CardSave; undo: boolean } | null>(null);
  /** Why Undo did nothing. */
  const [note, setNote] = useState('');
  const seen = useRef(false);

  const read = useCallback(() => {
    const [board, save] = [findDashboardByKey(data.key), cardSave(data)];
    if (board) seen.current = true;
    setNow({ board, save, undo: canUndo(save) });
  }, [data]);
  const keep = (save: CardSave) => {
    keepCardSave(data, save);
    setNote('');
    read();
  };

  // Save when it arrives, once; afterwards just reflect what became of the board.
  useEffect(() => {
    if (preview || !data?.key || !data.tiles?.length) return;
    if (takeArrival(data)) keepCardSave(data, saveFrom(data));
    read();
    const stop = onDashboardsChanged(read);
    window.addEventListener(BOARD_HISTORY_CHANGED, read);
    return () => {
      stop();
      window.removeEventListener(BOARD_HISTORY_CHANGED, read);
    };
  }, [preview, data, read]);

  if (!data?.tiles?.length) return null;

  const { board, save } = now ?? {};
  const status: Status = preview
    ? 'preview'
    : !now
    ? 'loading'
    : save?.problem
    ? 'failed'
    : board
    ? save?.undone && save.change ? 'undone' : 'saved'
    : save || seen.current
    ? 'removed'
    : 'absent';

  const tiles = data.tiles;
  const count = status === 'saved' && board ? board.tiles.length : tiles.length;
  const subtitle = {
    loading: '',
    preview: '',
    saved: '',
    undone: 'Change undone',
    failed: board ? 'Not changed' : 'Not saved',
    removed: 'Removed from Dashboards',
    absent: 'Not in your dashboards'
  }[status] || `Live dashboard · ${count} tile${count === 1 ? '' : 's'} · refreshes itself`;

  const undo = () => {
    if (save?.made) {
      const last = getDashboard(save.made.id);
      if (takeBackBoard(save.made)) {
        announce('Removed from Dashboards.');
        return keep({ ...save, undone: { board: last } });
      }
      setNote('This board has changed since, so it was not removed.');
      return read();
    }
    if (!save?.change) return;
    const { ok, reason } = undoChange(save.change.boardId, save.change.entryId);
    if (ok) {
      announce('Change undone.');
      return keep({ ...save, undone: {} });
    }
    setNote(reason === 'locked' ? `${board?.name ?? data.name} is locked, so this was not undone.` : reason === 'storage' ? FULL : 'This can no longer be undone.');
    read();
  };
  const saveAgain = () => {
    const last = save?.undone?.board;
    if (!last) return keep(saveFrom(data));
    keep(saveBoard(last) ? { made: getDashboard(last.id) ?? last } : { ...save, problem: FULL });
  };

  const said = save?.problem || note;

  const header = (
    <div className="flex min-w-0 items-center gap-2">
      <span aria-hidden className={cn('flex h-8 w-8 shrink-0 items-center justify-center text-base leading-none', RADIUS_CONTROL, ACCENT_SOFT_BG)}>
        {data.icon || <LayoutDashboard className="h-4 w-4 text-[var(--ds-ink)]" />}
      </span>
      <div className="min-w-0">
        <SurfaceTitle>{data.name}</SurfaceTitle>
        <SurfaceSubtitle>{subtitle}</SurfaceSubtitle>
      </div>
    </div>
  );

  return (
    <Surface
      header={header}
      right={
        status === 'saved' ? (
          <span className={cn('inline-flex items-center gap-1 text-[11px] font-medium', TONE_TEXT.success)}>
            <Check aria-hidden className="h-3.5 w-3.5" /> Saved
          </span>
        ) : undefined
      }
    >
      {data.reason && <p className="px-3 pb-2 text-[13px] leading-5 text-[var(--ds-ink)]">{data.reason}</p>}
      <ul className="flex flex-wrap gap-1.5 px-3 pb-3" aria-label="Tiles on this board">
        {tiles.map((t, i) => {
          const Icon = TILE_ICON[t.tool] ?? Activity;
          return (
            <li key={`${t.tool}-${i}`} className={cn(CHIP, 'border-[var(--ds-hairline)] bg-[var(--ds-well)] text-[var(--ds-ink)]')}>
              <Icon className="h-3 w-3 text-[var(--ds-muted)]" />
              <span className="truncate">{t.label || t.tool}</span>
            </li>
          );
        })}
      </ul>
      {(data.dropped?.length ?? 0) > 0 && (
        <p className="px-3 pb-2 text-[11px] text-[var(--ds-muted)]">
          Left out {data.dropped!.join(', ')} — no live data right now.
        </p>
      )}
      {(save?.leftOut?.length ?? 0) > 0 && status === 'saved' && (
        <p className={cn('px-3 pb-2 text-[11px]', MUTED, WRAP_TEXT)}>This board is full, so {save!.leftOut!.join(', ')} did not fit.</p>
      )}
      {status !== 'preview' && (
        <>
          <p role="status" className={cn('m-0 px-3 text-[13px] leading-5', said && 'pb-3', INK, WRAP_TEXT)}>
            {said}
          </p>
          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--ds-hairline-soft)] px-3 py-2">
            {board || status === 'loading' ? (
              <Button size="sm" onClick={() => board && requestOpenDashboard(board.id)} disabled={!board}>
                Open dashboard <ArrowUpRight />
              </Button>
            ) : null}
            {now?.undo ? (
              <Button size="sm" variant="ghost" onClick={undo}>
                <Undo2 /> Undo
              </Button>
            ) : null}
            {status === 'saved' || status === 'loading' ? null : (
              <Button size="sm" variant="outline" onClick={saveAgain}>
                {status === 'failed' ? 'Try again' : <><Plus /> Save to Dashboards</>}
              </Button>
            )}
          </div>
        </>
      )}
    </Surface>
  );
};

export default LiveBoardCard;
