// The limits of a coding turn. Looking, changing, running and fixing takes more rounds than answering a question, and
// three things that nine rounds keep small would otherwise grow with it: how long the turn's hold must last, how much
// is sent again on every round, and an ending that reads as finished when it is not.
//
// Used by ai/chat.ts for a turn whose `maxToolRounds` is above the ordinary limit, for one that becomes long because of
// what it does (`growsLong`), and for the clock of any turn that can run code (repo_run). Other turns are not touched.

import type { ChatMessage } from './providers/types.js';

/** Tool rounds of a turn that works in a repository (routes/chat.ts asks for it, ai/chat.ts never runs more). */
export const LONG_TURN_ROUNDS = 24;

/**
 * The tools that do work in a repository. A turn that was only offered them because the message may be about code, or
 * because it looked into the person's GitHub, gets the rounds above from the first of these it calls; looking around
 * (repo_browse, repo_read) does not make it longer.
 */
export const LONG_TURN_TOOLS: readonly string[] = ['repo_create', 'repo_write', 'repo_run', 'repo_ship'];

/**
 * No tool round starts after this. The usage budget counts a turn's hold for 20 minutes
 * (server/sql/user_usage_budgets.sql), so a turn has to be settled well before that: from here at most one wait for a
 * run (toolDeadline.ts, 200 s) and one closing answer (config CHAT_STREAM_MAX_TOTAL_MS, 5 min) can still follow.
 */
export const LONG_TURN_MS = 10 * 60_000;

/** Tool results and commits of one turn, in characters: above the first, the oldest are shortened down to the second. */
export const SHORTEN_ABOVE_CHARS = 120_000;
export const SHORTEN_TO_CHARS = 60_000;
/** A result this short stays as it is. */
const SHORT_CHARS = 1_800;
const KEEP_HEAD = 700;

export const LONG_TURN_TIME_NOTICE =
  'This turn worked for as long as one turn may, so it stopped here. What was committed is safe on GitHub. Ask to continue and it carries on from there.';

export const LONG_TURN_NOT_RUN =
  'Not run: this turn has used its time. Answer now: say what is done, what was run and what it returned, and what is left. Do not call any more tools.';

/** Said once, with the last call of a long turn, so the ending is a report of where the work stands. */
export const LONG_TURN_LAST_WORDS =
  'No more tool calls fit in this turn. Answer now: what is done, what was run and what it returned, and what is left to do. Claim nothing you did not read in a result.';

/** An old result: its first lines, the names of the files it held, and how to see it again. */
export const shortenResult = (name: string, text: string): string => {
  if (text.length <= SHORT_CHARS) return text;
  const cut = text.lastIndexOf('\n', KEEP_HEAD);
  const head = text.slice(0, cut > 200 ? cut : KEEP_HEAD);
  const files = text.slice(head.length).split('\n').filter((line) => line.startsWith('=== ')).map((line) => line.slice(0, 160)).slice(0, 20);
  return [
    head,
    ...files,
    `… ${(text.length - head.length).toLocaleString('en-US')} characters of this earlier result were left out to make room. Call ${name} again if you need them.`
  ].join('\n');
};

/**
 * The arguments of an old commit without the text of its files (repo_read has it). The text is dropped, never
 * replaced by words in its place: a model that copies this shape is told there is nothing to write, instead of
 * committing a placeholder.
 */
export const shortenCommit = (args: Record<string, unknown>): Record<string, unknown> => ({
  ...args,
  files: (Array.isArray(args.files) ? args.files : []).map((raw) => {
    const file = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    return {
      path: file.path,
      ...(typeof file.content === 'string' ? { sentCharacters: file.content.length } : {}),
      ...(Array.isArray(file.edits) ? { sentEdits: file.edits.length } : {}),
      ...(file.delete === true ? { delete: true } : {})
    };
  })
});

interface Entry {
  round: number;
  at: number;
  chars: number;
  shorter: (message: ChatMessage) => ChatMessage;
  /** What it takes once shortened (known only then). */
  done?: true;
}

export interface TurnLog {
  /** The message just pushed is a tool's result; `text` is that result before it was wrapped. */
  result(round: number, name: string, text: string): void;
  /** The message just pushed asks for tools; `shorter` drops the file text of the commits in it. */
  calls(round: number, chars: number, shorter: (message: ChatMessage) => ChatMessage): void;
  /**
   * Before the next call: when this turn's results have grown past the limit, shorten the oldest, never those of the
   * latest round. In one large step, because every change to earlier messages costs the vendor's prompt cache.
   */
  makeRoom(): number;
}

/** Follows what the rounds of one turn added to `messages`. `wrap` puts the untrusted-data fence back around a result. */
export const createTurnLog = (messages: ChatMessage[], wrap: (name: string, text: string) => string): TurnLog => {
  const entries: Entry[] = [];
  return {
    result(round, name, text) {
      entries.push({
        round,
        at: messages.length - 1,
        chars: text.length,
        shorter: (message) => ({ ...message, content: wrap(name, shortenResult(name, text)) })
      });
    },
    calls(round, chars, shorter) {
      entries.push({ round, at: messages.length - 1, chars, shorter });
    },
    makeRoom() {
      const latest = entries.reduce((max, e) => Math.max(max, e.round), 0);
      let total = entries.reduce((sum, e) => sum + e.chars, 0);
      if (total <= SHORTEN_ABOVE_CHARS) return 0;
      let shortened = 0;
      for (const entry of entries) {
        if (total <= SHORTEN_TO_CHARS) break;
        if (entry.done || entry.round === latest || entry.chars <= SHORT_CHARS) continue;
        const before = messages[entry.at];
        const after = entry.shorter(before);
        messages[entry.at] = after;
        const size = sizeOf(after);
        total -= entry.chars - size;
        entry.chars = size;
        entry.done = true;
        shortened += 1;
      }
      return shortened;
    }
  };
};

const sizeOf = (message: ChatMessage): number =>
  (typeof message.content === 'string' ? message.content.length : 0) +
  (message.tool_calls || []).reduce((sum, call) => sum + (call.function.arguments || '').length, 0);
