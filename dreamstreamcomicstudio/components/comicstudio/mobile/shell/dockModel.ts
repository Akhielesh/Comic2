// The Director Dock's words and gestures (dr-dock; docs/features/director-dock.md), pure so they are unit-tested and the
// dock, its rail pill and the QA scene all read them one way.
//
// What the dock says, first match wins:
//   held     an approval waits (attention.ts needsYouOf: an open spend gate, or a plan of work waiting for its one
//            Approve): "Waiting for your OK". Never a price, a money word, a colour or an Approve: the approval card in
//            the ask sheet states the price once, in the person's own format. Not while the pages are being written.
//   working  the Director's turn, a job, a plan run or renders still drawing: the chat's live line, word for word
//            (ActivityLine.tsx activityLineLabel).
//   idle     a message of this tab that did not go, else the last sentence of the Director's latest reply, else the
//            prompt. A sentence that carries a price, a share of usage or a money word is never shown on the dock, nor
//            one that asks for an Approve: while idle nothing waits for one (held would show), so such a sentence is
//            stale (a gate declined with Not now, one that expired or was replaced: none of them posts a new message).

import type { ComicDoc, Msg } from '../../../../shared/comic/doc';
import { needsYouOf } from '../../../../shared/comic/attention';
import { sourceTailOf } from '../../../../shared/comic/voice';
import { offerWaits } from '../../../../shared/comic/workPlan';
import { activityLineLabel, type LiveLineSource } from '../../conversation/ActivityLine';
import type { ComicStudioController } from '../../useStudio';

export type DockKind = 'held' | 'working' | 'idle';

export const DOCK_HELD_LINE = 'Waiting for your OK';
export const DOCK_PROMPT_LINE = 'Ask the Director about this board';
export const DOCK_FAILED_LINE = 'Your message didn’t go. Open to try again.';
export const DOCK_REPLIED_LINE = 'The Director replied. Open to read it.';
/** While a press is held long enough to talk: letting go opens the sheet with the mic listening. */
export const DOCK_HOLD_LINE = 'Let go to talk';
/** The rail pill's one word per state (a phone held sideways has a 72 px rail). */
export const DOCK_WORDS: Readonly<Record<DockKind, string>> = { held: 'Waiting', working: 'Working', idle: 'Ask' };

export interface DockView {
  kind: DockKind;
  /** The one line the dock shows. */
  line: string;
  /** Notes waiting in Up next. */
  queued: number;
  /** working: what the elapsed clock counts (a new key starts it again), and when that line began (this tab's clock). */
  clockKey?: string;
  since?: number;
}

export type DockSource = LiveLineSource & Pick<ComicStudioController, 'queue' | 'pendingMessage' | 'writingPages'>;

/**
 * A price, a share of usage or a money word (charged, cost, paid, spent, price, free, allowance…): such a sentence never
 * shows on the dock. The outage reply's "nothing was charged" and "(free to wait)" are such words: the dock says what the
 * comic is doing, never money. A story sentence that only sounds like one ("Maya charges the gate") falls back to the
 * sentence before it, or to the replied line.
 */
const MONEY =
  /[$€£¥]\s?\d|\d\s?(?:%|percent\b)|\bcents?\b|\bdollars?\b|\bof your usage\b|\bcredits?\b|\b(?:charg(?:e|ed|es|ing)|costs?|costing|paid|pay(?:s|ing|ment)?|spen(?:d|ds|ding|t)|prices?|priced|free|allowance)\b/i;
/**
 * A sentence about approving ("Approve to start, or change anything first.", "Tap Approve."): never on the dock. The dock
 * never shows an Approve, and once nothing waits (a declined, expired or replaced gate leaves its line the latest reply)
 * the sentence would ask for an approval that is no longer open.
 */
const APPROVAL = /\bapprov/i;
const MAX_LINE = 200;

