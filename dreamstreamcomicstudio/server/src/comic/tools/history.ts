// Director tool group "history" (versions plan §9; docs/features/comic-studio-v4.md § Undo by saying it).
//
//   undo_last {rest?}   FREE. Takes back the Director's newest work that is still in place, from its receipt
//                       (shared/comic/structure/undoLast.ts). Part of it changed by the person since: it says so and
//                       offers the rest, and never undoes their change. "Undo that" on its own is answered before the
//                       Director with no model call (intents.ts); this is for the same ask inside a longer sentence.
//
// Comic History's own tools (COMIC_HISTORY: history, restore_from_history, save_version) join this group when they ship;
// historyToolGroupEnabled is their switch.

import { undoLast, undoLastReply } from '../../../../shared/comic/structure/undoLast.js';
import { UNDO_COMMIT_LABEL } from '../receipts.js';
import { defineTool, type DirectorTool, type ToolGroup } from '../extensions.js';
import { isHistoryEnabled } from '../history/hooks.js';
import type { DirectorTurn } from '../tools.js';
import type { StudioContext } from '../types.js';
import { commitGuarded } from './lettering.js';

export function undoLastTool(ctx: StudioContext, turn: DirectorTurn): DirectorTool {
  return defineTool(
    'undo_last',
    'free',
    "Undo your newest change that is still in place (\"undo that\", \"go back to how it was\"). If they changed part of it since, it says what it can undo; pass rest:true only after they agree.",
    { type: 'object', properties: { rest: { type: 'boolean', description: 'They agreed to undo only what they have not changed since.' } } },
    (args) => {
      const u = undoLast(ctx.session.doc);
      const rest = args.rest === true;
      if (u.status === 'ready' || (u.status === 'part' && rest)) {
        const g = commitGuarded(ctx, turn, u.ops, `${UNDO_COMMIT_LABEL}: ${u.labels[0]}`, { unitOf: () => 'undo' });
        if (!g.allowed.length) return g.note || 'Nothing changed.';
      }
      return undoLastReply(u, { rest });
    }
  );
}

export const historyToolGroup: ToolGroup = {
  id: 'history',
  priority: 6,
  when: (ctx) => undoLast(ctx.session.doc).status !== 'nothing',
  tools: (ctx, turn) => (undoLast(ctx.session.doc).status === 'nothing' ? [] : [undoLastTool(ctx, turn)]),
  activity: { undo_last: 'Undoing that' }
};

/** Whether Comic History's own tools are on (COMIC_HISTORY). undo_last does not need it. */
export const historyToolGroupEnabled = (): boolean => isHistoryEnabled();
