// A synthetic Director turn with a work receipt (docs/features/work-receipts.md), for the Gallery demo and the
// `work-receipts` QA scene. Pure: it applies invented edits to the comic it is given (a new outfit for the first cast
// member, a new title, a new line on page 1, a redraw of page 1) and builds the receipt the way the server does
// (shared/comic/receipt.ts buildReceipt from the turn's commits), so every Undo in the demo is the real one. No
// network, no amounts, no real person's data.

import { getRender, type ComicDoc, type Msg, type RenderTarget } from '../../../shared/comic/doc';
import { applyOps, type DocOp } from '../../../shared/comic/ops';
import { buildReceipt, type ReceiptCommit, type ReceiptStep } from '../../../shared/comic/receipt';
import type { Voice } from '../../../shared/comic/voice';

/** Where the demo's redraw stands: still drawing, landed (Keep the previous version), or the title changed since. */
export type ReceiptDemoState = 'landed' | 'drawing' | 'changed';

export interface ReceiptDemoOptions {
  voice?: Voice;
  state?: ReceiptDemoState;
  /** A step that could not finish (the row says so). */
  failedStep?: boolean;
  /** The messages' clock. */
  at?: number;
}

const REPLY: Readonly<Record<Voice, string>> = {
  young: 'Done! The coat is red now, so you can spot it fast. I gave the story a new name too.',
  simple: 'Done — the coat is red now so it stands out by the water. I renamed the story to match.',
  balanced: 'Done — the coat is red now, so it stands out against the green bank. I renamed the story to match and gave page 1 a new line.',
  detailed:
    'Done — the coat is red now, so the eye lands on it first against the green bank. I renamed the story to match the new mood and gave page 1 a clearer opening line.'
};

/** The comic after the demo turn, and the reply carrying its receipt (`reply.receipt`). */
export function receiptDemo(base: ComicDoc, opts: ReceiptDemoOptions = {}): { doc: ComicDoc; reply: Msg; ask: Msg } {
  const at = opts.at ?? base.updatedAt ?? 0;
  const voice = opts.voice ?? 'balanced';
  const commits: ReceiptCommit[] = [];
  let doc = base;
  const commit = (ops: DocOp[]) => {
    commits.push({ before: doc, ops });
    doc = applyOps(doc, ops, at);
  };
  const lead = base.cast[0];
  if (lead) commit([{ op: 'character', id: lead.id, patch: { look: { ...lead.look, outfit: 'a red raincoat' } } }]);
  commit([{ op: 'brief', patch: { title: 'Red Coat Day' } }]);
  const page = base.pages[0];
  const panel = page?.panels.find((p) => p.lines.length > 0);
  const line = panel?.lines[0];
  if (page && panel && line) commit([{ op: 'line', pageId: page.id, panelId: panel.id, id: line.id, patch: { text: 'Splash!' } }]);

  // The redraw of page 1 (no money Undo; "Keep the previous version" once it lands).
  const target: RenderTarget | null = page ? { kind: 'page', id: page.id } : null;
  const prev = target ? getRender(base, target)?.asset?.path : undefined;
  if (target) doc = applyOps(doc, [{ op: 'render', target, patch: { status: 'queued' } }], at);
  const steps: ReceiptStep[] = [
    { label: 'Updating the cast', ok: true },
    { label: 'Updating the story', ok: true },
    { label: 'Editing page 1', ok: true },
    ...(target ? [{ label: 'Drawing page 1', ok: true }] : []),
    ...(opts.failedStep ? [{ label: 'Checking the lettering', ok: false }] : [])
  ];
  const receipt = buildReceipt({ commits, doc, draws: target ? [{ target, ...(prev ? { prev } : {}) }] : [], steps, voice });

  const state = opts.state ?? 'landed';
  if (target && state !== 'drawing') {
    const path = `${prev ?? `demo/${target.kind}`}.v2`;
    doc = applyOps(doc, [{ op: 'render', target, patch: { status: 'ready', asset: { path, source: 'generated', at: at + 1 } } }], at + 1);
  }
  if (state === 'changed') doc = applyOps(doc, [{ op: 'brief', patch: { title: 'Rainy Day' } }], at + 2);

  const ask: Msg = { id: 'rc_demo_u0', role: 'user', text: 'Give the coat a bright red so it pops, and rename it', at: at + 10 };
  const reply: Msg = { id: 'rc_demo_a0', role: 'assistant', text: REPLY[voice], at: at + 20, ...(receipt ? { receipt } : {}) };
  return { doc: { ...doc, conversation: [...(doc.conversation || []), ask, reply] }, reply, ask };
}