/** A reply's words as plain text (markdown marks, links and code fences out, the side answer's Source tail left out). */
export const plainReplyText = (text: string): string => {
  const body = sourceTailOf(typeof text === 'string' ? text : '').body;
  return body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/^\s{0,3}(?:#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)/gm, '')
    .replace(/(\*\*|__|\*|_|~~)(?=\S)([\s\S]*?\S)\1/g, '$2')
    .replace(/\s+/g, ' ')
    .trim();
};

/** The sentences of a plain text, in order. */
const sentencesOf = (text: string): string[] =>
  text
    .split(/(?<=[.!?…])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

const clip = (s: string): string => (s.length > MAX_LINE ? `${s.slice(0, MAX_LINE - 1).trimEnd()}…` : s);

/**
 * The last sentence of the Director's latest reply (its shown words, never what waits behind More), skipping a sentence
 * that names a price or a share of usage, or asks for an Approve. Null before the Director has said anything; the
 * "replied" line when the latest reply has no words the dock may show.
 */
export const lastDirectorSentence = (doc: Pick<ComicDoc, 'conversation'> | null | undefined): string | null => {
  const conv = Array.isArray(doc?.conversation) ? (doc!.conversation as Msg[]) : [];
  for (let i = conv.length - 1; i >= 0; i -= 1) {
    const m = conv[i];
    if (m?.role !== 'assistant') continue;
    const sentences = sentencesOf(plainReplyText(m.text || ''));
    for (let j = sentences.length - 1; j >= 0; j -= 1) if (!MONEY.test(sentences[j]) && !APPROVAL.test(sentences[j])) return clip(sentences[j]);
    return DOCK_REPLIED_LINE;
  }
  return null;
};

/** What the dock shows right now. */
export const dockViewOf = (studio: DockSource): DockView => {
  const queued = Array.isArray(studio.queue) ? studio.queue.length : 0;
  // While the Book card itself waits (for the pages, a picture, a look) it has nothing to approve: the live line, or the
  // Director's last words, say what happens.
  const nothingYet = !!studio.doc && studio.doc.gate?.status !== 'open' && !!offerWaits(studio.doc, { planning: !!studio.writingPages });
  if (needsYouOf(studio.doc)?.why === 'approval' && !nothingYet) return { kind: 'held', line: DOCK_HELD_LINE, queued };
  const live = activityLineLabel(studio);
  if (live || studio.messageBusy || studio.cancelling) {
    const line = live?.label ?? (studio.messageBusy ? 'Thinking…' : 'Working…');
    const latest = live?.latest;
    // The clock counts how long this line has been the line: a new step (or a new label for it) starts it again.
    return { kind: 'working', line, queued, clockKey: `${latest?.id ?? 'run'}|${line}`, ...(latest && Number.isFinite(latest.at) ? { since: latest.at } : {}) };
  }
  if (studio.pendingMessage?.status === 'failed') return { kind: 'idle', line: DOCK_FAILED_LINE, queued };
  return { kind: 'idle', line: lastDirectorSentence(studio.doc) ?? DOCK_PROMPT_LINE, queued };
};

/** The words a screen reader hears when the dock's state changes (polite; never every new step of a run). */
export const dockAnnouncement = (view: Pick<DockView, 'kind' | 'line'>): string =>
  view.kind === 'held' ? DOCK_HELD_LINE : view.kind === 'working' ? 'The Director is working' : view.line;

/** A swipe up at least this far (and more up than across) opens the sheet. */
export const DOCK_SWIPE_PX = 32;

export type DockRelease = 'open' | 'dictate' | 'none';

/**
 * What letting go of the dock does: a press held long enough to talk dictates; a swipe up opens the sheet; anything else
 * that moved does nothing (a tap that did not move is the button's own click).
 */
export const dockRelease = (g: { dx: number; dy: number; armed: boolean }): DockRelease => {
  if (g.armed) return 'dictate';
  if (g.dy <= -DOCK_SWIPE_PX && Math.abs(g.dy) > Math.abs(g.dx)) return 'open';
  return 'none';
};

/** "0:07", "4:32", "72:05": minutes and seconds of an elapsed time (never negative). */
export const formatElapsed = (ms: number): string => {
  const s = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
