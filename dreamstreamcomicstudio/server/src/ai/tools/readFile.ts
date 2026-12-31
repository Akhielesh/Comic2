// `read_file`: the rest of a file the person attached. The message carries the passages that fit the question; this
// gives any other pages, or every place that has certain words. The words came with the request (ai/files/chatFiles.ts)
// and are held for this one answer: nothing is fetched, no model is called, nothing is stored.

import { indexPassages, pickPassages, type PassageIndex } from '../../../../shared/library/passages.js';
import { spansText, type ChatFile, type FilePart } from '../files/chatFiles.js';
import { READ_FILE_TOOL } from '../files/filesBlock.js';
import type { ChatTool, ToolExecResult } from './types.js';

/** Under what the engine keeps of one tool result (24,000 characters), with room for the lines around it. */
const READ_CHARS = 20_000;
const FIND_CHARS = 9_000;
const HIT_AROUND = 260;
const MAX_HITS = 24;

/** Folded for finding, with the place each folded character came from. */
const fold = (text: string): { words: string; from: number[] } => {
  const words: string[] = [];
  const from: number[] = [];
  // Each letter is worked out once: a page may be a million long, and nobody else is answered while it is folded.
  const known = new Map<string, string>();
  let space = false;
  let i = 0;
  for (const ch of text) {
    let plain = known.get(ch);
    if (plain === undefined) {
      plain = /\s/.test(ch) ? ' ' : ch.normalize('NFKD').replace(/[\u0300-\u036f\u00ad]/g, '').toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[‐‑–—]/g, '-');
      known.set(ch, plain);
    }
    // A run of spaces and line ends counts as one space, so words that a line break parts are still found.
    if (plain && !(plain === ' ' && space)) {
      for (let k = 0; k < plain.length; k += 1) from.push(i);
      words.push(plain);
      space = plain.endsWith(' ');
    }
    i += ch.length;
  }
  return { words: words.join(''), from };
};

/** The same folding without the places: quick enough to look through a whole book. */
const quick = (text: string): string =>
  text.normalize('NFKD').replace(/[\u0300-\u036f\u00ad]/g, '').toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[‐‑–—]/g, '-').replace(/\s+/g, ' ');

const edge = (text: string, at: number, by: -1 | 1): number => {
  let i = at;
  for (let n = 0; n < 40 && i > 0 && i < text.length && /\S/.test(text[by < 0 ? i - 1 : i]); n += 1) i += by;
  return i;
};

const unitOf = (f: ChatFile, n = 2): string => (f.numbered === 'part' ? (n === 1 ? 'part' : 'parts') : n === 1 ? f.numbered : `${f.numbered}s`);
const lastOf = (f: ChatFile): number => Math.max(f.numbered !== 'part' && !f.cut ? (f.steps?.count ?? 0) : 0, f.parts[f.parts.length - 1]?.n ?? 0);
const plain = (text: string): string => quick(text).trim();

const integer = (v: unknown): number | undefined => {
  const n = typeof v === 'string' && /^\s*\d+\s*$/.test(v) ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && n >= 1 ? Math.floor(n) : undefined;
};
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

