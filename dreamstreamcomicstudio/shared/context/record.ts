// What a chat remembers about its own context: the summary of its older turns, the messages kept word for word, and
// what the last answer measured. It is one extra record on the chat (ChatSession.context). The turns themselves are
// never changed or removed by it.
//
// A summary belongs to the turns it covers: it carries the id of the last one and a print of them all, in order. Any
// change to a covered turn (an edit, another answer version, a deletion) changes the print, so the summary no longer
// counts and is made again. The print holds no ids, which is why a branch, whose turns get new ids, can take it along.
// Every case is in record.test.ts and docs/features/chat-context.md.

import { EARLIER_KEPT, KEEP_RECENT_MAX, KEEP_RECENT_MIN, KEEP_RECENT_SHARE, MAX_PINNED, MAX_PINNED_CHARS, MAX_RECENT_MESSAGES } from './limits.js';

/** Who wrote a summary: a model, code that copied the words out, or the person. */
export type SummaryAuthor = 'model' | 'extract' | 'person';

export interface ContextSummary {
  text: string;
  /** The last turn it covers. */
  through: string;
  /** The print of every turn it covers, in order. */
  print: string;
  /** How many messages it covers. */
  turns: number;
  madeBy: SummaryAuthor;
  /** The person pressed "Compact now", or changed the words: it is used even while the whole chat would fit. */
  asked?: true;
  /** Something in it came from a connected account. It then stays away from free models, as those answers do. */
  connectorData?: true;
  model?: string;
  /** How many times older turns were folded into it. */
  rounds: number;
  at: number;
}

/** What the last answer said about its own size (ChatResponse.context). */
export interface ContextMeasure {
  model: string;
  size?: number;
  /** Everything a turn carries besides the conversation, estimated by the server. */
  instructions: number;
  tools: number;
  memory: number;
  answerTokens?: number;
  /** The provider's count over the estimate (budget.ts correctionOf). */
  correction?: number;
}

export interface ChatContextRecord {
  /** Off only when the person turned automatic summing up off for this chat. */
  auto?: false;
  /** Turns kept word for word, whatever is summed up. */
  pinned?: string[];
  summary?: ContextSummary;
  /** Summaries of a shorter beginning, newest first: what counts again when a later turn was changed. */
  earlier?: ContextSummary[];
  measured?: ContextMeasure;
}

/** The part of a turn this module reads. */
export interface ContextTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  attachments?: readonly { name: string; kind?: string }[];
  artifacts?: readonly { type: string }[];
}

