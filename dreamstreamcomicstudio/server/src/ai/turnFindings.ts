// What a chat turn found, for the moments when that is all there is.
//
// A turn can end before its answer is written: the rounds, the time or the usage held for it ran out, or no model could
// write it up. The lookups that worked are real and paid for, so they are never thrown away. They are told to the person
// as a short plain list, and handed to the next turn, which starts from them instead of looking the same things up again.
//
// Nothing here writes a fact of its own: every line is a source, a printed result or a tool's own words.

import type { ChatGathered, ChatOpenTask } from '../../../shared/chatStream.js';
import { getToolMeta } from '../../../toolCatalog.js';
import { redactSecrets } from '../lib/redact.js';
import { isConnectorToolName } from './privacy/connectorData.js';
import type { ChatMessage } from './providers/types.js';
import { spotlightToolOutput } from './tools/spotlight.js';

/** A finished lookup that brought something back. A failed or empty one is not a finding. */
export interface Finding {
  tool: string;
  query?: string;
  /** The result as the tool wrote it (before it was marked as data). */
  content: string;
  /** What of it may be kept with the chat (ToolExecResult.kept). All of it when left out. */
  kept?: string;
  sources: { url: string; title?: string }[];
}

const QUERY_KEYS = ['query', 'q', 'url', 'symbol', 'symbols', 'place', 'location', 'city', 'country', 'topic', 'title', 'word', 'name'];
const QUERY_MAX = 120;

const clip = (text: string, max: number): string => {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 30)).trimEnd()}…`;
};

/** What a call was for, in the words it was made with. */
export const queryOf = (args: Record<string, unknown>): string | undefined => {
  for (const key of QUERY_KEYS) {
    const value = args[key];
    if (typeof value === 'string' && value.trim()) return clip(value, QUERY_MAX);
    if (Array.isArray(value) && value.length && value.every((v) => typeof v === 'string')) return clip(value.join(', '), QUERY_MAX);
  }
  const { from, to } = args;
  return typeof from === 'string' && typeof to === 'string' && from && to ? clip(`${from} to ${to}`, QUERY_MAX) : undefined;
};

/** The tool's name as the app shows it. */
const labelOf = (tool: string): string => (getToolMeta(tool)?.label ?? tool.replace(/^mcp_[^_]+_/, '').replace(/_/g, ' ')).replace(/\s*\(.*\)$/, '');

/** One line for the person about a tool that broke. What it said itself is for the log and the model. */
export const brokenToolLine = (tool: string, retryable = false): string =>
  retryable ? `${labelOf(tool)} did not answer this time. Ask again to try it once more.` : `${labelOf(tool)} did not work this time, so this answer does without it.`;

/**
 * What a tool that broke said, for the model and for the step on screen: one line, without a key, the query of an address
 * (keys travel in it) or a path on this server.
 */
export const toolErrorLine = (err: unknown): string => {
  const [line = ''] = String((err as Error | undefined)?.message ?? '').trim().split('\n');
  return (
    redactSecrets(line)
      .replace(/(https?:\/\/[^\s?#"')]+)[?#][^\s"')]*/gi, '$1')
      .replace(/(?:file:\/\/)?(?<![\w:/.])\/(?:app|home|root|usr|tmp|var|opt|etc|proc)\/[^\s"':),]+/g, 'a file on the server')
      .trim() || 'tool failed'
  );
};

const named = (tool: string, query?: string): string => `${labelOf(tool)}${query ? `: ${query}` : ''}`;

const OPEN_MAX = 5;

/** What the model still wanted to look up when the turn had to stop, each once. */
export const openTasksOf = (calls: readonly { name: string; args: Record<string, unknown> }[]): ChatOpenTask[] => {
  const seen = new Set<string>();
  const out: ChatOpenTask[] = [];
  for (const { name, args } of calls) {
    const query = queryOf(args);
    const key = `${name} ${query ?? ''}`;
    if (seen.has(key) || out.length >= OPEN_MAX) continue;
    seen.add(key);
    out.push({ tool: name, ...(query ? { query } : {}) });
  }
  return out;
};

export const openTaskWords = (tasks: readonly ChatOpenTask[]): string => tasks.map((t) => named(t.tool, t.query)).join(', ');

// ── The plain ending ────────────────────────────────────────────────────────────────────────────

const plainMarkdown = (text: string): string => text.replace(/[\\`*_[\]<>#|]/g, ' ').replace(/\s+/g, ' ').trim();
const webAddress = (url: string): boolean => /^https?:\/\/[^\s()<>]+$/i.test(url);

