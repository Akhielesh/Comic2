// "Undo that", by saying it (docs/features/comic-studio-v4.md § Undo by saying it): the Director's newest work that is
// still in place, taken back from its receipt. Pure: the free server answer, the undo_last tool and the chat box ask the
// same function, so they never disagree about what "that" is.
//
// An item the person has since changed is never undone with the rest: that would throw their newer work away. The rest is
// offered instead, by name.

import type { ComicDoc } from '../doc.js';
import { applyOps, type DocOp } from '../ops.js';
import { receiptItemState } from '../receipt.js';
import type { ReceiptItem } from '../receiptDoc.js';

/** "undo", "undo that", "go back", "take that back", "undo the last change". The whole message, nothing else. */
export const UNDO_SAYING_RE =
  /^\s*(?:(?:please|no|ok(?:ay)?|hmm+)[, ]+)?(?:undo(?: (?:that|it|this|(?:the |my |your )?last (?:change|one|thing|edit)))?|go back|(?:take|put) (?:that|it) back|revert(?: (?:that|it))?|change it back)(?:,? please)?\s*[.!]*\s*$/i;
/** The answer to "Do that?" when only part can be undone. */
export const UNDO_REST_RE = /^\s*(?:yes[, ]+)?undo the rest(?:,? please)?\s*[.!]*\s*$/i;

export interface UndoLast {
  /** 'ready': all of it. 'part': the person changed some of it since. 'stuck': they changed all of it. */
  status: 'ready' | 'part' | 'stuck' | 'nothing';
  /** The message whose work it is. */
  messageId?: string;
  ops: DocOp[];
  /** What the ops take back, in words. */
  labels: string[];
  /** What was changed since ("Page 2"), so it stays. */
  kept: string[];
}

const NOTHING: UndoLast = { status: 'nothing', ops: [], labels: [], kept: [] };
/** How far back "undo" looks. */
const LOOK_BACK = 40;

const words = (item: ReceiptItem): string => {
  const label = item.label.replace(/[.\s]+$/, '');
  return item.kind === 'page' && item.target ? `${label} (${item.target.toLowerCase()})` : label;
};

export function undoLast(doc: ComicDoc | null | undefined, opts: { messageId?: string } = {}): UndoLast {
  const conversation = doc?.conversation ?? [];
  for (let i = conversation.length - 1; doc && i >= Math.max(0, conversation.length - LOOK_BACK); i -= 1) {
    const m = conversation[i];
    if (m.role !== 'assistant' || (opts.messageId && m.id !== opts.messageId)) continue;
    const items = (m.receipt?.items ?? []).filter((item) => item.undoable && !item.draw && item.undo?.length);
    if (!items.length) continue;
    let now = doc;
    const ops: DocOp[] = [];
    const labels: string[] = [];
    const kept: string[] = [];
    let undone = 0;
    // Newest first: a later item of the same reply may sit on an earlier one.
    for (const item of [...items].reverse()) {
      const state = receiptItemState(now, item);
      if (state === 'undone') undone += 1;
      else if (state === 'live') {
        ops.push(...item.undo!);
        labels.push(words(item));
        now = applyOps(now, item.undo!);
      } else kept.push(item.target || 'that');
    }
    if (undone === items.length) continue;
    labels.reverse();
    kept.reverse();
    return { status: !ops.length ? 'stuck' : kept.length ? 'part' : 'ready', messageId: m.id, ops, labels, kept: [...new Set(kept)] };
  }
  return NOTHING;
}

const list = (parts: readonly string[]): string => (parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`);
const lower = (s: string): string => s.replace(/^[A-Z](?![A-Z])/, (c) => c.toLowerCase());

/** What to say: done, a question, or why not. */
export function undoLastReply(u: UndoLast, opts: { rest?: boolean } = {}): string {
  const did = u.labels.join('. ');
  const kept = list(u.kept.map(lower));
  switch (u.status) {
    case 'ready':
      return `Undid: ${did}.`;
    case 'part':
      return opts.rest ? `Undid: ${did}. I left ${kept} as you changed it.` : `You changed ${kept} after that, so I can only undo the rest: ${did}. Do that?`;
    case 'stuck':
      return `You changed ${kept} after that, so undoing it would lose your newer change. Nothing changed. Tell me what to put back and I'll do just that.`;
    case 'nothing':
      return 'There is nothing of mine left to undo. Earlier drawings are still in Versions.';
  }
}
