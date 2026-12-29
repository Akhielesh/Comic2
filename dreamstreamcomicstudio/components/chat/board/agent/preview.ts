// The quiet line that says what Enter is about to do, worked out on the device while the person types.
import type { Board, TileSummaries } from '../../../../shared/board/types';
import { applyOps, describeOps } from '../../../../shared/board/ops';
import { isCreateSentence, parseLocal } from '../../../../services/board/commandGrammar';
import { entriesIn, entriesLine, ownWords } from '../../../../services/board/entries';

/** A receipt in the past tense as a plan: "Removed Gold" to "Remove Gold". */
const INFINITIVE: Record<string, string> = {
  Added: 'Add', Removed: 'Remove', Swapped: 'Swap', Changed: 'Change', Resized: 'Resize', Moved: 'Move', Renamed: 'Rename', Grouped: 'Group', Updated: 'Update', Refreshing: 'Refresh'
};
const toPlan = (receipt: string) => receipt.replace(/(^|\. )([A-Z]\w+)/g, (all, lead: string, verb: string) => (INFINITIVE[verb] ? `${lead}${INFINITIVE[verb]}` : all));

/** It has the person's own details in it, so nothing leaves the device before they say so. */
const ASK_FIRST = 'Ask before it goes to the AI';

/** Null when there is nothing useful to say yet. */
export const commandPreview = (draft: string, board: Board | null, ctx: { summaries: TileSummaries; lastTouchedTileId?: string }): string | null => {
  const text = draft.trim();
  if (text.length < 3) return null;
  const written = entriesIn(text, board);
  if (written) {
    if (!board) return 'Start a board with it';
    const rest = written.rest.length ? commandPreview(written.rest.join('; '), board, ctx) : null;
    return toPlan([...(rest ? [rest] : []), entriesLine(written, board)].join('. '));
  }
  const out = parseLocal(text, board, ctx);
  switch (out.kind) {
    case 'ops': {
      if (!board) return out.ops.every((o) => o.op === 'add') ? 'Start a board with it' : null;
      const about = out.ops.find((o) => o.op === 'board' && o.purpose);
      if (about && about.op === 'board') return `Point this board at ${about.purpose!.subject}`;
      const opts = { now: '', newId: (p: string) => p };
      return toPlan(describeOps(board, applyOps({ ...board, locked: undefined }, out.ops, opts).applied)) || null;
    }
    case 'clarify':
      return 'Ask which one';
    case 'create':
      if (!out.plan && ownWords(text)) return ASK_FIRST;
      return out.plan ? `Make a new board, ${out.plan.name}` : 'Make a new board';
    case 'undo':
      return 'Undo the last change';
    case 'lock':
      return out.locked ? 'Lock this board' : 'Unlock this board';
    case 'answer':
      return board ? 'Answer from this board' : null;
    case 'miss':
      if (ownWords(text)) return ASK_FIRST;
      // Half a sentence is not a request yet.
      return text.includes(' ') && (isCreateSentence(text) || text.split(/\s+/).length > 3) ? 'Work it out with the AI' : null;
    default:
      return null;
  }
};
