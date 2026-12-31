// Every tool within reach. A turn starts with the handful of tools that fit the message, because each one's
// description is sent again with every step. That guess is made from words, so it can miss: a page about a city that
// wants its weather, a game that wants real country data. more_tools closes the gap: it names every other tool of the
// turn in one line, and the ones the model asks for are on the table from its next step (ai/chat.ts seats them).

import { getToolMeta, scoreTools, type ToolCategory } from '../../../../toolCatalog.js';
import type { ChatTool } from './types.js';

export const MORE_TOOLS_NAME = 'more_tools';

/** Tools one call may bring: their descriptions ride along on every later step. */
const MAX_BROUGHT = 6;
/** Characters of the list of names. Servers of the person's own can bring hundreds of tools; the rest are found by need. */
const MAX_LISTED = 4_000;

const HEADINGS: Partial<Record<ToolCategory, string>> = {
  dataviz: 'charts and boards',
  codegen: 'components',
  geo: 'earth and countries',
  dev: 'software and pictures',
  words: 'language'
};

/** "food: recipe_search, get_cocktail" for every group, then the tools of connected servers. */
const listed = (tools: ChatTool[]): string => {
  const groups = new Map<string, string[]>();
  for (const { name } of tools) {
    const category = getToolMeta(name)?.category;
    const heading = category ? HEADINGS[category] ?? category : 'other';
    groups.set(heading, [...(groups.get(heading) ?? []), name]);
  }
  let out = '';
  let left = 0;
  for (const [heading, names] of groups) {
    const line = `${out ? '; ' : ''}${heading}: ${names.join(', ')}`;
    if (out.length + line.length > MAX_LISTED) left += names.length;
    else out += line;
  }
  return left ? `${out}; and ${left} more, found by need` : out;
};

/** Words of a need that say nothing about the tool. */
const FILLER = new Set('the and for with from this that these those any some all get find show make use using want need can you your our their its page site game app real data about into over'.split(' '));

/** What a tool is for, in one sentence. */
const firstSentence = (text: string): string => (/^[\s\S]{20,220}?[.!?](?=\s|$)/.exec(text.trim())?.[0] ?? text.trim().slice(0, 200)).replace(/\s+/g, ' ');

/** A description says what the tool is for at its start; a long guide after it holds the words of every need. */
const ABOUT_CHARS = 400;
/** What the answer may hold, under the engine's limit for one result (CHAT_TOOL_OUTPUT_MAX), where a cut would fall on the parameters. */
const MAX_WRITTEN = 20_000;

/** The tools closest to a need in words: the catalogue's keywords first, then the words of names and descriptions. */
export const toolsFor = (need: string, tools: ChatTool[], max = MAX_BROUGHT): ChatTool[] => {
  // "photos" finds "photo"; "a page with" finds nothing by itself.
  const words = [...new Set((need.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter((w) => !FILLER.has(w)).map((w) => (w.length > 4 ? w.replace(/(?<!s)s$/, '') : w)))];
  const byKeyword = new Map(scoreTools(`${need} ${words.join(' ')}`, tools.map((t) => t.name)).map((s) => [s.name, s.score]));
  return tools
    .map((tool) => {
      const name = tool.name.toLowerCase();
      const about = tool.description.slice(0, ABOUT_CHARS).toLowerCase();
      const score = words.reduce((n, w) => n + (name.includes(w) ? 3 : about.includes(w) ? 1 : 0), (byKeyword.get(tool.name) ?? 0) * 2);
      return { tool, score };
    })
    .filter((x) => x.score > 1)
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map((x) => x.tool);
};

/** The names a call gives, each once, in every form models write a list: strings, objects with a name, or one string for all. */
const namesIn = (...given: unknown[]): string[] => [
  ...new Set(
    given.flat().flatMap((n) => {
      const name = n && typeof n === 'object' ? (n as { name?: unknown }).name : n;
      return typeof name === 'string' ? name.split(/[\s,]+/).filter(Boolean) : [];
    })
  )
];

/**
 * @param rest every tool this turn may use that is not on the table yet
 * @param seat puts tools on the table; they can be called from the model's next step
 * @param withParameters write out how each is called: for a model that is told its tools in words (jsonToolProtocol.ts)
 * @param onTable names of the tools that can be called already; read at every call, because the table grows
 */
export const makeMoreTools = (
  rest: ChatTool[],
  seat: (tools: ChatTool[]) => void,
  { withParameters = false, onTable = new Set() }: { withParameters?: boolean; onTable?: ReadonlySet<string> } = {}
): ChatTool => ({
  name: MORE_TOOLS_NAME,
  description:
    `Puts more tools on the table. Call it whenever another tool would make the answer or the thing you are building better: real data, pictures, sound, places, files, a calculation. Give names from this list, or say in "need" what you want to do. You can call them from your next step. Available: ${listed(rest)}.`,
  parameters: {
    type: 'object',
    properties: {
      names: { type: 'array', items: { type: 'string' }, description: `Names from the list, at most ${MAX_BROUGHT}.` },
      need: { type: 'string', description: 'What you want to do, in a few words, when no name fits.' }
    }
  },
  execute: async (args) => {
    const asked = namesIn(args.names, args.name, args.tools);
    const need = typeof args.need === 'string' ? args.need : '';
    const there = asked.filter((n) => onTable.has(n) && n !== MORE_TOOLS_NAME);
    const waiting = rest.filter((t) => !onTable.has(t.name));
    const named = waiting.filter((t) => asked.includes(t.name));
    const unknown = asked.filter((n) => !there.includes(n) && !named.some((t) => t.name === n));
    // A name that is not on the list still says what was wanted.
    const wanted = [need, ...unknown.map((n) => n.replace(/[_-]+/g, ' '))].join(' ').trim();
    const found = [...named, ...(wanted ? toolsFor(wanted, waiting.filter((t) => !named.includes(t))) : [])].slice(0, MAX_BROUGHT);
    const ready = there.length ? `On the table already, call ${there.length > 1 ? 'them' : 'it'} now: ${there.join(', ')}.` : '';
    if (!found.length) return { content: ready || 'No tool here does that. Go on with the tools you have, or without one.' };
    seat(found);
    // A model that is told its tools in words sees nothing else of them, so it gets each guide whole while there is room.
    const how = (t: ChatTool): string => (withParameters ? `\n  parameters: ${JSON.stringify(t.parameters)}` : '');
    let room = MAX_WRITTEN - found.reduce((n, t) => n + how(t).length, 0);
    const lines = found.map((t) => {
      const whole = withParameters && t.description.length <= room;
      const about = whole ? t.description : firstSentence(t.description);
      room -= about.length;
      return `- ${t.name}: ${about}${how(t)}`;
    });
    return { content: `${ready ? `${ready}\n` : ''}On the table from your next step:\n${lines.join('\n')}` };
  }
});
