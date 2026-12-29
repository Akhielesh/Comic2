// The card for a board change asked for in chat. It makes the change as the answer comes in, then only reports it: what
// changed, what was left alone, Open and Undo. The outcome is kept on the chat's own turn, so it is told on every
// device. A saved chat with no outcome says what was asked and waits for "Do it here". `preview` touches nothing.
import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, LayoutDashboard, Undo2 } from 'lucide-react';
import type { BoardUpdate } from '../../../../shared/board/plan';
import { applyChatUpdate, canUndoChatUpdate, chatUpdateState, describeUpdate, keptOf, stateFromKept, undoChatUpdate, type ChatUpdateState } from '../../../../services/board/chatUpdate';
import { getDashboard, onDashboardsChanged, requestOpenDashboard } from '../../../../services/customDashboards';
import { cn } from '../../../../lib/utils';
import { Button } from '../../../ds/Button';
import type { ArtifactTurn } from '../../artifacts/ChatArtifacts';
import { Surface, SurfaceSubtitle, SurfaceTitle } from '../../artifacts/kit';
import { ACCENT_SOFT_BG, INK, MUTED, RADIUS_CONTROL, WRAP_TEXT } from '../../studioDesign';

const PREVIEW: ChatUpdateState = {
  status: 'applied',
  boardId: 'preview',
  receipt: 'Swapped Weather · Lisbon for Weather · Porto. Added Packing list. Removed Gold',
  skipped: [{ label: 'the map', reason: 'more than one tile matches' }]
};

interface BoardUpdateCardProps {
  update: BoardUpdate;
  /** The answer came in while this page is open, so the change is made without asking again. */
  arrived?: boolean;
  preview?: boolean;
  turn?: ArtifactTurn;
}

export const BoardUpdateCard: React.FC<BoardUpdateCardProps> = ({ update, arrived, preview, turn }) => {
  const [change, setChange] = useState<ChatUpdateState | null>(() => (preview ? PREVIEW : chatUpdateState(update.id)));
  const [, redraw] = useState(0);
  const kept = turn?.state?.result?.board;
  const told = !!kept;
  /** The person used a button here, so this is the newest word on it. */
  const acted = useRef(false);
  const act = (next: ChatUpdateState | null) => {
    acted.current = true;
    setChange(next);
  };

  useEffect(() => {
    if (preview) return;
    const own = chatUpdateState(update.id);
    if (own) setChange(own);
    else if (arrived && !told) setChange(applyChatUpdate(update));
    // The board can be renamed, or its Undo used, elsewhere.
    return onDashboardsChanged(() => {
      setChange((s) => chatUpdateState(update.id) ?? s);
      redraw((n) => n + 1);
    });
  }, [preview, update, arrived, told]);

  // Cards can still change places while an answer is being written, so the outcome is kept once it is all there.
  const settled = change && keptOf(change);
  const outcome = settled ? JSON.stringify(settled) : '';
  const busy = turn?.busy ?? true;
  useEffect(() => {
    if (preview || busy || !outcome || (told && !acted.current) || outcome === JSON.stringify(kept)) return;
    turn?.settle({ status: 'done', at: Date.now(), result: { board: JSON.parse(outcome) } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview, busy, outcome, told]);

  const shown = change ?? stateFromKept(kept);
  if (!shown && arrived) return null;
  const boardId = shown && 'boardId' in shown ? shown.boardId : undefined;
  const board = boardId && !preview ? getDashboard(boardId) : undefined;
  const name = preview ? 'Trip · Lisbon' : board?.name ?? (shown ? undefined : update.board);
  const subtitle = !shown ? 'Not changed yet' : shown.status === 'applied' ? 'Board changed' : shown.status === 'undone' ? 'Change undone' : shown.status === 'which' ? 'Waiting for you' : 'Not changed';
  const text = cn('m-0 text-[length:var(--ds-text-base)] leading-6', INK, WRAP_TEXT);
  const said = !shown ? describeUpdate(update) : 'message' in shown ? shown.message : shown.status === 'undone' ? 'The board is back as it was before this change.' : `${shown.receipt}.`;

  return (
    <Surface
      header={
        <div className="flex min-w-0 items-center gap-2">
          <span aria-hidden className={cn('flex h-8 w-8 shrink-0 items-center justify-center text-base leading-none', RADIUS_CONTROL, ACCENT_SOFT_BG)}>
            {board?.icon || <LayoutDashboard className={cn('h-4 w-4', INK)} />}
          </span>
          <div className="min-w-0">
            <SurfaceTitle>{name ?? 'Your board'}</SurfaceTitle>
            <SurfaceSubtitle>{subtitle}</SurfaceSubtitle>
          </div>
        </div>
      }
    >
      <div role="status" className="grid gap-1 px-3 pb-3">
        <p className={text}>{said}</p>
        {shown && 'skipped' in shown && shown.status === 'applied' && shown.skipped.length ? (
          <p className={cn('m-0 text-[13px] leading-5', MUTED, WRAP_TEXT)}>Left alone: {shown.skipped.map((s) => `${s.label} (${s.reason})`).join(', ')}.</p>
        ) : null}
      </div>
      {preview ? null : (
        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--ds-hairline-soft)] px-3 py-2">
          {!shown ? (
            <Button size="sm" variant="outline" onClick={() => act(applyChatUpdate(update))}>
              Do it here
            </Button>
          ) : null}
          {shown?.status === 'which'
            ? shown.boards.map((b) => (
                <Button key={b.id} size="sm" variant="outline" onClick={() => act(applyChatUpdate(update, b.id))}>
                  {b.name}
                </Button>
              ))
            : null}
          {board ? (
            <Button size="sm" onClick={() => requestOpenDashboard(board.id)}>
              Open board <ArrowUpRight />
            </Button>
          ) : null}
          {canUndoChatUpdate(shown) ? (
            <Button size="sm" variant="ghost" onClick={() => act(undoChatUpdate(update.id))}>
              <Undo2 /> Undo
            </Button>
          ) : null}
          {shown?.status === 'none' && shown.retry ? (
            <Button size="sm" variant="outline" onClick={() => act(applyChatUpdate(update))}>
              Try again
            </Button>
          ) : null}
        </div>
      )}
    </Surface>
  );
};
