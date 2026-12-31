// How long one chat turn may go on looking things up.
//
// Nine rounds of slow lookups can take many minutes, and the person waits in front of a spinner. Past the soft limit no
// further round starts: the model writes the answer from what is there. Past the hard limit even that call is given up,
// unless its words are already arriving, and the turn ends with what was found.
//
// Agent runs, videos and pictures take minutes by nature and keep their own limits, so their time is not counted. A turn
// that calls no tool is never cut.

export interface TurnClockLimits {
  softMs: number;
  hardMs: number;
}

/** Kept free before the hard limit for writing the answer. */
const CLOSING_MS = 25_000;
/** The least a lookup is given once its turn came. */
const MIN_TOOL_MS = 5_000;
const DEFAULTS: TurnClockLimits = { softMs: 150_000, hardMs: 240_000 };

const ms = (raw: string | undefined, fallback: number): number => {
  const value = Number(raw);
  return raw && Number.isFinite(value) && value > 0 ? value : fallback;
};

export const turnClockLimits = (env: NodeJS.ProcessEnv = process.env): TurnClockLimits => {
  const softMs = ms(env.CHAT_TURN_SOFT_MS, DEFAULTS.softMs);
  // The hard limit always leaves room to write after the soft one.
  return { softMs, hardMs: Math.max(ms(env.CHAT_TURN_HARD_MS, DEFAULTS.hardMs), softMs + CLOSING_MS) };
};

export interface TurnClock {
  /** Time spent so far, without what is not counted. */
  elapsed(): number;
  /** May another round of lookups start, with what a round took so far? */
  roundFits(roundsDone: number): boolean;
  /** Time is nearly up: the model should start writing. */
  nearlyUp(): boolean;
  /** The longest one tool may take now. */
  toolMs(own: number | undefined): number | undefined;
  /** Time left for the call that writes the answer. */
  closingMs(): number;
  /** Time that does not count (an agent run). */
  skip(ms: number): void;
}

export const createTurnClock = (limits: TurnClockLimits, now: () => number = Date.now): TurnClock => {
  const startedAt = now();
  let skipped = 0;
  const elapsed = () => now() - startedAt - skipped;
  const lookupsEnd = limits.hardMs - CLOSING_MS;
  return {
    elapsed,
    roundFits(roundsDone) {
      const spent = elapsed();
      if (spent >= limits.softMs) return false;
      return !roundsDone || spent + spent / roundsDone <= lookupsEnd;
    },
    nearlyUp: () => elapsed() >= limits.softMs * 0.7,
    // A tool without a limit of its own keeps going: cutting an agent run would lose the record of what it spent.
    toolMs: (own) => (own === undefined ? undefined : Math.min(own, Math.max(MIN_TOOL_MS, lookupsEnd - elapsed()))),
    closingMs: () => Math.max(CLOSING_MS, limits.hardMs - elapsed()),
    skip(ms) {
      skipped += Math.max(0, ms);
    }
  };
};
