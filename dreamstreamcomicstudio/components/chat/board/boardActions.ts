// What a tile can ask the board to do. One object that never changes, so passing it re-renders nothing.
import type React from 'react';
import type { TileSize } from '../../../shared/board/types';
import type { DatasetKind } from '../../../shared/board/data/types';

export interface BoardActions {
  open(tileId: string): void;
  edit(tileId: string): void;
  refresh(tileId: string): void;
  resize(tileId: string, size: TileSize): void;
  remove(tileId: string): void;
  /** Into a section, out of every section (null), or into a new one. */
  group(tileId: string, sectionId: string | null): void;
  groupInNew(tileId: string): void;
  /** Point the tile back at what it showed before. */
  keepPrevious(tileId: string): void;
  importData(kind: DatasetKind | undefined, text?: string): void;
  connect(): void;
  /** Pick the tile up: from its header with a pointer, from its handle with the keyboard. */
  grab(event: React.PointerEvent, tileId: string): void;
  grabKey(event: React.KeyboardEvent, tileId: string): void;
  /** Drag an edge or the corner. */
  stretch(event: React.PointerEvent, tileId: string, edge: 'right' | 'bottom' | 'corner'): void;
  /** Something inside the tile was used where it stands: a row ticked, a card turned. Counts as opening it. */
  used(tileId: string): void;
  /** The tile the person last used, so "make it bigger" knows which. */
  touch(tileId: string): void;
  /** A menu opened or closed: nothing new may appear while one is open. */
  menu(open: boolean): void;
}
