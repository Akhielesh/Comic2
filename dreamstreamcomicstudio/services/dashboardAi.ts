// The older entry point of the board bar, kept while a screen still calls it. All the work is in
// services/board/runCommand.ts; this only maps its results onto the three outcomes that screen knows.
import { getDashboard } from './customDashboards';
import { runCommand } from './board/runCommand';

export interface DashboardCommandResult {
  kind: 'created' | 'updated' | 'error';
  dashboardId?: string;
  message: string;
  changedTileIds?: string[];
}

export const runDashboardCommand = async (command: string, board: { id: string } | null): Promise<DashboardCommandResult> => {
  const res = await runCommand(command, { board: (board && getDashboard(board.id)) ?? null, summaries: {} });
  switch (res.kind) {
    case 'created':
      return { kind: 'created', dashboardId: res.boardId, message: `${res.receipt}.` };
    case 'applied':
      return { kind: 'updated', dashboardId: board?.id, changedTileIds: res.changedTileIds, message: `${res.receipt}.` };
    case 'answer':
      return { kind: 'error', message: res.text };
    case 'clarify':
      return { kind: 'error', message: `${res.question}${res.options.length ? ` ${res.options.map((o) => o.label).join(', ')}.` : ''}` };
    default:
      return { kind: 'error', message: res.message };
  }
};