/** Lines of a result that are for the model: a remark in brackets, a bare address, an instruction. */
const FOR_THE_MODEL = /^\s*(?:[([].*[)\]]|URL:.*|-{3,}.*)\s*$|\b(?:do not|don['’]t|never|the user|tell them|you (?:may|can|must|should))\b/i;

const wordsOf = (content: string): string =>
  clip(
    plainMarkdown(
      content
        .split('\n')
        .filter((line) => line.trim() && !FOR_THE_MODEL.test(line))
        .join(' ')
    ),
    320
  );

const PRINTED_MAX = 700;

const section = (f: Finding): string => {
  const links = f.sources
    .filter((s) => webAddress(s.url))
    .slice(0, 5)
    .map((s) => `- [${plainMarkdown(s.title || '') || new URL(s.url).hostname}](${s.url})`);
  if (links.length) return links.join('\n');
  if (f.tool === 'run_python') {
    const printed = f.content.replace(/```/g, "'''").trim();
    const tail = printed.length > PRINTED_MAX ? `…${printed.slice(-PRINTED_MAX)}` : printed;
    // Written for the model: a script that printed nothing found nothing.
    if (printed.startsWith('The code ran but printed nothing')) return '';
    return tail ? `\`\`\`text\n${tail}\n\`\`\`` : '';
  }
  return wordsOf(f.content);
};

const SECTIONS_MAX = 6;

/**
 * The answer when no model could write one: what was found, what was not looked up, and what to do next. Empty when no
 * finding can be shown. `helper`: a run whose reader is another step of ours gets the facts without the words around them.
 */
export const plainEnding = (findings: readonly Finding[], open: readonly ChatOpenTask[], opts: { helper?: boolean } = {}): string => {
  const parts: string[] = [];
  for (const f of findings) {
    const body = section(f);
    if (body && parts.length < SECTIONS_MAX) parts.push(`**${plainMarkdown(named(f.tool, f.query))}**\n${body}`);
  }
  if (!parts.length) return '';
  const missing = open.length ? `Not looked up: ${plainMarkdown(openTaskWords(open))}.` : '';
  if (opts.helper) return [...parts, missing].filter(Boolean).join('\n\n');
  return ['This answer could not be written in full. Here is what was found:', ...parts, missing, 'Ask me to continue, and I will write it from these results.']
    .filter(Boolean)
    .join('\n\n');
};

// ── Handing the results to the next turn ────────────────────────────────────────────────────────

const GATHERED_ITEMS = 12;
const GATHERED_TEXT = 1_200;
const GATHERED_TOTAL = 8_000;

/** Never kept beside a turn: what a connected account or someone's own tool server returned. */
const privateTool = (tool: string): boolean => isConnectorToolName(tool) || /^(?:mcp_|nango_)/.test(tool);

/** The finished lookups of an unfinished answer, short enough to keep with it. */
export const gatheredOf = (findings: readonly Finding[]): ChatGathered[] => {
  const kept = findings.filter((f) => !privateTool(f.tool) && f.content.trim()).slice(-GATHERED_ITEMS);
  const each = Math.min(GATHERED_TEXT, Math.floor(GATHERED_TOTAL / Math.max(1, kept.length)));
  return kept.map((f) => {
    const text = f.kept ?? f.content;
    return { tool: f.tool, ...(f.query ? { query: f.query } : {}), text: text.length > each ? `${text.slice(0, each - 1).trimEnd()}…` : text };
  });
};

/**
 * What the app sent back with "Continue" (ChatRequest.gathered), as one message for the model. It comes from a browser,
 * so it is checked, cut to size and marked as data like any tool result. Null when there is nothing usable.
 */
export const gatheredMessage = (raw: unknown): ChatMessage | null => {
  if (!Array.isArray(raw)) return null;
  const parts: string[] = [];
  let room = GATHERED_TOTAL + 1_000;
  for (const entry of raw.slice(0, GATHERED_ITEMS)) {
    const { tool, query, text } = (entry ?? {}) as Partial<ChatGathered>;
    if (typeof tool !== 'string' || !/^[a-z0-9_]{1,64}$/i.test(tool) || privateTool(tool) || typeof text !== 'string' || !text.trim()) continue;
    const body = text.trim().slice(0, Math.min(GATHERED_TEXT, room));
    if (!body) break;
    room -= body.length;
    parts.push(`${tool}${typeof query === 'string' && query.trim() ? ` (${clip(query, QUERY_MAX)})` : ''}:\n${body}`);
  }
  if (!parts.length) return null;
  return {
    role: 'user',
    content: `Results already gathered for this question, before the last answer had to stop. Use them. Do not run these lookups again, only what is still missing.\n${spotlightToolOutput(
      'earlier lookups',
      parts.join('\n\n')
    )}`
  };
};

// ── What the model is told as a turn runs out ───────────────────────────────────────────────────

export const ROUNDS_LEFT_NOTES: Record<number, string> = {
  2: 'Two rounds of lookups are left in this turn. Ask only for what the answer still needs, or write it now with what you have.',
  1: 'One round of lookups is left in this turn. Use it only if the answer cannot do without it, otherwise write the answer now.',
  0: 'That was the last round of lookups in this turn: nothing more will run. Write the answer now with what you have. Only if something important is still missing, ask for those lookups instead: they will not run, the person is told what was left open.'
};

export const TIME_NEARLY_UP_NOTE = 'Little time is left in this turn. Write the answer now, unless one more lookup is essential.';

/** The result of a call the turn could not run any more. */
export const NOT_RUN: Record<'steps' | 'time', string> = {
  steps: 'Not run: the lookups of this turn are used up.',
  time: 'Not run: there is no time left for lookups in this turn.'
};

/** The last thing the model reads before its last answer. */
export const CLOSING_NOTE =
  'No more lookups will run in this turn. Write the answer now from the results above. Start with what you found. Then say in one line what is missing, and in one line what the person can do next. ' +
  'Every figure, date, name and link has to come from a result above; mark anything from your own knowledge as such. Do not ask for a tool, and do not mention tools, rounds or limits.';
