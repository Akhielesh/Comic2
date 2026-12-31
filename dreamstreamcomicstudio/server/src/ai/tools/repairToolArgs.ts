// The arguments of a tool call, read from the text a model wrote.
//
// A model writes the arguments as one JSON object, with whole scripts, tables and pages inside its strings. Two things
// go wrong with that text, and they need opposite answers:
//   - it is complete but not valid JSON (a real line break inside a script, a regex backslash, a trailing comma, a
//     missing last brace): it can be put right without changing what it says, so the tool runs;
//   - it stops part-way (the output limit, a dropped connection): nothing here may guess the rest. A cut script must not
//     run, and half a table must not be drawn as if it were the whole one.
//
// Pure, and aware of strings throughout: nothing inside a string is dropped, and only the outermost object is ever
// returned (an inner object of a cut payload is a valid object too, with the wrong arguments in it).

export type UnreadableReason =
  /** The text stops before the object does. */
  | 'cut'
  /** Complete, but not JSON, even after the repairs below. */
  | 'unreadable'
  /** Two objects one after the other: two calls that arrived as one. */
  | 'joined';

export interface ToolArguments {
  args: Record<string, unknown>;
  /** The text was not valid as written and was put right. */
  recovered: boolean;
  /** Not readable: do not run the tool. */
  malformed: boolean;
  /** Set with `malformed`. */
  reason?: UnreadableReason;
  /** Set with `malformed`: how many characters arrived. */
  chars?: number;
  /** 'unreadable': the character (from 1) where reading stopped, and a few characters around it. */
  at?: number;
  near?: string;
  /** Repaired, but a required argument is not in it. */
  missing?: string[];
}

export interface ReadOptions {
  /** How the model's reply ended. After 'length' or 'cut' a missing bracket is a missing rest. */
  finishReason?: 'stop' | 'length' | 'cut';
  /** The tool's required argument names, checked on repaired arguments only: the tool itself answers for the others. */
  required?: readonly string[];
}

type JsonObject = Record<string, unknown>;
const isObject = (v: unknown): v is JsonObject => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

const CONTROL: Record<string, string> = { '\n': '\\n', '\r': '\\r', '\t': '\\t', '\b': '\\b', '\f': '\\f' };
const escaped = (ch: string): string => CONTROL[ch] ?? `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`;

interface Repaired {
  /** The outermost object, put right as far as possible. */
  text: string;
  /** Where each character of `text` came from. */
  from: number[];
  state: 'closed' | 'open' | 'in-string' | 'crossed';
  /** The brackets still open at the end, outermost first. */
  open: string[];
  /** The last character outside white space, and whether it closed a string. */
  last: string;
  /** What follows the object. */
  rest: string;
}

/** Walk the object that starts at `start`, escaping what JSON does not allow in a string and dropping trailing commas. */
const repairFrom = (src: string, start: number): Repaired => {
  const out: string[] = [];
  const from: number[] = [];
  const open: string[] = [];
  let inString = false;
  let last = '';
  const put = (text: string, at: number) => {
    out.push(text);
    for (let k = 0; k < text.length; k += 1) from.push(at);
  };
  const done = (state: Repaired['state'], end: number): Repaired => ({ text: out.join(''), from, state, open: [...open], last, rest: src.slice(end) });

  for (let i = start; i < src.length; i += 1) {
    const ch = src[i];
    if (inString) {
      if (ch === '"') {
        inString = false;
        last = '"';
        put(ch, i);
      } else if (ch === '\\') {
        const next = src[i + 1];
        if (next === undefined) return done('in-string', src.length);
        if (next === 'u' ? /^[0-9a-fA-F]{4}$/.test(src.slice(i + 2, i + 6)) : '"\\/bfnrt'.includes(next)) {
          put(ch + next, i);
          i += 1;
        } else put('\\\\', i);
      } else put(ch < ' ' ? escaped(ch) : ch, i);
      continue;
    }
    if (ch === '"') {
      inString = true;
      put(ch, i);
      continue;
    }
    if (ch === '}' || ch === ']') {
      if (open.at(-1) !== (ch === '}' ? '{' : '[')) return done('crossed', i);
      if (last === ',') {
        // The comma before a closing bracket: drop it, and the space after it.
        while (out.length && /^\s*$/.test(out[out.length - 1])) {
          out.pop();
          from.pop();
        }
        out.pop();
        from.pop();
      }
      open.pop();
      last = ch;
      put(ch, i);
      if (!open.length) return done('closed', i + 1);
      continue;
    }
    if (ch === '{' || ch === '[') open.push(ch);
    if (!/\s/.test(ch)) last = ch;
    put(ch, i);
  }
  return done(inString ? 'in-string' : 'open', src.length);
};

