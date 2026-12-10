// A Director turn that stopped part-way continues (RES-1, dr-resume item 1; docs/features/reliability.md).
//
// The comic keeps one small private record of its Director turn (ComicDoc.lastTurn, op `last_turn`): 'running' from the
// person's message, cleared by a reply that went through or a Stop, 'failed' when the turn could not finish (a model
// failure, a crash, the studio restarting mid-turn), with what it had already done. The failed reply's Try again chip
// sends the same words with `resume: true`; the Director then reads a RESUME line in its DOC SUMMARY (in the tail, outside
// the VOICE block): what is already done and kept, and that it finishes only the rest — never a second quote or approval,
// never a page, sheet or cover queued, drawn or drawing again. Pure helpers here; director.ts and session.ts use them.

import { LAST_TURN_DONE_MAX, LAST_TURN_LINE_MAX, getRender, newId, type ComicDoc, type LastTurn, type Msg, type NextStep, type RenderTarget } from '../../../shared/comic/doc.js';

/** The same words, as a person retyping or tapping Try again would send them. */
const words = (text: string): string => text.replace(/\s+/g, ' ').trim().toLowerCase();

/** The comic's failed turn this message continues (same words), or undefined. */
export const resumableTurn = (doc: ComicDoc, text: string): LastTurn | undefined => {
  const turn = doc.lastTurn;
  return turn?.status === 'failed' && words(turn.text) === words(text) && !!words(text) ? turn : undefined;
};

/** A render target as a person names it ("page 2", "the cover", "Maya's sheet"). */
export const targetWords = (doc: ComicDoc, target: RenderTarget): string => {
  switch (target.kind) {
    case 'page': {
      const page = doc.pages.find((p) => p.id === target.id);
      return page ? `page ${page.n}` : 'a page';
    }
    case 'cover':
      return 'the cover';
    case 'sheet': {
      const who = doc.cast.find((c) => c.id === target.id);
      return who ? `${who.name}'s sheet` : 'a character sheet';
    }
    case 'place': {
      const where = doc.places.find((p) => p.id === target.id);
      return where ? `the ${where.name} sheet` : 'a place sheet';
    }
    default:
      return 'a style option';
  }
};

const clip = (s: string) => (s.length > LAST_TURN_LINE_MAX ? `${s.slice(0, LAST_TURN_LINE_MAX - 1).trimEnd()}…` : s);

/**
 * What a turn had already done when it stopped: the steps that went through (their receipt labels), the drawings it
 * queued (and whether they are drawn, drawing or waiting), and an approval it opened. At most LAST_TURN_DONE_MAX lines.
 */
export const doneLinesOf = (input: { steps: readonly { label: string; ok: boolean }[]; runs?: readonly RenderTarget[]; doc: ComicDoc; gateBefore?: string }): string[] => {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (line: string) => {
    const l = clip(line.trim());
    if (l && !seen.has(l.toLowerCase())) {
      seen.add(l.toLowerCase());
      out.push(l);
    }
  };
  for (const s of input.steps) if (s.ok) add(s.label);
  const keyOf = (t: RenderTarget) => `${t.kind}:${'id' in t ? t.id : ''}`;
  const runs = [...new Map((input.runs ?? []).map((t) => [keyOf(t), t])).values()];
  for (const target of runs) {
    const status = getRender(input.doc, target)?.status;
    const state = status === 'ready' ? 'drawn' : status === 'rendering' ? 'drawing' : status === 'queued' ? 'queued' : status === 'failed' ? 'did not draw' : '';
    if (state) add(`${targetWords(input.doc, target)} ${state}`);
  }
  const gate = input.doc.gate;
  if (gate?.status === 'open' && gate.id !== input.gateBefore) add(`an approval card is open (${gate.title})`);
  return out.slice(0, LAST_TURN_DONE_MAX);
};

/**
 * The DOC SUMMARY's RESUME lines for a Try again that continues `turn`: first the rule (the reply says in one sentence
 * what is already done and finishes only the rest, never quoting, approving or drawing again what is there), then what
 * is done and kept. Two lines, so the summary's per-line clip can only ever shorten the list, never the rule.
 */
export const resumeLines = (turn: LastTurn): [string, string] => {
  const done = turn.done?.length ? turn.done.join('; ') : 'nothing recorded; the summary above shows what the comic already has';
  return [
    'RESUME: this message is Try again on your last turn, which stopped part-way on these same words. Start your reply with one ' +
      'short sentence saying what is already done, then do only what is left. Never queue, quote or redraw a page, sheet or cover ' +
      'that is drawn, drawing or queued; never ask again what was answered; an open approval stays the one approval.',
    `RESUME, already done and kept: ${done}.`
  ];
};

/**
 * The comic as the failed turn found it, for reading the person's words the same way again: its conversation up to (not
 * including) that turn's message, so "yes" still answers the offer it answered then, not the failure reply.
 */
export const docBeforeTurn = (doc: ComicDoc, turn: LastTurn): ComicDoc => {
  const at = doc.conversation.findIndex((m) => m.id === turn.msgId);
  return at < 0 ? doc : { ...doc, conversation: doc.conversation.slice(0, at) };
};

/** The failed turn's record: what it did (`doneLinesOf`) and whether it queued any drawing. */
export const failedTurn = (base: Omit<LastTurn, 'status' | 'done' | 'drew'>, done: string[], runs?: readonly RenderTarget[]): LastTurn => ({
  ...base,
  status: 'failed',
  ...(done.length ? { done } : {}),
  ...(runs?.length ? { drew: true as const } : {})
});

/** The Try again chip of a reply that stopped part-way: the same words, continuing the turn. */
export const resumeStep = (text: string): NextStep => ({ label: 'Try again', say: text, resume: true });

/** The line said when the studio restarted in the middle of a turn (session recovery). */
export const RESTARTED_TURN_TEXT = 'I stopped part-way through that when the studio restarted. Try again picks up where I left off.';

/**
 * On a load after a restart, a turn still 'running' died with the process: it becomes 'failed' (what it did is in the
 * comic itself; the summary shows it) and one assistant line says so, with Try again that continues it. Nothing else.
 */
export const interruptedTurnOps = (doc: ComicDoc, now: number): [{ op: 'last_turn'; turn: LastTurn }, { op: 'message'; msg: Msg }] | [] => {
  const turn = doc.lastTurn;
  if (turn?.status !== 'running') return [];
  return [
    { op: 'last_turn', turn: { ...turn, status: 'failed' } },
    { op: 'message', msg: { id: newId('msg'), role: 'assistant', text: RESTARTED_TURN_TEXT, at: now, nextSteps: [resumeStep(turn.text)] } }
  ];
};
