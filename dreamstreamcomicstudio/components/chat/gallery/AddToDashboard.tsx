import React, { useState } from 'react';
import { Check } from 'lucide-react';
import { createDashboard, getDashboard, listDashboards, requestOpenDashboard, takeBackBoard } from '../../../services/customDashboards';
import { commitOps, undoChange } from '../../../services/board/commit';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { Field } from '../../ds/Field';
import { Input } from '../../ds/Input';
import { Select } from '../../ds/Select';
import { INK, MUTED, RADIUS_CONTROL, TONE_TEXT } from '../studioDesign';
import type { WidgetDef } from '../widgetCatalog';
import { boardTileFor, startValues } from './boardTile';
import type { WallItem } from './wallItems';

const NEW_BOARD = 'new';
const NEW_BOARD_NAME = 'My dashboard';

interface AddToDashboardProps {
  item: WallItem;
  def: WidgetDef;
  onCancel: () => void;
  /** After "Open dashboard": the gallery gets out of the way. */
  onLeave: () => void;
}

interface Added {
  boardId: string;
  board: string;
  undo: () => void;
}

/** Pick a board, set what the widget shows, add it. The person's own board, so it can always be undone. */
export const AddToDashboard: React.FC<AddToDashboardProps> = ({ item, def, onCancel, onLeave }) => {
  const [boards, setBoards] = useState(listDashboards);
  const open = boards.filter((b) => !b.locked);
  const [boardId, setBoardId] = useState(open[0]?.id ?? NEW_BOARD);
  const [values, setValues] = useState(() => startValues(item, def));
  const [added, setAdded] = useState<Added | null>(null);
  const [problem, setProblem] = useState('');
  const tile = boardTileFor(def, values);

  const add = () => {
    if (!tile) return;
    setProblem('');
    if (boardId === NEW_BOARD) {
      const board = getDashboard(createDashboard(NEW_BOARD_NAME, undefined, [tile]).id);
      if (!board) return setProblem('Your browser did not let us save it. Free some space and try again.');
      // Once anything else is on the new board it stays, and only this widget comes off.
      const undo = () => void (takeBackBoard(board) || commitOps(board.id, [{ op: 'remove', tileId: board.tiles[0].id }], { by: 'you' }));
      return setAdded({ boardId: board.id, board: board.name, undo });
    }
    const name = boards.find((b) => b.id === boardId)?.name ?? NEW_BOARD_NAME;
    const result = commitOps(boardId, [{ op: 'add', tile }], { by: 'you' });
    if (result.ok) return setAdded({ boardId, board: name, undo: () => void undoChange(boardId, result.entry?.id) });
    const why = result.rejected[0]?.reason;
    setBoards(listDashboards());
    setProblem(
      why === 'duplicate' ? `${name} already has this one.`
        : why === 'limit' ? `${name} is full. Remove a widget first, or pick another dashboard.`
          : result.reason === 'locked' ? `${name} is locked. Unlock it first, or pick another dashboard.`
            : result.reason === 'storage' ? 'Your browser did not let us save it. Free some space and try again.'
              : `${name} is not there any more. Pick another dashboard.`
    );
  };

  if (added) {
    return (
      <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className={cn('m-0 flex min-w-0 basis-full items-center gap-2 text-[13px] leading-5 sm:flex-1', INK)}>
          <Check aria-hidden="true" className={cn('size-4 shrink-0', TONE_TEXT.success)} />
          <span className="min-w-0 [overflow-wrap:anywhere]">Added to {added.board}. It loads live data there.</span>
        </p>
        <Button size="sm" variant="ghost" onClick={() => { added.undo(); setBoards(listDashboards()); setAdded(null); }}>
          Undo
        </Button>
        <Button size="sm" variant="outline" onClick={() => { onLeave(); requestOpenDashboard(added.boardId); }}>
          Open dashboard
        </Button>
      </div>
    );
  }

  return (
    <form
      aria-label={`Add ${item.label} to a dashboard`}
      className="flex flex-col gap-3"
      onSubmit={(e) => { e.preventDefault(); add(); }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Dashboard">
          <Select
            value={boardId}
            onChange={(e) => setBoardId(e.target.value)}
            options={[...boards.map((b) => ({ value: b.id, label: b.locked ? `${b.name} (locked)` : b.name, disabled: b.locked })), { value: NEW_BOARD, label: 'New dashboard' }]}
          />
        </Field>
        {def.fields.map((f) => (
          <Field key={f.key} label={f.label}>
            {f.select ? (
              <Select value={values[f.key]} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} options={f.select} />
            ) : (
              <Input value={values[f.key]} placeholder={f.placeholder} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} />
            )}
          </Field>
        ))}
      </div>
      {def.note ? <p className={cn('m-0 bg-[var(--ds-well)] px-3 py-2 text-[12px] leading-4', RADIUS_CONTROL, MUTED)}>{def.note}</p> : null}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <p role="alert" className={cn('m-0 min-w-0 flex-1 text-[13px] leading-5', TONE_TEXT.danger)}>{problem}</p>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button type="submit" size="sm" disabled={!tile}>Add</Button>
      </div>
    </form>
  );
};
