// The card for a board change asked for in chat. It makes the change the first time it is seen on this device,
// then only reports it: what changed, what was left alone, Open and Undo. `preview` (the gallery) touches nothing.
import React, { useEffect, useState } from 'react';
import { ArrowUpRight, LayoutDashboard, Undo2 } from 'lucide-react';
import type { BoardUpdate } from '../../../../shared/board/plan';
import { applyChatUpdate, canUndoChatUpdate, chatUpdateState, undoChatUpdate, type ChatUpdateState } from '../../../../services/board/chatUpdate';
import { getDashboard, onDashboardsChanged, requestOpenDashboard } from '../../../../services/customDashboards';
import { cn } from '../../../../lib/utils';
import { Button } from '../../../ds/Button';
import { Surface, SurfaceSubtitle, SurfaceTitle } from '../../artifacts/kit';
import { ACCENT_SOFT_BG, INK, MUTED, RADIUS_CONTROL, WRAP_TEXT } from '../../studioDesign';

const PREVIEW: ChatUpdateState = {
  status: 'applied',
  boardId: 'preview',
  receipt: 'Swapped Weather · Lisbon for Weather · Porto. Added Packing list. Removed Gold',
  skipped: [{ label: 'the map', reason: 'more than one tile matches' }]
};

export const BoardUpdateCard: React.FC<{ update: BoardUpdate; preview?: boolean }> = ({ update, preview }) => {
  const [change, setChange] = useState<ChatUpdateState | null>(preview ? PREVIEW : null);
  const [, redraw] = useState(0);

  useEffect(() => {
    if (preview) return;
    setChange(chatUpdateState(update.id) ?? applyChatUpdate(update));
    // The board can be renamed, or its Undo used, elsewhere.
    return onDashboardsChanged(() => {
      setChange((s) => chatUpdateState(update.id) ?? s);
      redraw((n) => n + 1);
    });
  }, [preview, update]);

  if (!change) return null;
  const boardId = 'boardId' in change ? change.boardId : undefined;
  const board = boardId && !preview ? getDashboard(boardId) : undefined;
  const name = preview ? 'Trip · Lisbon' : board?.name;
  const subtitle = change.status === 'applied' ? 'Board changed' : change.status === 'undone' ? 'Change undone' : change.status === 'which' ? 'Waiting for you' : 'Not changed';
  const text = cn('m-0 text-[length:var(--ds-text-base)] leading-6', INK, WRAP_TEXT);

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
        <p className={text}>{change.status === 'applied' ? `${change.receipt}.` : change.status === 'undone' ? 'The board is back as it was before this change.' : change.message}</p>
        {'skipped' in change && change.status === 'applied' && change.skipped.length ? (
          <p className={cn('m-0 text-[13px] leading-5', MUTED, WRAP_TEXT)}>Left alone: {change.skipped.map((s) => `${s.label} (${s.reason})`).join(', ')}.</p>
        ) : null}
      </div>
      {preview ? null : (
        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--ds-hairline-soft)] px-3 py-2">
          {change.status === 'which'
            ? change.boards.map((b) => (
                <Button key={b.id} size="sm" variant="outline" onClick={() => setChange(applyChatUpdate(update, b.id))}>
                  {b.name}
                </Button>
              ))
            : null}
          {board ? (
            <Button size="sm" onClick={() => requestOpenDashboard(board.id)}>
              Open board <ArrowUpRight />
            </Button>
          ) : null}
          {canUndoChatUpdate(change) ? (
            <Button size="sm" variant="ghost" onClick={() => setChange(undoChatUpdate(update.id))}>
              <Undo2 /> Undo
            </Button>
          ) : null}
          {change.status === 'none' && change.retry ? (
            <Button size="sm" variant="outline" onClick={() => setChange(applyChatUpdate(update))}>
              Try again
            </Button>
          ) : null}
        </div>
      )}
    </Surface>
  );
};
