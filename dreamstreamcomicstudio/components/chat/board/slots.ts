// The props of the board's parts, fixed here so each part can be built on its own.
import type React from 'react';
import type { Board, BoardSuggestion, BoardTile, TileDensity, TileSize, TileSummaries } from '../../../shared/board/types';
import type { DatasetKind } from '../../../shared/board/data/types';
import type { CommandResult } from '../../../services/board/runCommand';

/** The line at the top that says what matters now. */
export interface BoardBriefProps {
  board: Board;
  summaries: TileSummaries;
  onFocusTile: (tileId: string) => void;
}

/** One proposed change under the brief, with Apply and Not now. */
export interface SuggestionStripProps {
  board: Board;
  summaries: TileSummaries;
  /** True while the person is typing, dragging or has a menu open: nothing new appears. */
  busy: boolean;
  /** `auto`: the board does it by itself, nobody pressed Apply. */
  onApply: (suggestion: BoardSuggestion, auto?: boolean) => void;
  onHighlight: (tileIds: string[]) => void;
}

/** The bar that takes plain words. */
export interface BoardAgentBarProps {
  board: Board | null;
  summaries: TileSummaries;
  lastTouchedTileId?: string;
  /** The host's sidebar toggle. */
  leading?: React.ReactNode;
  /** Hands a question or a link to the chat. */
  onAsk?: (text: string) => void;
  /** After every result, so the view can switch board, read changed tiles again and highlight. */
  onResult: (result: CommandResult) => void;
}

/** A tile that shows the person's own data. */
export interface PersonalTileProps {
  tile: BoardTile;
  size: TileSize;
  density: TileDensity;
  onImport: (kind: DatasetKind, initialText?: string) => void;
}

export interface ImportSheetProps {
  open: boolean;
  boardId: string | null;
  kind?: DatasetKind;
  initialText?: string;
  initialFile?: File;
  onClose: () => void;
  onDone: (datasetId: string, kind: DatasetKind) => void;
}
