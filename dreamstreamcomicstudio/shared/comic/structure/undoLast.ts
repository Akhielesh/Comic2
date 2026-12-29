// "Undo that", by saying it (docs/features/comic-studio-v4.md § Undo by saying it): the Director's newest work that is
// still in place, taken back from its receipt. Pure: the free server answer, the undo_last tool and the chat box ask the
// same function, so they never disagree about what "that" is.
//
// An item the person has since changed is never undone with the rest: that would throw their newer work away. The rest is
// offered instead, by name.
//
// "That" is always the newest reply that changed something. When none of it can be undone (a drawing, pages written
// again) the answer names it and says why; an older change is never undone in its place.

import type { ComicDoc } from '../doc.js';
import { applyOps, type DocOp } from '../ops.js';
import { drawWords, receiptItemState } from '../receipt.js';
import type { ReceiptItem } from '../receiptDoc.js';

/** "undo", "undo that", "go back", "take that back", "undo the last change". The whole message, nothing else. */
export const UNDO_SAYING_RE =
  /^\s*(?:(?:please|no|ok(?:ay)?|hmm+)[, ]+)?(?:undo(?: (?:that|it|this|(?:the |my |your )?last (?:change|one|thing|edit)))?|go back|(?:take|put) (?:that|it) back|revert(?: (?:that|it))?|change it back)(?:,? please)?\s*[.!]*\s*$/i;
/** The answer to "Do that?" when only part can be undone. */
export const UNDO_REST_RE = /^\s*(?:yes[, ]+)?undo the rest(?:,? please)?\s*[.!]*\s*$/i;

export interface UndoLast {
  /** 'ready': all of it. 'part': the person changed some of it since. 'stuck': they changed all of it. 'cannot': none of
   *  it has an Undo (`fixed`, `drew`). */
  status: 'ready' | 'part' | 'stuck' | 'cannot' | 'nothing';
  /** The message whose work it is. */
  messageId?: string;
  ops: DocOp[];
  /** What the ops take back, in words. */
  labels: string[];
  /** What was changed since ("Page 2"), so it stays. */
  kept: string[];
  /** What it changed that has no Undo, in words ("Rewrote page 3"). */
  fixed?: string[];
  /** What it drew: "page 3". `again`: over a drawing that is still in Versions. `now`: it is drawing right now. */
  drew?: { what: string; again: boolean; now: boolean };
  /** 'stuck' only because a page of it is drawing now: nothing of it is undone until that is done. */
  waits?: true;
}

const NOTHING: UndoLast = { status: 'nothing', ops: [], labels: [], kept: [] };
/** How far back "undo" looks. */
const LOOK_BACK = 40;

const words = (item: ReceiptItem): string => {
  const label = item.label.replace(/[.\s]+$/, '');
  return item.kind === 'page' && item.target ? `${label} (${item.target.toLowerCase()})` : label;
};

/** The drawings among these items that are on the page or on their way: one that failed, or that the person has already
 *  put back, is nothing to undo. */
const drawings = (doc: ComicDoc, items: readonly ReceiptItem[]): UndoLast['drew'] => {
  const made = items.flatMap((item) => {
    const state = item.draw ? receiptItemState(doc, item) : 'gone';
    return item.draw && state !== 'gone' && state !== 'failed' && state !== 'previous' ? [{ draw: item.draw, state }] : [];
  });
  if (!made.length) return undefined;
  const what = drawWords(doc, made.flatMap((d) => d.draw.targets)).replace(/^(?:Pages?|The) /, (s) => s.toLowerCase());
  return { what, again: made.some((d) => !!d.draw.prev), now: made.some((d) => d.state === 'drawing') };
};

