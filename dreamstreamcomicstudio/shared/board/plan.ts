// What the board bar sends to the planner and what comes back. Tiles are named by a short ref ("t3"), so the
// model never sees or invents an id; the app turns refs back into tiles.
import type { BoardOp, BoardPurpose, NewTile, TileSize } from './types';

export interface PlannerTile {
  ref: string;
  tool: string;
  /** Empty for the person's own data: only its kind and label are sent. */
  args: Record<string, unknown>;
  label: string;
  view?: string;
  size?: TileSize;
  /** The section's title. */
  section?: string;
  /** What the tile says now, for public data only: "$204.20, up 1.4%". */
  now?: string;
}

export interface PlannerBoard {
  name: string;
  purpose?: Pick<BoardPurpose, 'kind' | 'subject' | 'start' | 'end'>;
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
