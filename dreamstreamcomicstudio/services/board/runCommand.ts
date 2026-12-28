import type { Board, BoardOp, TileSummaries } from '../../shared/board/types';

export interface CommandContext {
  board: Board | null;
  /** The tile the person last touched, so "make it bigger" knows which. */
  lastTouchedTileId?: string;
  summaries: TileSummaries;
  signal?: AbortSignal;
}

export interface CommandOption {
  label: string;
  ops?: BoardOp[];
  command?: string;
}

export type CommandResult =
  | { kind: 'applied'; receipt: string; entryId?: string; changedTileIds: string[]; dropped?: { label: string; reason: string }[] }
  | { kind: 'created'; boardId: string; receipt: string }
  | { kind: 'answer'; text: string; tileIds?: string[] }
  | { kind: 'clarify'; question: string; options: CommandOption[] }
  | { kind: 'unavailable'; message: string };

/** Plain words to a board change: the on-device grammar first, then the planner. An edit never creates a board. */
export const runCommand = async (_text: string, _ctx: CommandContext): Promise<CommandResult> => ({
  kind: 'unavailable',
  message: 'Not available yet.'
});
