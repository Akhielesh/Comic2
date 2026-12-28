// What the board bar sends to the planner and what comes back. Tiles are named by a short ref ("t3"), so the
// model never sees or invents an id; the app turns refs back into tiles.
import type { BoardOp, BoardPurpose, NewTile, TileSize } from './types.js';

export interface PlannerTile {
  ref: string;
  tool: string;
  /** Empty for the person's own data: only its kind and label are sent. */
  args: Record<string, unknown>;
  label: string;
  view?: string;
  size?: TileSize;
  /** The section's ref. */
  section?: string;
  /** What the tile says now, for public data only: "$204.20, up 1.4%". */
  now?: string;
}

export interface PlannerBoard {
  name: string;
  purpose?: Pick<BoardPurpose, 'kind' | 'subject' | 'start' | 'end'>;
  /** Sections by ref ("s1") and title; a tile names its section by ref. */
  sections?: { ref: string; title: string }[];
  tiles: PlannerTile[];
}

export interface PlannedBoard {
  name: string;
  icon?: string;
  reason?: string;
  purpose?: BoardPurpose;
  /** `tiles` are positions in the board's tile list. */
  sections?: { title: string; tiles: number[] }[];
  tiles: NewTile[];
}

export interface DroppedChange {
  label: string;
  reason: string;
}

export type BoardPlanResult =
  /** Ops against the board that was sent; a tileId is that board's ref, or 'new1' for a tile the plan adds. */
  | { kind: 'ops'; ops: BoardOp[]; dropped: DroppedChange[] }
  | { kind: 'create'; board: PlannedBoard; dropped: DroppedChange[] }
  | { kind: 'answer'; text: string; refs: string[] }
  | { kind: 'clarify'; question: string; options: { label: string; command: string }[] };

// ---------------------------------------------------------------- changes asked for in chat ------

/**
 * One change to a board, named the way a person would ("the weather", "gold"): the server that writes these
 * cannot see the board, so the app finds the tile, and leaves alone anything it cannot tell apart.
 */
export type BoardChange =
  | { do: 'add'; tile: NewTile; at?: 'first' | 'last' }
  | { do: 'remove'; tile: string }
  /** Point the same kind of tile at something else: the weather at Porto. */
  | { do: 'change'; tile: string; to: string }
  | { do: 'replace'; tile: string; with: NewTile }
  | { do: 'size'; tile: string; size: TileSize }
  | { do: 'move'; tile: string; at: 'first' | 'last' }
  | { do: 'board'; name?: string; icon?: string; about?: string };

export interface BoardUpdate {
  /** Made by the server once per request, so opening an old chat again does not repeat the change. */
  id: string;
  /** The board's name as the person said it. Absent: the board that is open, or was last. */
  board?: string;
  changes: BoardChange[];
}
