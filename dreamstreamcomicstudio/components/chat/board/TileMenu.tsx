import React from 'react';
import { FolderInput, Maximize2, MoreHorizontal, Pencil, RefreshCw, Trash2 } from 'lucide-react';
import type { BoardSection, BoardTile, TileSize } from '../../../shared/board/types';
import { TILE_SIZES } from '../../../shared/board/types';
import {
  IconButton, Menu, MenuContent, MenuItem, MenuLabel, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuSub, MenuSubContent, MenuSubTrigger, MenuTrigger
} from '../../ds';
import { cn } from '../../../lib/utils';
import { MUTED, WRAP_TEXT } from '../studioDesign';
import type { BoardActions } from './boardActions';
import { SIZE_NAMES } from './tileSizes';
import { tileName } from './tileWords';

/** Why the tile is here, in one line: who put it there, and the reason when they gave one. */
export const whyHere = (tile: Pick<BoardTile, 'by' | 'why' | 'addedAt'>): string => {
  const who = tile.by === 'ai' ? 'Added by DreamStream' : tile.by === 'suggestion' ? 'Added from a suggestion' : 'You added this';
  const at = tile.addedAt ? new Date(tile.addedAt) : null;
  const when = at && !Number.isNaN(at.getTime()) ? ` on ${at.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : '';
  return tile.why ? `${who}${when}. ${tile.why}` : `${who}${when}.`;
};

export interface TileMenuProps {
  tile: BoardTile;
  size: TileSize;
  sections: readonly BoardSection[];
  locked: boolean;
  canRefresh: boolean;
  canEdit: boolean;
  actions: BoardActions;
}

export const TileMenu: React.FC<TileMenuProps> = ({ tile, size, sections, locked, canRefresh, canEdit, actions }) => (
  <Menu
    onOpenChange={(open) => {
      if (open) actions.touch(tile.id);
      actions.menu(open);
    }}
  >
    <MenuTrigger asChild>
      <IconButton size="sm" label={`Options for ${tileName(tile)}`} data-no-drag="">
        <MoreHorizontal />
      </IconButton>
    </MenuTrigger>
    <MenuContent align="end" className="w-60">
      <MenuItem onSelect={() => actions.open(tile.id)}>
        <Maximize2 /> Open
      </MenuItem>
      {canRefresh && (
        <MenuItem onSelect={() => actions.refresh(tile.id)}>
          <RefreshCw /> Refresh
        </MenuItem>
      )}
      {!locked && (
        <>
          {canEdit && (
            <MenuItem onSelect={() => actions.edit(tile.id)}>
              <Pencil /> Edit
            </MenuItem>
          )}
          <MenuSub>
            <MenuSubTrigger>
              <FolderInput /> Move to section
            </MenuSubTrigger>
            <MenuSubContent className="max-w-60">
              {tile.sectionId && <MenuItem onSelect={() => actions.group(tile.id, null)}>Top of the board</MenuItem>}
              {sections
                .filter((s) => s.id !== tile.sectionId)
                .map((s) => (
                  <MenuItem key={s.id} onSelect={() => actions.group(tile.id, s.id)}>
                    <span className="truncate">{s.title}</span>
                  </MenuItem>
                ))}
              <MenuItem onSelect={() => actions.groupInNew(tile.id)}>New section</MenuItem>
            </MenuSubContent>
          </MenuSub>
          <MenuSeparator />
          <MenuLabel>Size</MenuLabel>
          <MenuRadioGroup value={size} onValueChange={(v) => actions.resize(tile.id, v as TileSize)} className="grid grid-cols-4 gap-1 px-1 pb-1">
            {TILE_SIZES.map((s) => (
              <MenuRadioItem
                key={s}
                value={s}
                aria-label={SIZE_NAMES[s]}
                className="justify-center border border-transparent px-0 pl-0 font-medium uppercase data-[state=checked]:border-[var(--ds-hairline)] data-[state=checked]:bg-[var(--ds-overlay-hover)] [&>span:first-child]:hidden"
              >
                {s}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
          <MenuSeparator />
          <MenuItem variant="destructive" onSelect={() => actions.remove(tile.id)}>
            <Trash2 /> Remove
          </MenuItem>
        </>
      )}
      <MenuSeparator />
      <p className={cn('m-0 px-2 py-1.5 text-xs leading-4', MUTED, WRAP_TEXT)}>{whyHere(tile)}</p>
    </MenuContent>
  </Menu>
);