export const makeReadFileTool = (files: readonly ChatFile[]): ChatTool | null => {
  const readable = files.filter((f) => f.parts.length);
  if (!readable.length) return null;
  const indexes = new Map<ChatFile, PassageIndex>();
  const read = new Map<ChatFile, Set<number>>();

  const indexOf = (f: ChatFile): PassageIndex => {
    const have = indexes.get(f);
    if (have) return have;
    const made = indexPassages({ sections: f.parts.map((p) => ({ label: p.label, at: String(p.n), text: p.text })) });
    indexes.set(f, made);
    return made;
  };
  const mark = (f: ChatFile, p: FilePart): string => (f.numbered === 'part' && f.parts.length > 1 ? `[${p.label}] (part ${p.n} of ${f.parts.length})` : `[${p.label}]`);
  const soFar = (f: ChatFile): string => {
    const seen = read.get(f);
    if (!seen?.size) return '';
    const all = f.parts.every((p) => seen.has(p.n)) && !f.cut;
    return all ? `You have now read all of "${f.name}".` : `With this tool you have read ${unitOf(f, seen.size)} ${spansText(seen)} of ${lastOf(f)} of "${f.name}" so far.`;
  };

  const pages = (f: ChatFile, from: number, to: number): ToolExecResult => {
    const wanted = f.parts.filter((p) => p.n >= from && p.n <= to);
    const last = lastOf(f);
    if (!wanted.length) {
      const reason =
        from > last
          ? `"${f.name}" has ${last} ${unitOf(f, last)}${f.cut ? ' here' : ''}.`
          : `There are no words on ${unitOf(f, to > from ? 2 : 1)} ${spansText(from === to ? [from] : [from, to])} of "${f.name}"${f.wordless ? ': pages there are pictures' : ''}.`;
      return { content: `${reason} Ask for others, or use find.`, failure: from > last ? 'input' : 'empty', summary: reason };
    }
    const out: string[] = [];
    const given: number[] = [];
    let used = 0;
    let short = false;
    for (const p of wanted) {
      const room = READ_CHARS - used;
      if (p.text.length > room) {
        if (out.length) break;
        short = true;
      }
      out.push(`${mark(f, p)}\n${p.text.slice(0, room)}`);
      used += Math.min(p.text.length, room) + p.label.length + 4;
      given.push(p.n);
    }
    const seen = read.get(f) ?? new Set<number>();
    given.forEach((n) => seen.add(n));
    read.set(f, seen);
    const next = wanted.find((p) => p.n > given[given.length - 1]);
    const skipped = f.numbered === 'part' ? [] : Array.from({ length: Math.min(200, Math.min(to, last) - from + 1) }, (_, i) => from + i).filter((n) => n <= (next ? given[given.length - 1] : to) && !given.includes(n));
    const after = [
      short ? 'The end of it did not fit; use find for something in it.' : '',
      skipped.length ? `No words on ${unitOf(f, skipped.length)} ${spansText(skipped)}.` : '',
      next ? `${unitOf(f)[0].toUpperCase()}${unitOf(f).slice(1)} ${spansText(wanted.filter((p) => p.n >= next.n).map((p) => p.n))} did not fit. Go on with from: ${next.n}.` : '',
      f.cut && !next && given[given.length - 1] === f.parts[f.parts.length - 1].n ? 'The rest of the file is not here.' : '',
      soFar(f)
    ].filter(Boolean);
    return {
      content: `From "${f.name}":\n\n${out.join('\n\n')}\n\n${after.join(' ')}`,
      summary: `Read ${unitOf(f, given.length)} ${spansText(given)} of ${f.name}`
    };
  };

  const find = (f: ChatFile, words: string): ToolExecResult => {
    const wanted = plain(words);
    const hits: { p: FilePart; at: number; end: number }[] = [];
    let total = 0;
    const places = new Set<number>();
    if (wanted) {
      for (const p of f.parts) {
        if (!quick(p.text).includes(wanted)) continue;
        const folded = fold(p.text);
        for (let i = folded.words.indexOf(wanted); i >= 0; i = folded.words.indexOf(wanted, i + wanted.length)) {
          total += 1;
          places.add(p.n);
          const at = folded.from[i];
          const end = folded.from[i + wanted.length - 1] + 1;
          const before = hits[hits.length - 1];
          if (before?.p === p && at - before.end < HIT_AROUND) before.end = end;
          else if (hits.length < 400) hits.push({ p, at, end });
        }
      }
    }
    if (total) {
      const out: string[] = [];
      let used = 0;
      let shown = 0;
      for (const hit of hits.slice(0, MAX_HITS)) {
        const from = edge(hit.p.text, Math.max(0, hit.at - HIT_AROUND), -1);
        const to = edge(hit.p.text, Math.min(hit.p.text.length, hit.end + HIT_AROUND), 1);
        const words = `${mark(f, hit.p)}\n${from > 0 ? '… ' : ''}${hit.p.text.slice(from, Math.min(to, from + 2_000)).trim()}${to < hit.p.text.length ? ' …' : ''}`;
        if (used + words.length > READ_CHARS && out.length) break;
        out.push(words);
        used += words.length;
        shown += 1;
      }
      const where = `on ${unitOf(f, places.size)} ${spansText(places, 20)}`;
      return {
        content: `"${words}" appears ${total === 1 ? 'once' : `${total} times`} in "${f.name}", ${where}.${shown < hits.length ? ` The first ${shown} places:` : ''}\n\n${out.join('\n\n')}`,
        summary: `Found it ${total === 1 ? 'once' : `${total} times`} in ${f.name}`
      };
    }
    const close = pickPassages(indexOf(f), words, FIND_CHARS, { opening: false });
    const none = `"${words}" is not in "${f.name}" in exactly these words.${f.wordless ? ` ${f.wordless} of its pages are pictures, which cannot be searched.` : ''}${f.cut ? ' Only the first part of the file is here.' : ''}`;
    if (!close.length) return { content: `${none} Try another word for it, in the language of the file.`, failure: 'empty', summary: `Not in ${f.name}` };
    return { content: `${none} The passages closest to it:\n\n${close.map((c) => `[${c.label}]\n${c.text}`).join('\n\n')}`, summary: `Closest passages in ${f.name}` };
  };

  const fileFor = (name: string): ChatFile | undefined => {
    if (!name) return readable.length === 1 ? readable[0] : undefined;
    const wanted = plain(name);
    const said = (f: ChatFile) => plain(f.name);
    return readable.find((f) => said(f) === wanted) ?? readable.find((f) => said(f).replace(/\.[a-z0-9]+$/, '') === wanted.replace(/\.[a-z0-9]+$/, '')) ?? readable.find((f) => said(f).includes(wanted));
  };
  /** A heading or a mark instead of a number. `again`: the other parts of that very name. */
  const partNamed = (f: ChatFile, place: string): { n: number; again: number[] } | undefined => {
    const wanted = plain(place);
    const number = f.numbered === 'part' ? undefined : integer(/^(?:pages?|pp?\.?|slides?)?\s*(\d{1,7})$/.exec(wanted)?.[1]);
    if (number) return { n: number, again: [] };
    const first = f.parts.find((p) => plain(p.label) === wanted) ?? f.parts.find((p) => plain(p.label).includes(wanted));
    // "Summary" and "Summary (Costs)": the same heading in another chapter.
    const same = f.parts.filter((p) => p !== first && plain(p.label).startsWith(wanted) && /^(?: \(.*\))?$/.test(plain(p.label).slice(wanted.length)));
    return first && { n: first.n, again: same.map((p) => p.n) };
  };

  const names = readable.map((f) => `"${f.name}" (${lastOf(f)} ${unitOf(f, lastOf(f))})`);
  return {
    name: READ_FILE_TOOL,
    description:
      `Read more of a file in this chat. Here: ${names.join(', ')}. ` +
      'Give from and to for pages, slides or parts by number, place for a heading or a sheet by its name, or find for every place that has certain words. ' +
      'About 8 pages fit in one call; the result says where to go on.',
    parameters: {
      type: 'object',
      properties: {
        file: { type: 'string', description: 'The name of the file, as listed. Leave it out when there is only one.' },
        from: { type: 'integer', description: 'First page, slide or part.' },
        to: { type: 'integer', description: 'Last page, slide or part. Leave it out for as much as fits.' },
        place: { type: 'string', description: 'A heading, a sheet or a mark to start reading at, instead of a number.' },
        find: { type: 'string', description: 'A word or a short phrase to look for, in the language of the file.' }
      }
    },
    execute: async (args): Promise<ToolExecResult> => {
      const asked = text(args?.file, 200);
      const file = fileFor(asked);
      if (!file) {
        const unread = files.find((f) => !f.parts.length && plain(f.name) === plain(asked));
        return {
          content: unread ? `The words of "${unread.name}" are not here, so it cannot be read. Say so.` : `Say which file: ${names.join(', ')}.`,
          failure: unread ? 'empty' : 'input',
          summary: unread ? 'This file has no words to read' : 'Which file was not said'
        };
      }
      const words = text(args?.find, 200);
      if (words) return find(file, words);
      const place = text(args?.place, 200);
      const named = place && integer(args?.from) === undefined ? partNamed(file, place) : undefined;
      const start = integer(args?.from) ?? named?.n;
      if (place && start === undefined) return find(file, place);
      const from = start ?? file.parts[0].n;
      const to = integer(args?.to);
      const got = pages(file, from, Math.max(from, to ?? Number.MAX_SAFE_INTEGER));
      return named?.again.length ? { ...got, content: `"${place}" is the name of ${named.again.length + 1} parts of this file: ${spansText([named.n, ...named.again])}. This begins at part ${named.n}; for another one give its number.\n\n${got.content}` } : got;
    }
  };
};