export function undoLast(doc: ComicDoc | null | undefined, opts: { messageId?: string } = {}): UndoLast {
  const conversation = doc?.conversation ?? [];
  for (let i = conversation.length - 1; doc && i >= Math.max(0, conversation.length - LOOK_BACK); i -= 1) {
    const m = conversation[i];
    if (m.role !== 'assistant' || (opts.messageId && m.id !== opts.messageId)) continue;
    const all = m.receipt?.items ?? [];
    const items = all.filter((item) => item.undoable && !item.draw && item.undo?.length);
    const fixed = all.filter((item) => !item.draw && !items.includes(item)).map(words);
    const drew = drawings(doc, all);
    const rest = { ...(fixed.length ? { fixed } : {}), ...(drew ? { drew } : {}) };
    if (!items.length) {
      if (!fixed.length && !drew) continue;
      return { status: 'cannot', messageId: m.id, ops: [], labels: [], kept: [], ...rest };
    }
    let now = doc;
    const ops: DocOp[] = [];
    const labels: string[] = [];
    const kept: string[] = [];
    let undone = 0;
    let waits = false;
    // Newest first: a later item of the same reply may sit on an earlier one.
    for (const item of [...items].reverse()) {
      const state = receiptItemState(now, item);
      if (state === 'undone') undone += 1;
      else if (state === 'live') {
        ops.push(...item.undo!);
        labels.push(words(item));
        now = applyOps(now, item.undo!);
      } else {
        if (state === 'waiting') waits = true;
        kept.push(item.target || 'that');
      }
    }
    if (undone === items.length) continue;
    if (waits) return { status: 'stuck', messageId: m.id, ops: [], labels: [], kept: [...new Set(kept)], waits, ...rest };
    labels.reverse();
    kept.reverse();
    return { status: !ops.length ? 'stuck' : kept.length ? 'part' : 'ready', messageId: m.id, ops, labels, kept: [...new Set(kept)], ...rest };
  }
  return NOTHING;
}

const list = (parts: readonly string[]): string => (parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`);
const lower = (s: string): string => s.replace(/^[A-Z](?![A-Z])/, (c) => c.toLowerCase());

/** A few of them by name, the rest counted. */
const some = (parts: readonly string[]): string => (parts.length > 4 ? `${parts.slice(0, 3).join('. ')}. And ${parts.length - 3} more changes` : parts.join('. '));
/** Why none of it can be undone, by name. */
const cannot = (u: UndoLast): string => {
  const said: string[] = [];
  if (u.fixed?.length) said.push(`I can't undo the newest change: ${some(u.fixed)}. It can't be put back exactly as it was.`);
  if (u.drew) {
    const { what, again, now } = u.drew;
    said.push(`${now ? `I'm drawing ${what} now` : `${said.length ? 'I also drew' : 'The newest thing I did was draw'} ${what}${again ? ' again' : ''}`}, and a drawing can't be undone.${again ? ' The one before it is in Versions.' : ''}`);
  }
  return `${said.join(' ')} Nothing changed.${u.fixed?.length ? " Tell me what to put back and I'll do just that." : ''}`;
};
/** What stays when the rest of the same reply was undone. */
const stays = (u: UndoLast): string =>
  `${u.fixed?.length ? ` This part has no Undo, so it stays: ${some(u.fixed)}.` : ''}${u.drew ? ` A drawing can't be undone, so ${u.drew.what} ${u.drew.now ? 'will be' : 'is'} as I drew it.` : ''}`;

/** What to say: done, a question, or why not. */
export function undoLastReply(u: UndoLast, opts: { rest?: boolean } = {}): string {
  const did = u.labels.join('. ');
  const kept = list(u.kept.map(lower));
  switch (u.status) {
    case 'ready':
      return `Undid: ${did}.${stays(u)}`;
    case 'part':
      return opts.rest ? `Undid: ${did}. I left ${kept} as you changed it.` : `You changed ${kept} after that, so I can only undo the rest: ${did}. Do that?`;
    case 'stuck':
      if (u.waits) return 'Part of that is being drawn now, so I can\'t undo it yet. Nothing changed. Ask again when the drawing is done.';
      return `You changed ${kept} after that, so undoing it would lose your newer change. Nothing changed. Tell me what to put back and I'll do just that.`;
    case 'cannot':
      return cannot(u);
    case 'nothing':
      return 'There is nothing of mine left to undo. Earlier drawings are still in Versions.';
  }
}
