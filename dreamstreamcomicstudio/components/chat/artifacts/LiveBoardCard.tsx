import React, { Suspense, lazy, useEffect, useState } from 'react';
import {
  LayoutDashboard, ArrowUpRight, Undo2, Plus, CloudSun, LineChart, Newspaper, MapPin, Map as MapIcon,
  Plane, Coins, Navigation, CalendarDays, Mail, Activity, Bitcoin, Check
} from 'lucide-react';
import type { LiveBoardArtifact } from '../../../apiTypes';
import {
  autoSaveLiveBoard, findDashboardByKey, removeDashboard, requestOpenDashboard, upsertLiveBoard, onDashboardsChanged
} from '../../../services/customDashboards';
import { hasArrived } from '../../../services/board/arrived';
import type { ArtifactTurn } from './ChatArtifacts';
import { Surface, SurfaceTitle, SurfaceSubtitle } from './kit';
import { Button } from '../../ds/Button';
import { CHIP, RADIUS_CONTROL, ACCENT_SOFT_BG, TONE_TEXT } from '../studioDesign';
import { cn } from '../../../lib/utils';

// Loaded only when chat changes a board, so the board engine is not part of every conversation.
const BoardUpdateCard = lazy(() => import('../board/agent/BoardUpdateCard').then((m) => ({ default: m.BoardUpdateCard })));

// A live board the AI pinned (pin_live_board, or plan_trip for a trip). The board is SAVED to
// Dashboards as the answer comes in — the user asked the AI to follow something, so it
// just happens — and the card is the receipt: what's on the board, Open, and Undo. The AI never
// re-creates a board the user removed on this device (services/customDashboards autoSaveLiveBoard).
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

type Status = 'saved' | 'removed' | 'absent' | 'preview';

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
  const [status, setStatus] = useState<Status>(preview ? 'preview' : 'saved');
  const [boardId, setBoardId] = useState<string | null>(null);

  // Save when it arrives (idempotent by key); afterwards just reflect whether the board still exists.
  useEffect(() => {
    if (preview || !data?.key || !data.tiles?.length) return;
    const arrived = hasArrived(data);
    const saved = arrived ? autoSaveLiveBoard(toInput(data)) : findDashboardByKey(data.key);
    setBoardId(saved?.id ?? null);
    setStatus(saved ? 'saved' : arrived ? 'removed' : 'absent');
    return onDashboardsChanged(() => {
      const current = findDashboardByKey(data.key);
      setBoardId(current?.id ?? null);
      setStatus((was) => (current ? 'saved' : was === 'absent' ? 'absent' : 'removed'));
    });
  }, [preview, data]);

  if (!data?.tiles?.length) return null;

  const tiles = data.tiles;
  const subtitle =
    status === 'removed'
      ? 'Removed from Dashboards'
      : status === 'absent'
      ? 'Not in your dashboards'
      : `Live dashboard · ${tiles.length} tile${tiles.length === 1 ? '' : 's'} · refreshes itself`;

  const open = () => {
    if (boardId) requestOpenDashboard(boardId);
  };
  const undo = () => {
    if (boardId) removeDashboard(boardId);
  };
  const saveAgain = () => {
    const { board } = upsertLiveBoard(toInput(data));
    setBoardId(board.id);
    setStatus('saved');
  };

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
      {status !== 'preview' && (
        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--ds-hairline-soft)] px-3 py-2">
          {status === 'saved' ? (
            <>
              <Button size="sm" onClick={open} disabled={!boardId}>
                Open dashboard <ArrowUpRight />
              </Button>
              <Button size="sm" variant="ghost" onClick={undo} disabled={!boardId}>
                <Undo2 /> Undo
              </Button>
            </>
          ) : (
            <Button size="sm" variant="outline" onClick={saveAgain}>
              <Plus /> Save to Dashboards
            </Button>
          )}
        </div>
      )}
    </Surface>
  );
};

export default LiveBoardCard;
