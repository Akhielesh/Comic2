// The careful extract: what an earlier part of a chat said, picked out by code and never written by anyone. It does two
// jobs. When no model may sum a chat up, the extract is the summary, and says so. When a model did, mendSummary checks
// its words against the messages: a line with a number or a link nobody said is taken out, and a wish, a decision or a
// fact it left out is put back in the words it was said in.
//
// The keyword lists are English. In any other language a sentence is still kept for what is in it (numbers, dates,
// links, names), and the first words of every question are kept too.

import { CUT_LINE } from './cut.js';
import { MAX_SUMMARY_CHARS, SUMMARY_TARGET_CHARS } from './limits.js';

export interface SaidMessage {
  role: 'user' | 'assistant';
  text: string;
}

/** The headings of a summary, in the order they are written. A model is asked for the same ones. */
export const SUMMARY_HEADINGS = {
  wishes: 'What you want',
  decided: 'Decided',
  facts: 'Facts to keep',
  open: 'Still open',
  shown: 'Files and cards',
  asked: 'What you asked',
  found: 'What the answers said',
  also: 'Also said'
} as const;
export type SummarySection = keyof typeof SUMMARY_HEADINGS;
const SECTIONS = Object.keys(SUMMARY_HEADINGS) as SummarySection[];

/** How a card or a file is written into a message for summing up (cards.ts), and how it is found again here. */
export const SHOWN_LINE = /^\[(?:Card|File|Picture|Files?|Pictures?)(?: shown| attached)?: .*\]$/;

const LINE_MAX = 300;
const SHORT_LINE = 150;

// ── Reading ──────────────────────────────────────────────────────────────────

const WISH = /\b(?:i(?:'d| would) (?:like|love|prefer|rather)|i (?:want|need|prefer|like|hate|dislike|love)|we (?:want|need|prefer)|please|make sure|must(?:n't)?|should(?:n't)?|do(?: not|n't)|never|always|avoid|remember|keep (?:it|the|them|in mind|every|all)|no more|instead of|important|at (?:most|least)|only (?:use|if|the|in|with)|without|allerg\w*|vegan|vegetarian)\b/i;
const DECISION = /\b(?:let'?s|we(?:'ll| will)|i(?:'ll| will) (?:take|go|use|book)|decided?|decision|go(?:ing)? (?:with|for)|(?:i )?(?:choose|chose|pick(?:ed)?)|agreed?|settled|confirmed|booked|approved?|final(?:ly)?|that one|sounds good|changed? (?:it )?to|now (?:it is|it's)|switch(?:ed)? to|instead)\b/i;
const ANSWER_DECISION = /\b(?:decided|agreed|settled on|confirmed|booked|final(?: choice| version| plan)?|as you (?:asked|chose|wanted)|you (?:chose|picked|decided|want(?:ed)?))\b/i;
const OPEN = /\b(?:to ?do|still (?:need|have|has|open|missing|unclear|waiting|undecided)|not (?:yet|sure|decided)|(?:haven't|hasn't|have not|has not) (?:decided|chosen|heard|got|booked)|open question|tbd|pending|undecided|next step|later (?:on|today|this)|remind me|waiting for)\b/i;
const OWN_FACT = /\b(?:my|our|i(?:'m| am|'ve| have| was| live| work| start| fly| arrive| leave)|we(?:'re| are|'ve| have| live| fly| arrive| leave))\b/i;
/** A sentence that changes something said before: the older figure is then marked, never left standing as if it held. */
const CHANGE = /\b(?:actually|instead|now|no longer|rather than|chang\w*|rais\w*|lower\w*|increas\w*|reduc\w*|cut (?:it|the)|make it|mov(?:e|ed|ing)|updat\w*|correct\w*|switch\w*|push(?:ed)? (?:it|the|back)|extend\w*|shorten\w*)\b/i;
const CHANGED = ' (may have changed since)';
const SMALL_TALK = /^(?:hi|hey|hello|thanks?(?: you)?|ok(?:ay)?|yes|no|great|perfect|cool|nice|sure|good|please|go on|continue|next)\b[\s.!,]*$/i;

