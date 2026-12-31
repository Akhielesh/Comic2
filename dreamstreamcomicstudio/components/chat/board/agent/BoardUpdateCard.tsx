// The card for a board change asked for in chat. It makes the change as the answer comes in, then only reports it: what
// changed, what was left alone, Open and Undo. The outcome is kept on the chat's own turn, so it is told on every
// device. A saved chat with no outcome says what was asked and waits for "Do it here". `preview` touches nothing.
import React, { useEffect, useRef, useState } from 'react';
import type { BoardUpdate } from '../../../../shared/board/plan';
import { applyChatUpdate, canUndoChatUpdate, chatUpdateState, describeUpdate, keptOf, stateFromKept, undoChatUpdate, type ChatUpdateState } from '../../../../services/board/chatUpdate';
import { getDashboard, onDashboardsChanged, requestOpenDashboard } from '../../../../services/customDashboards';
import { cn } from '../../../../lib/utils';
import { Button } from '../../../ds/Button';
import { Icon } from '../../../icons';
import type { ArtifactTurn } from '../../artifacts/ChatArtifacts';
import { GlanceMeta, Surface, SurfaceBody } from '../../artifacts/kit';
import { WIDGET_LABEL, WIDGET_LEAD, WIDGET_MEASURE, WRAP_TEXT } from '../../studioDesign';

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
  const said = !shown ? describeUpdate(update) : 'message' in shown ? shown.message : shown.status === 'undone' ? 'The board is back as it was before this change.' : `${shown.receipt}.`;

  return (
    <Surface tone="plain">
      <SurfaceBody className="pt-[var(--widget-pad)]">
      <div role="status" className="grid gap-1">
        <p className={cn(WIDGET_LEAD, WIDGET_MEASURE, WRAP_TEXT)}>{said}</p>
        {shown && 'skipped' in shown && shown.status === 'applied' && shown.skipped.length ? (
          <p className={cn(WIDGET_LABEL, WIDGET_MEASURE, WRAP_TEXT)}>Left alone: {shown.skipped.map((s) => `${s.label} (${s.reason})`).join(', ')}.</p>
        ) : null}
        <GlanceMeta items={[<bdi key="name">{name ?? 'Your board'}</bdi>, subtitle]} />
      </div>
      {preview ? null : (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {!shown ? (
            <Button size="sm" variant="secondary" onClick={() => act(applyChatUpdate(update))}>
              Do it here
            </Button>
          ) : null}
          {shown?.status === 'which'
            ? shown.boards.map((b) => (
                <Button key={b.id} size="sm" variant="secondary" onClick={() => act(applyChatUpdate(update, b.id))}>
                  {b.name}
                </Button>
              ))
            : null}
          {board ? (
            <Button size="sm" variant="secondary" onClick={() => requestOpenDashboard(board.id)}>
              <Icon name="dashboard" size={16} />Open board
            </Button>
          ) : null}
          {canUndoChatUpdate(shown) ? (
            <Button size="sm" variant="ghost" onClick={() => act(undoChatUpdate(update.id))}>
              <Icon name="undo" size={16} />Undo
            </Button>
          ) : null}
          {shown?.status === 'none' && shown.retry ? (
            <Button size="sm" variant="secondary" onClick={() => act(applyChatUpdate(update))}>
              Try again
            </Button>
          ) : null}
        </div>
      )}
      </SurfaceBody>
    </Surface>
  );
};
