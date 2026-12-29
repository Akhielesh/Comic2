import React, { useEffect, useState } from 'react';
import { FolderPlus, History, Lock, LockOpen, MoreHorizontal, Pencil, RefreshCw, Trash2, Wand2 } from 'lucide-react';
import type { Board, TidyMode } from '../../../shared/board/types';
import { BOARD_HISTORY_CHANGED, boardHistory, type HistoryEntry } from '../../../services/board/commit';
import { cn } from '../../../lib/utils';
import {
  IconButton, Menu, MenuContent, MenuItem, MenuLabel, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuSub, MenuSubContent, MenuSubTrigger, MenuTrigger
} from '../../ds';
import { CLIP_TEXT, MUTED, TWO_LINE_TEXT } from '../studioDesign';

export interface BoardMenuProps {
  board: Board;
  canRefresh: boolean;
  onRename: () => void;
  onRefresh: () => void;
  onNewSection: () => void;
  onLock: (locked: boolean) => void;
  onTidy: (mode: TidyMode) => void;
  onUndo: (entry: HistoryEntry) => void;
  onDelete: () => void;
}

const useHistory = (boardId: string): HistoryEntry[] => {
  const [list, setList] = useState<HistoryEntry[]>(() => boardHistory(boardId));
  useEffect(() => {
    const read = () => setList(boardHistory(boardId));
    read();
    window.addEventListener(BOARD_HISTORY_CHANGED, read);
    return () => window.removeEventListener(BOARD_HISTORY_CHANGED, read);
  }, [boardId]);
  return list;
};

const BY: Record<HistoryEntry['by'], string> = { you: 'You', ai: 'DreamStream', suggestion: 'A suggestion' };

export const BoardMenu: React.FC<BoardMenuProps> = ({ board, canRefresh, onRename, onRefresh, onNewSection, onLock, onTidy, onUndo, onDelete }) => {
  const changes = useHistory(board.id);
  const locked = !!board.locked;
  return (
    <Menu>
      <MenuTrigger asChild>
        <IconButton size="lg" label="Board options">
          <MoreHorizontal />
        </IconButton>
      </MenuTrigger>
      <MenuContent align="end" className="w-60">
        {canRefresh && (
          <MenuItem onSelect={onRefresh}>
            <RefreshCw /> Refresh everything
          </MenuItem>
        )}
        {!locked && (
          <>
            <MenuItem onSelect={onRename}>
              <Pencil /> Rename
            </MenuItem>
            <MenuItem onSelect={onNewSection}>
              <FolderPlus /> New section
            </MenuItem>
          </>
        )}
        <MenuItem onSelect={() => onLock(!locked)}>
          {locked ? <LockOpen /> : <Lock />} {locked ? 'Unlock' : 'Lock'}
        </MenuItem>
        {!locked && (
          <>
            <MenuSub>
              <MenuSubTrigger>
                <Wand2 /> Tidy this board
              </MenuSubTrigger>
              <MenuSubContent className="max-w-64">
                <MenuRadioGroup value={board.tidy ?? 'suggest'} onValueChange={(v) => onTidy(v as TidyMode)}>
                  <MenuRadioItem value="off">Off</MenuRadioItem>
                  <MenuRadioItem value="suggest">Suggest changes</MenuRadioItem>
                  <MenuRadioItem value="auto">Do it for me</MenuRadioItem>
                </MenuRadioGroup>
                <p className={cn('m-0 px-2 py-1.5 text-xs leading-4', MUTED)}>It may move, resize and group tiles. It never adds or removes one by itself.</p>
              </MenuSubContent>
            </MenuSub>
            <MenuSub>
              <MenuSubTrigger disabled={!changes.length}>
                <History /> Recent changes
              </MenuSubTrigger>
              <MenuSubContent className="w-72 max-w-[calc(100vw-2rem)]">
                <MenuLabel>Press one to undo it</MenuLabel>
                {changes.slice(0, 8).map((entry) => (
                  <MenuItem key={entry.id} onSelect={() => onUndo(entry)} aria-label={`Undo: ${entry.label}`}>
                    <span className="min-w-0 flex-1">
                      <span className={cn('block', TWO_LINE_TEXT)}>{entry.label}</span>
                      <span className={cn('block text-xs leading-4', CLIP_TEXT, MUTED)}>
                        {BY[entry.by]}, {new Date(entry.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                      </span>
                    </span>
                  </MenuItem>
                ))}
              </MenuSubContent>
            </MenuSub>
          </>
        )}
        <MenuSeparator />
        <MenuItem variant="destructive" onSelect={onDelete}>
          <Trash2 /> Delete board
        </MenuItem>
      </MenuContent>
    </Menu>
  );
};
