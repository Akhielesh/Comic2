import type { CapabilityNotice, ChatToolEvent } from '../../apiTypes';
import type { ChatTurn } from '../../services/chatStorage';
import type { RunStep } from './RunStrip';
import { stepWorked, toolWords, type ReceiptStep } from './turnStage';

// Where each thing the server has to say about an answer belongs (ChatMessageView.tsx):
//   - something the model tried and got past: only a broken bar in the line above the answer, and its step inside it;
//   - something that changes how far to trust the answer: before the answer, because it is needed while reading;
//   - an answer that is not finished: at its end, where the reader is when it matters, with the way to go on.

export interface AnswerNote {
  level: CapabilityNotice['level'];
  message: string;
  fix?: string;
  /** The same thing, this many times. */
  count: number;
}

export interface TurnNotes {
  /** To know before reading. */
  first: AnswerNote[];
  /** Why the answer is not the whole of it. */
  unfinished: string | null;
}

const NOTHING: TurnNotes = { first: [], unfinished: null };

/** Tools that are a way of working: a try that failed says nothing once a later one worked. */
const METHODS = new Set(['run_python', 'read_url', 'web_search']);

/** What the model got past by itself, in the server's words, today's and older ones. An unknown tool is a name it made up. */
const PAST = /^(the model initially returned an empty answer|too long for one step|unknown tool$)/i;

/** Arguments that arrived in pieces: the model sends them again, unless its steps or its patience ran out. */
const UNREADABLE = /^unreadable tool arguments/i;

/** The page a step was about. */
const addressIn = (e: ChatToolEvent): string => /https?:\/\/\S+/.exec(`${e.query ?? ''} ${e.summary ?? ''}`)?.[0] ?? '';

/**
 * A step about this page. One that worked without naming its address is another page, because a long title can push the
 * address out of the summary; only older steps, which saved no summary, get the benefit of the doubt. With no page known
 * (one that did not answer in time is not named) every try that failed may have been it, and none that worked was.
 */
const isAbout = (page: string | undefined, e: ChatToolEvent): boolean => {
  const address = addressIn(e);
  return page && address ? address.includes(page) : !e.summary || !stepWorked(e);
};

/**
 * The same step worked after it had failed. Another page does not stand in for one that could not be read, because the
 * person may have named it; it does when a search came first, because the page was then one of the model's own finds.
 */
const gotPast = (n: CapabilityNotice, events: readonly ChatToolEvent[]): boolean => {
  let same = events.filter((e) => e.tool === n.tool);
  // A request that arrived in pieces is sent again for the same page.
  if (n.tool === 'read_url' && !UNREADABLE.test(n.message)) {
    const page = /^Couldn't read (\S+)/.exec(n.message)?.[1];
    const unread = events.findIndex((e) => e.tool === 'read_url' && !stepWorked(e) && isAbout(page, e));
    if (same.some(stepWorked) && events.slice(0, Math.max(unread, 0)).some((e) => e.tool === 'web_search' && stepWorked(e))) return true;
    same = same.filter((e) => isAbout(page, e));
  }
  const failed = same.map(stepWorked).lastIndexOf(false);
  return same.slice(failed + 1).some(stepWorked);
};

const isStepLimit = (n: CapabilityNotice): boolean => n.tool === 'step_limit' || /step tool limit/i.test(n.message);

/** Of everything said about usage, only this ends an answer early. */
const isLookupStop = (n: CapabilityNotice): boolean => n.tool === 'usage_budget' && /stopped its live lookups/i.test(n.message);

/** A key only the operator can set, or a file of theirs, means nothing to the person reading (the admin dashboard lists those). */
const SETTING = /\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b|\bdocs\//;

/** For whoever runs the app: it asks nothing of the person who reads the answer. */
const OPERATOR_ONLY = new Set(['guardrail:pii_email']);

const AMOUNT = 'An amount in this answer has no source behind it. Check it before you use it.';

const WORDS: Record<string, string> = {
  'python error': 'The calculation did not run, so its numbers are not checked.',
  'python runtime unavailable': 'The calculation could not run, so its numbers are not checked.',
  'no image-generation key': 'No picture was made. That needs an image key of your own.',
  'the answer states a monetary figure that no tool or source confirmed — treat that number as unverified, not a current/live value.': AMOUNT
};

/** The server says this of a step without naming it. */
const TOO_SLOW = /^did not answer in time$/i;
const BROKE = /^stopped on an error$/i;

/** The check of a chart counts what was left out, in words meant for the model. */
const LEFT_OUT_OF_CHART = /^render_chart left out /i;

const RANK: Record<CapabilityNotice['level'], number> = { error: 0, warn: 1, info: 2 };

const wordsFor = (n: CapabilityNotice): string => {
  if (UNREADABLE.test(n.message) && n.tool) return `One step did not run: ${toolWords(n.tool).name}. Ask for it again if you need it.`;
  // Its message ends in the amount it found, so it is known by its name.
  if (n.tool === 'guardrail:unverified_figures') return AMOUNT;
  if (TOO_SLOW.test(n.message) && n.tool) return `${toolWords(n.tool).name} did not answer in time.`;
  if (BROKE.test(n.message) && n.tool) return `${toolWords(n.tool).name} stopped on an error.`;
  if (LEFT_OUT_OF_CHART.test(n.message)) return 'Some points are missing from the chart, because their values or labels could not be read.';
  return WORDS[n.message.trim().toLowerCase()] ?? n.message;
};

export const turnNotesOf = (turn: Pick<ChatTurn, 'notices' | 'toolEvents'>): TurnNotes => {
  if (!turn.notices?.length) return NOTHING;
  const events = turn.toolEvents ?? [];
  const first = new Map<string, AnswerNote>();
  let unfinished: string | null = null;
  for (const n of turn.notices) {
    const method = UNREADABLE.test(n.message) || (n.tool && !n.fix && METHODS.has(n.tool));
    if (OPERATOR_ONLY.has(n.tool ?? '')) continue;
    if (isStepLimit(n)) unfinished = 'This answer ran out of steps.';
    else if (isLookupStop(n)) unfinished ??= 'This answer stopped looking things up to stay within your usage.';
    else if (PAST.test(n.message) || (method && gotPast(n, events))) continue;
    else {
      const message = wordsFor(n);
      const fix = n.fix && !SETTING.test(n.fix) ? n.fix : undefined;
      const key = `${message}:${fix ?? ''}`;
      const same = first.get(key);
      // Two checks look at the amounts of an answer, so this one said twice is still one thing.
      if (same) same.count += message === AMOUNT ? 0 : 1;
      else first.set(key, { level: n.level, message, ...(fix ? { fix } : {}), count: 1 });
    }
  }
  return { first: [...first.values()].sort((a, b) => RANK[a.level] - RANK[b.level]), unfinished };
};

/** The marks of a run (RunStrip.tsx). */
export const stripOf = (steps: readonly ReceiptStep[]): RunStep[] => steps.map((s) => s.state);