// Every repeat below is bounded, so no message can make reading it slow.
const LINK = /https?:\/\/[^\s<>"'`)\]]{1,2000}[^\s<>"'`)\].,;:!?]/gi;
const MAIL = /[\w.+-]{1,64}@[\w-]{1,63}\.[\w.-]{0,100}\w/g;
/** A figure: its digits, with separators, decimals and what is written against it (a currency, a percent, a unit). */
const FIGURE = /[$€£¥₹]?\d[\d.,:/-]{0,40}\d%?|[$€£¥₹]?\d%?/g;

/** One figure as it is compared: "1,250.00" and "1250" are the same, and so are "03" and "3". */
const figureKeys = (raw: string): string[] => {
  const digits = raw.replace(/[$€£¥₹%]/g, '');
  // A date, a time or a range is several figures.
  if (/[:/-]/.test(digits)) return digits.split(/[:/-]/).flatMap((part) => (part ? figureKeys(part) : []));
  // "1,250" is one number; "1.5" keeps its decimals; "2,5" is a decimal comma.
  const grouped = /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(digits) ? digits.replace(/,/g, '') : /^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(digits) ? digits.replace(/\./g, '').replace(',', '.') : digits.replace(',', '.');
  const n = Number(grouped);
  return [Number.isFinite(n) ? String(n) : digits];
};

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** Month names count as their number too, so "3 November" and "2026-11-03" agree. */
const monthKeys = (text: string): string[] =>
  [...text.matchAll(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/gi)].map((m) => String(MONTHS.indexOf(m[1].toLowerCase()) + 1));

export interface Particulars {
  links: string[];
  mails: string[];
  figures: string[];
}

/** What a sentence says that must not be lost or changed: its links, its addresses and its figures. */
export const particularsOf = (text: string): Particulars => {
  const links = text.match(LINK) ?? [];
  const rest = text.replace(LINK, ' ');
  const mails = rest.match(MAIL) ?? [];
  const figures = (rest.replace(MAIL, ' ').match(FIGURE) ?? []).flatMap(figureKeys);
  return { links, mails: mails.map((m) => m.toLowerCase()), figures: [...new Set(figures)] };
};

const CALENDAR = /^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|mon|tue|wed|thu|fri|sat|sun)[a-z]*$/i;
/** Capitalised words inside a sentence: "Marta", "Hotel Avenida", "Lisbon". The first word of a sentence never counts. */
export const namesIn = (sentence: string): string[] =>
  [...sentence.replace(LINK, ' ').matchAll(/(?<=[\p{Ll}\p{N},;:("'“‘–-]\s?)(?:\p{Lu}[\p{L}\p{N}'’&.-]*)(?:\s+(?:of|de|da|do|del|the|&)?\s*\p{Lu}[\p{L}\p{N}'’&.-]*)*/gu)]
    .map((m) => m[0].replace(/[.'’-]+$/, ''))
    .filter((name) => name.length > 1 && !/^(?:I|I'm|I'd|I'll|I've|OK)$/.test(name) && !CALENDAR.test(name));

/** A line without its Markdown: list marks, headings, bold, links as "words (address)". */
const plain = (line: string): string =>
  line
    .replace(/!\[([^\]]{0,300})\]\([^)]{0,2000}\)/g, '$1')
    .replace(/\[([^\]]{1,300})\]\((https?:[^)\s]{1,2000})[^)]{0,300}\)/g, '$1 ($2)')
    .replace(/^\s*(?:#{1,6}\s+|>\s?|[-*+•]\s+(?:\[[ x]\]\s+)?)/i, '')
    .replace(/(\*\*|__|`)/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Table rows read as "Morning: 1 to 12, 4 to 5": the first cell, then the others under their headings. */
const tableRow = (cells: string[], head: string[] | null): string =>
  head
    ? cells.map((cell, i) => (i === 0 ? cell : head[i] ? `${head[i]} ${cell}` : cell)).filter(Boolean).join(', ')
    : cells.filter(Boolean).join(', ');

/** Lines longer than this are read in pieces, each up to the end of a sentence where there is one: a half says something else. */
const PIECE = 1_500;
const ENDS = /[.!?…。！？]["'”’)\]]{0,3}$/;
/** Where a piece that starts at `at` and may be PIECE long ends: after its last whole sentence, else at a space, else there. */
const pieceEnd = (line: string, at: number): number => {
  const max = at + PIECE;
  if (max >= line.length) return line.length;
  for (let i = max; i > at + PIECE / 2; i -= 1) if (line[i] === ' ' && ENDS.test(line.slice(Math.max(at, i - 5), i))) return i;
  const space = line.lastIndexOf(' ', max);
  return space > at + PIECE / 2 ? space : max;
};
const pieces = (line: string): string[] => {
  if (line.length <= PIECE) return [line];
  const out: string[] = [];
  for (let at = 0; at < line.length; ) {
    const end = pieceEnd(line, at);
    out.push(line.slice(at, end));
    at = end;
  }
  return out;
};

/** Every sentence of a message, code blocks named instead of copied. */
export const sentencesOf = (text: string): string[] => {
  const out: string[] = [];
  let code: { lang: string; lines: number; first: string } | null = null;
  let head: string[] | null = null;
  let table = 0;
  let afterCut = false;
  for (const raw of text.split('\n')) {
    const fence = /^\s*(?:```|~~~)(.*)$/.exec(raw);
    if (fence) {
      if (code) {
        out.push(`[Code: ${[code.lang, `${code.lines} lines`, code.first && `starts with ${code.first}`].filter(Boolean).join(', ')}]`);
        code = null;
      } else code = { lang: fence[1].trim().split(/\s+/)[0] ?? '', lines: 0, first: '' };
      continue;
    }
    if (code) {
      code.lines += 1;
      if (!code.first && raw.trim()) code.first = raw.trim().slice(0, 80);
      continue;
    }
    const line = raw.trim();
    if (!line) {
      table = 0;
      head = null;
      continue;
    }
    if (SHOWN_LINE.test(line)) {
      out.push(line);
      continue;
    }
    if (CUT_LINE.test(line)) {
      // A message cut in the middle: the words at both sides of the cut are halves, and so are their figures.
      if (out.length && !ENDS.test(out[out.length - 1]) && !SHOWN_LINE.test(out[out.length - 1])) out.pop();
      afterCut = true;
      continue;
    }
    if (line.startsWith('|')) {
      const cells = line.replace(/^\||\|$/g, '').split('|').map(plain);
      if (cells.every((c) => /^:?-+:?$/.test(c) || !c)) continue;
      table += 1;
      if (table === 1) head = cells;
      else out.push(tableRow(cells, head));
      continue;
    }
    table = 0;
    head = null;
    // A stop ends a sentence when a space and a new start follow it, so "3.5", "e.g. this" and an address stay whole.
    for (const piece of pieces(line)) {
      for (const part of plain(piece).split(/(?<=[.!?…])\s+(?=[\p{Lu}\p{N}"“'‘(¿¡])|(?<=[。！？])/u)) {
        const sentence = part.trim();
        if (sentence && !afterCut) out.push(sentence);
        afterCut = false;
      }
    }
  }
  if (code) out.push(`[Code: ${code.lang || 'text'}, ${code.lines} lines]`);
  return out;
};

const clip = (text: string, max: number): string => {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const at = cut.lastIndexOf(' ');
  return `${(at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,;:]+$/, '')}…`;
};
/** The same thought said twice is one line. */
const keyOf = (line: string): string => line.replace(CHANGED, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

type Picked = Record<SummarySection, string[]>;
const nothing = (): Picked => ({ wishes: [], decided: [], facts: [], open: [], shown: [], asked: [], found: [], also: [] });

/** A summary as its sections. Lines under a heading nobody knows, or none, are kept as "Also said". */
export const readSummary = (text: string): Picked => {
  const out = nothing();
  let at: SummarySection = 'also';
  for (const raw of text.split('\n')) {
    const heading = /^\s*#{1,6}\s+(.+?)\s*:?\s*$/.exec(raw) ?? /^\s*\*\*(.+?)\*\*:?\s*$/.exec(raw);
    if (heading) {
      const name = heading[1].toLowerCase();
      at = SECTIONS.find((id) => SUMMARY_HEADINGS[id].toLowerCase() === name) ?? 'also';
      continue;
    }
    const line = raw.replace(/^\s*[-*+•]\s+/, '').trim();
    if (line) out[at].push(line);
  }
  return out;
};

export const writeSummary = (picked: Picked): string =>
  SECTIONS.filter((id) => picked[id].length)
    .map((id) => `## ${SUMMARY_HEADINGS[id]}\n${picked[id].map((line) => `- ${line}`).join('\n')}`)
    .join('\n\n');

interface Line {
  section: SummarySection;
  line: string;
}

/** What each message says that is worth keeping, oldest first. */
const linesOf = (messages: readonly SaidMessage[]): Line[] => {
  const out: Line[] = [];
  const seen = new Set<string>();
  const add = (section: SummarySection, line: string, max = LINE_MAX) => {
    const short = clip(line, max);
    const key = keyOf(short);
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push({ section, line: short });
  };
  messages.forEach((message, index) => {
    const mine = message.role === 'user';
    const last = index === messages.length - 1;
    const sentences = sentencesOf(message.text);
    let kept = 0;
    for (const sentence of sentences) {
      if (SHOWN_LINE.test(sentence)) {
        add('shown', sentence.slice(1, -1), 400);
        kept += 1;
        continue;
      }
      if (SMALL_TALK.test(sentence)) continue;
      const { links, mails, figures } = particularsOf(sentence);
      const exact = links.length + mails.length > 0 || figures.length > 0;
      const question = /[?？]\s*$/.test(sentence);
      if (mine) {
        if (question && !WISH.test(sentence)) continue;
        if (OPEN.test(sentence)) add('open', sentence);
        else if (DECISION.test(sentence)) add('decided', sentence);
        else if (WISH.test(sentence)) add('wishes', sentence);
        else if (exact || OWN_FACT.test(sentence) || namesIn(sentence).length) add('facts', sentence);
        else continue;
        kept += 1;
      } else if (question) {
        // Nothing after it here: it is still waiting for an answer.
        if (last) add('open', sentence);
      } else if (ANSWER_DECISION.test(sentence)) add('decided', sentence);
      else if (links.length || mails.length || figures.some((f) => f.length > 1) || /[$€£¥₹%]\s?\d|\d\s?[$€£¥₹%]/.test(sentence)) add('found', sentence, 220);
    }
    if (mine && (!kept || sentences.some((s) => /[?？]\s*$/.test(s)))) {
      const words = sentences.filter((s) => !SHOWN_LINE.test(s) && !SMALL_TALK.test(s));
      const asked = words.find((s) => /[?？]\s*$/.test(s)) ?? words[0];
      if (asked) add('asked', asked, SHORT_LINE);
    }
  });
  return out;
};

/**
 * The newer line says that something changed, and it is this: it brings another figure, and either names the old one or
 * is about the same thing.
 */
const isChangedBy = (older: string, newer: string): boolean => {
  if (older.endsWith(CHANGED) || !CHANGE.test(newer)) return false;
  const before = particularsOf(older).figures;
  const after = particularsOf(newer).figures;
  if (!before.length || !after.some((f) => !before.includes(f))) return false;
  const words = [...new Set(wordsIn(older.replace(LINK, ' ')))];
  const other = new Set(wordsIn(newer.replace(LINK, ' ')));
  const shared = words.filter((w) => other.has(w)).length;
  return before.some((f) => after.includes(f)) ? shared > 0 : shared > 0 && shared / words.length >= 0.5;
};

/** The lines of these messages in their sections, on top of what was kept before them. */
const pick = (messages: readonly SaidMessage[], previous: string): Picked => {
  const lines = linesOf(messages);
  const before = readSummary(previous);
  const out = nothing();
  for (const id of SECTIONS) out[id] = before[id].map((line) => (lines.some((l) => isChangedBy(line, l.line)) ? `${line}${CHANGED}` : line));
  const now = nothing();
  lines.forEach(({ section, line }, i) => now[section].push(lines.slice(i + 1).some((l) => isChangedBy(line, l.line)) ? `${line}${CHANGED}` : line));
  return merged(out, now);
};

const merged = (first: Picked, second: Picked): Picked => {
  const out = nothing();
  const seen = new Set<string>();
  for (const id of SECTIONS) {
    for (const line of [...first[id], ...second[id]]) {
      const key = keyOf(line);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out[id].push(line);
    }
  }
  return out;
};

const sizeOf = (lines: readonly string[]): number => lines.reduce((n, line) => n + line.length + 3, 0);

/**
 * Bring a summary under `max` characters. What costs least to lose goes first: what the answers said, then the list of
 * questions, oldest first. Wishes, decisions, the person's own facts and open points are shortened before any is
 * dropped, and of those the oldest goes first, because the newest word is the one that counts.
 */
const within = (picked: Picked, max: number): Picked => {
  const out: Picked = { ...picked };
  const total = () => SECTIONS.reduce((n, id) => n + (out[id].length ? sizeOf(out[id]) + SUMMARY_HEADINGS[id].length + 5 : 0), 0);
  const drop = (id: SummarySection, keep: number) => {
    let over = total() - max;
    if (over <= 0) return;
    const lines = [...out[id]];
    while (over > 0 && lines.length > keep) over -= (lines.shift() as string).length + 3;
    out[id] = lines;
  };
  drop('found', 8);
  drop('asked', 6);
  drop('found', 0);
  drop('asked', 0);
  if (total() > max) for (const id of ['also', 'shown', 'open', 'facts', 'decided', 'wishes'] as const) out[id] = out[id].map((line) => clip(line, SHORT_LINE));
  for (const id of ['also', 'shown', 'open', 'facts', 'decided', 'wishes'] as const) drop(id, 3);
  for (const id of ['also', 'shown', 'open', 'facts', 'decided', 'wishes'] as const) drop(id, 0);
  return out;
};

/** The extract of these messages, on top of the summary of what came before them. Always under `max` characters. */
export const extractSummary = (messages: readonly SaidMessage[], previous = '', max = SUMMARY_TARGET_CHARS): string =>
  writeSummary(within(pick(messages, previous), Math.min(max, MAX_SUMMARY_CHARS)));

// ── Checking what a model wrote ──────────────────────────────────────────────

interface Known {
  links: Set<string>;
  mails: Set<string>;
  figures: Set<string>;
  words: Set<string>;
}
const wordsIn = (text: string): string[] => (text.toLowerCase().match(/[\p{L}]{4,}/gu) ?? []).map((w) => w.slice(0, 6));
const linkKey = (url: string): string => url.toLowerCase().replace(/^https?:\/\/(?:www\.)?/, '').replace(/\/+$/, '');
const knownOf = (text: string): Known => {
  const found = particularsOf(text);
  return {
    links: new Set(found.links.map(linkKey)),
    mails: new Set(found.mails),
    figures: new Set([...found.figures, ...monthKeys(text)]),
    words: new Set(wordsIn(text))
  };
};

/** A line says nothing the messages did not: every link and address, and every figure of two digits or more. */
const supported = (line: string, source: Known): boolean => {
  const { links, mails, figures } = particularsOf(line);
  return links.every((l) => source.links.has(linkKey(l))) && mails.every((m) => source.mails.has(m)) && figures.every((f) => f.length < 2 || source.figures.has(f));
};

/** Is what this line says already in the summary: its figures, links and names, and most of its words? */
const covered = (said: string, summary: Known, summaryText: string): boolean => {
  const line = said.replace(CHANGED, '');
  const { links, mails, figures } = particularsOf(line);
  if (!links.every((l) => summary.links.has(linkKey(l))) || !mails.every((m) => summary.mails.has(m)) || !figures.every((f) => summary.figures.has(f))) return false;
  if (!namesIn(line).every((name) => summaryText.includes(name))) return false;
  const words = [...new Set(wordsIn(line))];
  const kept = words.filter((w) => summary.words.has(w)).length;
  return words.length === 0 || kept / words.length >= (links.length + mails.length + figures.length ? 0.3 : 0.6);
};

/**
 * A model's summary, made safe to rely on: lines with a figure or a link that nobody said are taken out, and every
 * wish, decision, own fact, open point and card it left out is put back in the words it was said in.
 * `previous` is the summary it was built on; what the person took out of it by hand stays out.
 */
export const mendSummary = (written: string, messages: readonly SaidMessage[], previous = '', max = MAX_SUMMARY_CHARS): string => {
  const source = knownOf(`${previous}\n${messages.map((m) => m.text).join('\n')}`);
  const model = readSummary(written);
  for (const id of SECTIONS) model[id] = model[id].filter((line) => supported(line, source));
  const text = writeSummary(model);
  const known = knownOf(text);
  const must = pick(messages, previous);
  const missing = nothing();
  for (const id of ['wishes', 'decided', 'facts', 'open', 'shown', 'also'] as const) missing[id] = must[id].filter((line) => !covered(line, known, text));
  return writeSummary(within(merged(model, missing), Math.min(max, MAX_SUMMARY_CHARS)));
};
