// What a chat turn remembers about its own tool calls, so it stops doing what does not work.
//
// Without this a model could send one failing script nine times, or look the same thing up in every round, and the turn
// ended with nothing. Three things are noticed:
//   - the same call again: one that failed for a reason that will not change is not run a second time (a busy service or
//     a dropped download may be asked once more), and a lookup that worked is not paid for again;
//   - the same tool failing the same way twice: the model is told so, with what to do instead;
//   - a tool that failed in three rounds without working once: it is off for the rest of the turn.
//
// Pure. Everything said here is our own words: a tool's error text is third-party data and never leaves its fence.

export interface RanCall {
  tool: string;
  args: Record<string, unknown>;
  ok: boolean;
  /** The failure in one line, compared with the last one of this tool. */
  summary: string;
  /** The same call may work a second time. */
  retryable?: boolean;
  /** The arguments could not be read, so there is nothing to compare. */
  unreadable?: boolean;
  /** Not run (refused below). */
  refused?: boolean;
}

export interface ToolLoopGuard {
  /** Before a call runs: what the model reads instead when it should not. */
  refuse(tool: string, args: Record<string, unknown>): Refusal | null;
  /** After a round, in the order of its calls: a note for the end of a result, or undefined. */
  settle(round: RanCall[]): (string | undefined)[];
  /** Off for the rest of the turn. */
  isOff(tool: string): boolean;
  /** Rounds in a row that brought nothing new: only calls that were not run. */
  readonly idleRounds: number;
  /** Earlier results were shortened to make room, so a repeated lookup is a real one again. */
  forgetLookups(): void;
}

export interface Refusal {
  text: string;
  /** The result is already there: not a failure. */
  known: boolean;
}

const ROUNDS_BEFORE_OFF = 3;

/**
 * Lookups that return the same thing twice in one turn. A positive list: a write, something that is made, a script, an
 * agent run or a connected account is never taken for one.
 */
const LOOKUP =
  /^(?:web_search|image_search|video_search|read_url|read_file|wiki_lookup|show_map|compare_stocks|define_word|word_assoc|convert_currency|exchange_rate|crypto_price|country_info|zip_lookup|world_time|sun_times|sky_tonight|public_holidays|hacker_news|github_repo|npm_package|pypi_package|(?:get|search|find|list|lookup)_[a-z0-9_]+)$/;

/** Another tool to try when one keeps failing, in order. Named only when it is on the table. */
const INSTEAD: Record<string, string[]> = {
  web_search: ['wiki_lookup', 'get_news', 'read_url'],
  read_url: ['web_search'],
  read_file: ['run_python'],
  get_stock: ['get_news', 'web_search'],
  find_places: ['web_search', 'show_map'],
  get_directions: ['show_map', 'web_search'],
  get_news: ['web_search'],
  find_recipe: ['web_search', 'cook_along'],
  image_search: ['web_search']
};

const tidy = (value: unknown): unknown => {
  if (typeof value === 'string') return value.includes('\n') ? value.trim() : value.trim().replace(/\s+/g, ' ');
  if (Array.isArray(value)) return value.map(tidy);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, inner]) => [key, tidy(inner)])
  );
};

/** One call, whatever the order of its arguments or the space around them. */
const stableKey = (tool: string, args: Record<string, unknown>): string => `${tool} ${JSON.stringify(tidy(args))}`;

/** Line numbers and amounts differ between two failures of one kind; the rest is what tells them apart. */
const signature = (summary: string): string => summary.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().slice(0, 200);

export const createToolLoopGuard = (offered: ReadonlySet<string>): ToolLoopGuard => {
  const failed = new Map<string, { times: number; retryable: boolean }>();
  const known = new Set<string>();
  /** Lookups of the round being put together. */
  const asking = new Set<string>();
  const tools = new Map<string, { rounds: number; last: string; same: number }>();
  const off = new Set<string>();
  let idleRounds = 0;

  const instead = (tool: string): string => {
    const other = (INSTEAD[tool] ?? ['web_search']).find((name) => name !== tool && offered.has(name) && !off.has(name));
    if (tool === 'run_python') {
      return 'Do not send another version of the same script. Work it out a different way (another library, smaller steps), or answer without it and say in one line what could not be calculated.';
    }
    return `Do not send it again in other words. ${other ? `Use ${other} instead, or answer` : 'Answer'} with what you have and say in one line what is missing.`;
  };

  return {
    refuse(tool, args) {
      if (off.has(tool)) {
        return { known: false, text: `Not run: ${tool} failed in ${ROUNDS_BEFORE_OFF} rounds, so it is off for the rest of this turn. ${instead(tool)}` };
      }
      const key = stableKey(tool, args);
      const before = failed.get(key);
      if (before && (!before.retryable || before.times > 1)) {
        return { known: false, text: `Not run again: this exact call already failed${before.times > 1 ? ' twice' : ''}, and it would fail the same way. ${instead(tool)}` };
      }
      if (known.has(key)) {
        return { known: true, text: 'Not run again: this turn already has the result of this exact call. It is above. Use it, or look up something that is still missing.' };
      }
      if (LOOKUP.test(tool)) {
        if (asking.has(key)) return { known: true, text: 'Not run twice: the same call is in this round already. Read its result.' };
        asking.add(key);
      }
      return null;
    },

    settle(round) {
      asking.clear();
      idleRounds = round.length && round.every((c) => c.refused) ? idleRounds + 1 : 0;
      const ran = round.filter((c) => !c.refused);
      for (const c of ran) {
        if (c.unreadable) continue;
        const key = stableKey(c.tool, c.args);
        if (c.ok) {
          failed.delete(key);
          if (LOOKUP.test(c.tool)) known.add(key);
        } else failed.set(key, { times: (failed.get(key)?.times ?? 0) + 1, retryable: Boolean(c.retryable) });
      }
      const notes = new Map<string, string>();
      for (const tool of new Set(ran.map((c) => c.tool))) {
        const calls = ran.filter((c) => c.tool === tool);
        if (calls.some((c) => c.ok)) {
          tools.delete(tool);
          continue;
        }
        const now = signature(calls[calls.length - 1].summary);
        const state = tools.get(tool);
        const same = state?.last === now ? state.same + 1 : 1;
        const rounds = (state?.rounds ?? 0) + 1;
        tools.set(tool, { rounds, last: now, same });
        if (rounds >= ROUNDS_BEFORE_OFF) {
          off.add(tool);
          notes.set(tool, `${tool} has now failed in ${rounds} rounds, so it is off for the rest of this turn. ${instead(tool)}`);
        } else if (same === 2) notes.set(tool, `${tool} has failed the same way twice. ${instead(tool)}`);
      }
      // Said once per tool, on the last of its calls.
      return round.map((c, i) => (!c.refused && !round.slice(i + 1).some((d) => d.tool === c.tool && !d.refused) ? notes.get(c.tool) : undefined));
    },

    isOff: (tool) => off.has(tool),
    get idleRounds() {
      return idleRounds;
    },
    forgetLookups() {
      known.clear();
    }
  };
};