/** Only the fence around the whole text: a fence inside a string belongs to a script or a document. */
const withoutOuterFence = (raw: string): string => raw.trim().replace(/^```[\w-]*[ \t]*\r?\n?/, '');

/** Where the JSON parser stopped, in the text it was given. */
const parserStop = (error: unknown, length: number): number => {
  const at = /position (\d+)/.exec(String((error as Error)?.message || ''))?.[1];
  return at === undefined ? Math.max(0, length - 1) : Number(at);
};

/** Read the arguments of one tool call. Total: every text gives an answer. */
export const readToolArguments = (raw: string | undefined, opts: ReadOptions = {}): ToolArguments => {
  const source = raw || '';
  if (!source.trim() || source.trim() === '{}') return { args: {}, recovered: false, malformed: false };

  const failed = (reason: UnreadableReason, more: Partial<ToolArguments> = {}): ToolArguments => ({
    args: {},
    recovered: false,
    malformed: true,
    reason,
    chars: source.length,
    ...more
  });
  const interrupted = opts.finishReason === 'length' || opts.finishReason === 'cut';
  const recovered = (args: JsonObject): ToolArguments => {
    const missing = (opts.required || []).filter((name) => args[name] === undefined);
    return missing.length ? failed(interrupted ? 'cut' : 'unreadable', { missing }) : { args, recovered: true, malformed: false };
  };

  try {
    const parsed: unknown = JSON.parse(source);
    if (isObject(parsed)) return { args: parsed, recovered: false, malformed: false };
    // The object written as a string (encoded twice). Any other value is valid JSON, just no arguments.
    if (typeof parsed === 'string' && parsed.trim().startsWith('{')) {
      const inner = readToolArguments(parsed, opts);
      return inner.malformed ? inner : recovered(inner.args);
    }
    return { args: {}, recovered: false, malformed: false };
  } catch {
    /* not valid as written */
  }

  const text = withoutOuterFence(source);
  const start = text.indexOf('{');
  if (start === -1) return failed(interrupted ? 'cut' : 'unreadable');
  const fixed = repairFrom(text, start);
  if (fixed.state === 'in-string') return failed('cut');
  if (fixed.state === 'closed' && /^\s*,?\s*\{/.test(fixed.rest)) return failed('joined');

  let candidate = fixed.text;
  if (fixed.state === 'open') {
    // One brace short, right after a finished value: the model forgot it. Anything else is a missing rest.
    const forgotten = !interrupted && fixed.open.length === 1 && '"}]'.includes(fixed.last || ' ');
    if (!forgotten) return failed('cut');
    candidate += '}';
  }
  try {
    const parsed: unknown = JSON.parse(candidate);
    if (isObject(parsed)) return recovered(parsed);
  } catch (error) {
    if (fixed.state === 'open') return failed('cut');
    const at = fixed.from[Math.min(parserStop(error, candidate.length), fixed.from.length - 1)] ?? start;
    return failed(interrupted ? 'cut' : 'unreadable', { at: at + 1, near: text.slice(Math.max(0, at - 16), at + 16) });
  }
  return failed('unreadable');
};

/** A script the model put in a Markdown fence, inside the string. */
const CODE_FENCE = /^\s*```[\w-]*[ \t]*\r?\n([\s\S]*?)\r?\n?[ \t]*```\s*$/;

/**
 * What a script argument must have meant. JSON turns `\b` and `\f` of a regex into a real backspace and form feed, which
 * no Python source contains, so they are turned back; and one fence around the whole script is not part of it.
 */
export const tidyScript = (code: string): string =>
  (CODE_FENCE.exec(code)?.[1] ?? code).split('\b').join('\\b').split('\f').join('\\f');

/** Room for one call, in characters, from the output tokens of one reply (JSON and code run near three to a token). */
const roomFor = (maxTokens?: number): string => (maxTokens ? ` One reply here has room for about ${Math.round((maxTokens * 3) / 1000) * 1000} characters.` : '');

const SHORTER_SCRIPT =
  'Send one complete, shorter script: read data from /input or compute it instead of typing it in, and leave out comments. Do not send it in parts that cannot run alone; a second script still has the variables and files of the first.';

/**
 * What the model reads about a call that could not be read: which of the ways it broke, and what to send instead. These
 * are our own words; `near` is the only piece of its text, so it can find the place.
 */
export const unreadableArgumentsResult = (tool: string, read: ToolArguments, maxTokens?: number): string => {
  const script = tool === 'run_python';
  const notRun = `${tool} was not run.`;
  if (read.reason === 'cut') {
    return `${notRun} Its arguments stop after ${read.chars ?? 0} characters, before the end.${roomFor(maxTokens)} ${
      script ? SHORTER_SCRIPT : 'Send the whole call again with less in it: fewer rows or points, shorter text.'
    }`;
  }
  if (read.reason === 'joined') return `${notRun} Two sets of arguments arrived in one call. Send each as a call of its own.`;
  if (read.missing?.length) return `${notRun} Its arguments could not be read in full: ${read.missing.join(', ')} is missing. Send the whole call again as one valid JSON object.`;
  const where = read.at ? ` Reading stopped at character ${read.at}, near ${JSON.stringify(read.near || '')}.` : '';
  return `${notRun} Its arguments are not valid JSON.${where} The usual cause is a double quote inside a string without a backslash before it. Send the whole call again as one JSON object${
    script ? ', or use single quotes in the script' : ''
  }.`;
};
