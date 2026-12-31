import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import type { LiveBoardArtifact } from '../../../apiTypes';
import {
  findDashboardByKey, getDashboard, isAsMade, onDashboardsChanged, requestOpenDashboard, saveBoard, takeBackBoard, upsertLiveBoard, type CustomDashboard
} from '../../../services/customDashboards';
import { cardSave, hasArrived, keepCardSave, takeArrival, type CardSave } from '../../../services/board/arrived';
import { BOARD_HISTORY_CHANGED, boardHistory, undoChange } from '../../../services/board/commit';
import { announce } from '../../ds/announce';
import type { ArtifactTurn } from './ChatArtifacts';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { Icon } from '../../icons';
import { INK, MUTED, STATUS_INK, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LEAD, WIDGET_MEASURE, WIDGET_VALUE, WRAP_TEXT } from '../studioDesign';
import { GlanceMeta, LinkGroup, Surface, SurfaceBody, SurfaceTitle, useCompact, useLinked } from './kit';
import { partsOf, type BoardPart } from './data/boardModel';
import { Change } from './data/Change';
import { listWords } from './data/figures';
import { whenText } from './marketWords';
import './data/data.css';

// Loaded only when chat changes a board: reading the change's words is not part of every conversation.
const BoardUpdateCard = lazy(() => import('../board/agent/BoardUpdateCard').then((m) => ({ default: m.BoardUpdateCard })));

// A live board the AI pinned (pin_live_board, or plan_trip for a trip). The board is SAVED to
// Dashboards once, as the answer comes in — the user asked the AI to follow something, so it
// just happens — and the card is the receipt: what's on the board, Open, and Undo. Undo takes back what
// this answer did and nothing else: a board that was here before goes back to how it was, and a board
// the answer made is removed only while nobody has changed it.
// A chat opened again saves nothing by itself: the card shows the board that is here, or offers to save it.
// `preview` (the Gallery) renders the card without touching the user's dashboards.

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
  const compact = useCompact();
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

  const parts = partsOf(data.tiles);
  const count = status === 'saved' && board ? board.tiles.length : parts.length;
  /** How the board stands, when it is not simply saved. */
  const standing = {
    loading: '',
    preview: '',
    saved: '',
    undone: 'Change undone',
    failed: board ? 'Not changed' : 'Not saved',
    removed: 'Removed from Dashboards',
    absent: 'Not in your dashboards'
  }[status];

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

  const many = `${count} ${count === 1 ? 'part' : 'parts'}`;
  const facts = [
    status === 'saved' && <span key="saved" className={cn('inline-flex items-center gap-1', STATUS_INK.healthy)}><Icon name="check" size={14} />Saved</span>,
    standing,
    many,
    data.seenAt && `As of ${whenText(data.seenAt)}`
  ];
  const leftOut = status === 'saved' ? save?.leftOut ?? [] : [];
  const buttons = status === 'preview' ? null : (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      {board || status === 'loading' ? (
        <Button size="sm" variant="secondary" onClick={() => board && requestOpenDashboard(board.id)} disabled={!board}>
          <Icon name="dashboard" size={16} />Open dashboard
        </Button>
      ) : null}
      {status === 'saved' || status === 'loading' ? null : (
        <Button size="sm" variant="secondary" onClick={saveAgain}>
          {status === 'failed' ? 'Try again' : <><Icon name="plus" size={16} />Save to Dashboards</>}
        </Button>
      )}
      {now?.undo ? <Button size="sm" variant="ghost" onClick={undo}><Icon name="undo" size={16} />Undo</Button> : null}
    </div>
  );
  const spoken = <p role="status" className={cn(WIDGET_BODY, WRAP_TEXT, said && 'mt-1.5')}>{said}</p>;

  if (compact) {
    const first = parts.slice(0, 4);
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <p className={cn(WIDGET_LEAD, WIDGET_MEASURE, WRAP_TEXT)}><span className="font-semibold">{data.name}</span></p>
          <div className="data-box mt-1">
            <ul aria-label="On this board" className="board-parts m-0 list-none gap-y-0.5 p-0">
              {first.map((p) => <Line key={p.id} part={p} />)}
            </ul>
          </div>
          <GlanceMeta className="mt-1.5" items={[...facts, parts.length > first.length && `${parts.length - first.length} more in the full view`]} />
          {spoken}
          {buttons}
        </SurfaceBody>
      </Surface>
    );
  }

  return (
    <Surface tone="plain">
      <SurfaceBody className="pt-[var(--widget-pad)]">
        <LinkGroup>
          <SurfaceTitle>{data.name}</SurfaceTitle>
          <GlanceMeta items={facts} />
          {data.reason ? <p className={cn(WIDGET_LEAD, WIDGET_MEASURE, WRAP_TEXT, 'mt-2')}>{data.reason}</p> : null}
          <div className="data-box mt-3">
            <ul aria-label="On this board" className="board-parts m-0 list-none p-0">
              {parts.map((p) => <Row key={p.id} part={p} />)}
            </ul>
          </div>
          {data.dropped?.length ? <p className={cn(WIDGET_LABEL, WRAP_TEXT, 'mt-2')}>Left out {listWords(data.dropped)}: no live data right now.</p> : null}
          {leftOut.length ? <p className={cn(WIDGET_LABEL, WRAP_TEXT, 'mt-2')}>This board is full, so {listWords(leftOut)} did not fit.</p> : null}
          <p className={cn(WIDGET_CAPTION, 'mt-2')}>Each part reads itself again while the board is open.</p>
          {spoken}
          {buttons}
        </LinkGroup>
      </SurfaceBody>
    </Surface>
  );
};

/** A part in one line: its name and what it read, or its headline. */
const Line: React.FC<{ part: BoardPart }> = ({ part: p }) => (
  <li className="flex min-w-0 items-center gap-2">
    <Icon name={p.icon} size={16} className={cn('shrink-0', MUTED)} />
    <span className={cn('min-w-0 truncate', WIDGET_BODY, p.story && 'shrink-0 max-w-[45%]')}><bdi>{p.name}</bdi></span>
    {p.value ? <span className={cn('shrink-0', WIDGET_VALUE)}><bdi>{p.value}</bdi></span> : null}
    {p.move ? <span className="shrink-0"><Change metric={p.move} text={p.move.short} /></span> : null}
    {p.story && !p.value ? <span className={cn('min-w-0 truncate', WIDGET_LABEL)}><bdi>{p.story}</bdi></span> : null}
  </li>
);

const Row: React.FC<{ part: BoardPart }> = ({ part: p }) => {
  const link = useLinked(p.id);
  return (
    <li {...link.bind} className={cn('flex min-w-0 items-start gap-3 border-0 border-t border-solid border-[var(--ds-hairline-soft)] py-2.5', link.dim && 'opacity-60')}>
      <Icon name={p.icon} size={20} className={cn('shrink-0', MUTED)} />
      <div className="min-w-0 flex-1">
        <p className={cn(WIDGET_BODY, WRAP_TEXT, INK)}><bdi>{p.name}</bdi></p>
        {p.story ? <p className={cn(WIDGET_LABEL, WRAP_TEXT)}><bdi>{p.story}</bdi></p> : p.own ? <p className={WIDGET_LABEL}>Yours, read only on the board</p> : !p.value ? <p className={WIDGET_LABEL}>Opens on the board</p> : null}
      </div>
      {p.value ? <div className="flex shrink-0 flex-col items-end text-end"><span className={WIDGET_VALUE}><bdi>{p.value}</bdi></span>{p.move ? <Change metric={p.move} /> : null}</div> : null}
    </li>
  );
};

export default LiveBoardCard;