/** A 53-bit hash (cyrb53): enough to notice a change, never a secret. */
const hash = (text: string, seed: string): string => {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  const all = `${seed}\u0000${text}`;
  for (let i = 0; i < all.length; i += 1) {
    const c = all.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
};

const printed = (turn: ContextTurn): string =>
  [turn.role, turn.content, (turn.attachments ?? []).map((a) => a.name).join('\u0001'), (turn.artifacts ?? []).map((a) => a.type).join('\u0001')].join('\u0002');

/** The print of these turns, in order. */
export const printOf = (turns: readonly ContextTurn[]): string => turns.reduce((print, turn) => hash(printed(turn), print), '');

/**
 * The newest summary that is still true of `turns` (the turns that are sent as history, oldest first): its last turn is
 * among them, with a newer one after it, and nothing up to there has changed.
 */
export const validSummary = (record: ChatContextRecord | undefined, turns: readonly ContextTurn[]): { summary: ContextSummary; covered: number } | null => {
  for (const summary of [record?.summary, ...(record?.earlier ?? [])]) {
    if (!summary?.text) continue;
    const at = turns.findIndex((t) => t.id === summary.through);
    if (at < 0 || at >= turns.length - 1) continue;
    if (printOf(turns.slice(0, at + 1)) === summary.print) return { summary, covered: at + 1 };
  }
  return null;
};

export interface HistoryPlan<T extends ContextTurn> {
  /** The summary to send, when older turns stay home. */
  summary?: ContextSummary;
  /** Covered turns that go along word for word, oldest first. */
  pinned: T[];
  /** The turns sent whole. */
  recent: T[];
  /** The summary exists but is not needed: everything fits this model as it is. */
  whole: boolean;
}

/**
 * What to send of a conversation. An automatic summary is used only when the whole chat would not fit comfortably
 * (`fitsWhole`), so moving to a roomier model brings the full text back. One the person asked for, or wrote, is always
 * used.
 */
export const planHistory = <T extends ContextTurn>(
  turns: readonly T[],
  record: ChatContextRecord | undefined,
  fitsWhole: (turns: readonly T[]) => boolean
): HistoryPlan<T> => {
  const valid = validSummary(record, turns);
  if (!valid) return { pinned: [], recent: [...turns], whole: false };
  if (!valid.summary.asked && turns.length <= MAX_RECENT_MESSAGES && fitsWhole(turns)) return { pinned: [], recent: [...turns], whole: true };
  return { summary: valid.summary, pinned: pinnedAmong(turns.slice(0, valid.covered), record?.pinned), recent: turns.slice(valid.covered), whole: false };
};

/** The kept-word-for-word turns among these, within what one request may carry; the newest win. */
export const pinnedAmong = <T extends ContextTurn>(turns: readonly T[], pinned: readonly string[] | undefined): T[] => {
  if (!pinned?.length) return [];
  const wanted = new Set(pinned);
  let room = MAX_PINNED_CHARS;
  const out: T[] = [];
  for (let i = turns.length - 1; i >= 0 && out.length < MAX_PINNED; i -= 1) {
    const turn = turns[i];
    if (!wanted.has(turn.id) || turn.content.length > room) continue;
    room -= turn.content.length;
    out.unshift(turn);
  }
  return out;
};

/**
 * How many of the oldest turns to sum up: all but the newest, which stay whole up to a share of the room, and at least
 * KEEP_RECENT_MIN. What stays starts with something the person said. 0 when there is nothing old enough.
 */
export const turnsToFold = <T extends ContextTurn>(turns: readonly T[], room: number, tokensOf: (turn: T) => number, keepMin = KEEP_RECENT_MIN): number => {
  let kept = 0;
  let tokens = 0;
  while (kept < turns.length && kept < KEEP_RECENT_MAX) {
    const next = tokensOf(turns[turns.length - 1 - kept]);
    if (kept >= keepMin && tokens + next > room * KEEP_RECENT_SHARE) break;
    tokens += next;
    kept += 1;
  }
  let fold = turns.length - kept;
  while (fold > 0 && turns[fold]?.role !== 'user') fold -= 1;
  return fold;
};

/**
 * Put a new summary on the record, unless the turns it was made from changed while it was being written (then null, and
 * the old record stays). The summary before it is kept for a while: it is what counts again if a newer covered turn is
 * edited later.
 */
export const withSummary = (record: ChatContextRecord | undefined, turns: readonly ContextTurn[], summary: ContextSummary): ChatContextRecord | null => {
  const at = turns.findIndex((t) => t.id === summary.through);
  if (at < 0 || printOf(turns.slice(0, at + 1)) !== summary.print) return null;
  const older = [record?.summary, ...(record?.earlier ?? [])].filter((s): s is ContextSummary => Boolean(s?.text) && s!.turns < summary.turns).slice(0, EARLIER_KEPT);
  const next: ChatContextRecord = { ...record, summary };
  if (older.length) next.earlier = older;
  else delete next.earlier;
  return next;
};

/** The person's own words in place of the summary. An empty text takes the summary away. */
export const withEditedSummary = (record: ChatContextRecord, summary: ContextSummary, text: string, at: number): ChatContextRecord => {
  const { model: _model, ...rest } = summary;
  const earlier = (record.earlier ?? []).filter((s) => s.turns < summary.turns);
  if (!text.trim()) {
    const { summary: _gone, earlier: _old, ...left } = record;
    return left;
  }
  return { ...record, summary: { ...rest, text: text.trim(), madeBy: 'person', asked: true, at }, ...(earlier.length ? { earlier } : {}) };
};

export const withPin = (record: ChatContextRecord | undefined, turnId: string, on: boolean): ChatContextRecord => {
  const rest = (record?.pinned ?? []).filter((id) => id !== turnId);
  const pinned = on ? [...rest, turnId].slice(-MAX_PINNED) : rest;
  const { pinned: _old, ...left } = record ?? {};
  return pinned.length ? { ...left, pinned } : left;
};

export const withAuto = (record: ChatContextRecord | undefined, on: boolean): ChatContextRecord => {
  const { auto: _old, ...left } = record ?? {};
  return on ? left : { ...left, auto: false };
};
