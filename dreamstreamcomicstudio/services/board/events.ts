// Things that happen on a board that others may want to know about (what the person opens, what they look at).

/** Fired when a person opens a tile in full. */
export const BOARD_TILE_OPENED = 'dreamstream:board-tile-opened';
export interface BoardTileOpened {
  boardId: string;
  tileId: string;
  tool: string;
}

export const tellTileOpened = (detail: BoardTileOpened): void => {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent<BoardTileOpened>(BOARD_TILE_OPENED, { detail }));
};
