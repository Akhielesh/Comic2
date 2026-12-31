import React, { Suspense, lazy, useState } from 'react';
import type { Board } from '../../../shared/board/types';
import { BOARD_LIMITS } from '../../../shared/board/types';
import { tripsOnlyOn } from '../../../services/board/tripBoard';
import { cn } from '../../../lib/utils';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
  Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, Input, LoadingState
} from '../../ds';
import { DENSITY, FOCUS_RING, RADIUS_CONTROL } from '../studioDesign';

const ConnectorsPage = lazy(() => import('../../connectors/ConnectorsPage').then((m) => ({ default: m.ConnectorsPage })));

const ICONS = ['📈', '☀️', '✈️', '💰', '🍳', '📚', '🏃', '📰', '🏠', '💼', '🎮', '⭐'];

export interface NameDialogProps {
  title: string;
  label: string;
  initial?: string;
  confirm: string;
  /** Offer a mark to go with the name. */
  icon?: string | null;
  onSave: (name: string, icon: string | null) => void;
  onClose: () => void;
}

/** Names a board or a section. */
export const NameDialog: React.FC<NameDialogProps> = ({ title, label, initial = '', confirm, icon, onSave, onClose }) => {
  const [name, setName] = useState(initial);
  const [mark, setMark] = useState<string | null>(icon ?? null);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="sm" aria-describedby={undefined}>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (name.trim()) onSave(name.trim(), mark);
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          <Field label={label}>
            <Input autoFocus value={name} maxLength={BOARD_LIMITS.name} onChange={(event) => setName(event.target.value)} onFocus={(event) => event.target.select()} />
          </Field>
          {icon !== undefined && (
            <fieldset className="m-0 border-0 p-0">
              <legend className="mb-1.5 p-0 text-[13px] font-medium text-[var(--ds-ink)]">Mark</legend>
              <div className="grid grid-cols-6 gap-1">
                {ICONS.map((choice) => (
                  <button
                    key={choice}
                    type="button"
                    aria-pressed={mark === choice}
                    aria-label={`Mark ${choice}`}
                    onClick={() => setMark(mark === choice ? null : choice)}
                    className={cn('flex h-10 items-center justify-center border border-transparent text-lg leading-none hover:bg-[var(--ds-hover)] aria-pressed:border-[var(--ds-control-border-hover)] aria-pressed:bg-[var(--ds-well)]', RADIUS_CONTROL, DENSITY.coarse, FOCUS_RING)}
                  >
                    {choice}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!name.trim()}>
              {confirm}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export const DeleteBoardDialog: React.FC<{ board: Board; onDelete: () => void; onClose: () => void }> = ({ board, onDelete, onClose }) => (
  <AlertDialog open onOpenChange={(open) => !open && onClose()}>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>Delete {board.name}?</AlertDialogTitle>
        <AlertDialogDescription>
          {board.tiles.length ? `Its ${board.tiles.length === 1 ? 'tile goes' : `${board.tiles.length} tiles go`} with it. ${tripsOnlyOn(board).length ? 'So do the dates, picks and notes of the trip. Anything else you imported stays.' : 'Anything you imported stays.'}` : 'It has no tiles.'}
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>Keep it</AlertDialogCancel>
        <AlertDialogAction variant="destructive" onClick={onDelete}>
          Delete
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
);

/** The same page as in Settings, opened from the tile that needs it. */
export const ConnectDialog: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <Dialog open onOpenChange={(open) => !open && onClose()}>
    <DialogContent size="lg">
      <DialogHeader>
        <DialogTitle>Connect an account</DialogTitle>
        <DialogDescription>The tile fills in as soon as you are connected.</DialogDescription>
      </DialogHeader>
      <Suspense fallback={<LoadingState title="Getting your connections" />}>
        <ConnectorsPage embedded />
      </Suspense>
    </DialogContent>
  </Dialog>
);
