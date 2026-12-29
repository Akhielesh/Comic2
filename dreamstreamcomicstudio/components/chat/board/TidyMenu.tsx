// "Tidy this board": how much the board may do by itself. These rows go inside any menu about the board.
import React, { useSyncExternalStore } from 'react';
import type { Board, TidyMode } from '../../../shared/board/types';
import { commitOps } from '../../../services/board/commit';
import { SIGNALS_CHANGED, bringBackSuggestions, hiddenSuggestions, signalsFor } from '../../../services/board/signals';
import { MenuItem, MenuLabel, MenuRadioGroup, MenuRadioItem, MenuSeparator } from '../../ds/Menu';
import { MUTED } from '../studioDesign';

const MODES: { value: TidyMode; label: string; hint: string; receipt: string }[] = [
  { value: 'off', label: 'Off', hint: 'No suggestions here.', receipt: 'Suggestions are off for this board' },
  { value: 'suggest', label: 'Suggest', hint: 'Offers a change. You decide.', receipt: 'This board suggests changes' },
  { value: 'auto', label: 'Do it for me', hint: 'Moves, sizes and groups tiles once a visit. Never adds or removes any.', receipt: 'This board tidies itself' }
];

const listen = (fn: () => void) => {
  window.addEventListener(SIGNALS_CHANGED, fn);
  return () => window.removeEventListener(SIGNALS_CHANGED, fn);
};

export const setTidy = (board: Board, mode: TidyMode) =>
  commitOps(board.id, [{ op: 'board', tidy: mode }], { by: 'you', label: MODES.find((m) => m.value === mode)?.receipt });

export const TidyMenuItems: React.FC<{ board: Board; onChange?: (mode: TidyMode) => void }> = ({ board, onChange }) => {
  const hidden = useSyncExternalStore(listen, () => hiddenSuggestions(signalsFor(board.id)), () => 0);
  return (
    <>
      <MenuLabel>Tidy this board</MenuLabel>
      <MenuRadioGroup
        value={board.tidy ?? 'suggest'}
        onValueChange={(v) => {
          if (setTidy(board, v as TidyMode).ok) onChange?.(v as TidyMode);
        }}
      >
        {MODES.map((m) => (
          <MenuRadioItem key={m.value} value={m.value} disabled={board.locked}>
            <span className="min-w-0">
              <span className="block">{m.label}</span>
              <span className={`block text-pretty text-[length:var(--ds-text-sm)] leading-4 ${MUTED}`}>{m.hint}</span>
            </span>
          </MenuRadioItem>
        ))}
      </MenuRadioGroup>
      {hidden ? (
        <>
          <MenuSeparator />
          <MenuItem inset onSelect={() => bringBackSuggestions(board.id)}>
            Bring back {hidden === 1 ? 'the hidden suggestion' : `${hidden} hidden suggestions`}
          </MenuItem>
        </>
      ) : null}
    </>
  );
};
