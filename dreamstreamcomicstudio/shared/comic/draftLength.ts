// How many pages a Director draft of an idea plans (server directorDraft.ts runs it; the client quotes it before the
// tap: "Draft it for me" on Home and "Draft page plan" in the studio, docs/features/cost-optimization.md § Planning
// states its cost). One reading on both sides, so the planning price shown is the one the draft is checked against.
// Pure: no I/O, no registry import.

import type { Format } from './doc.js';

/** Use an explicit format request when present; leave ordinary narrative numbers alone. A handmade book never gets
 *  here: its length comes from its words (server draftHandmadeBook). */
function pagesForBrief(idea: string, current: number, maximum: number): number {
  const units = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
  const words = [...units, 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen',
    'twenty', ...units.map(unit => 'twenty ' + unit), 'thirty', ...units.map(unit => 'thirty ' + unit), 'forty'];
  const count = '(\\d{1,3}|' + [...words].reverse().join('|') + ')';
  const book = '(?:comic(?: book)?|manga|storybook|story|strip|graphic novel|issue|webtoon)';
  const requirements = [
    count + ' pages? ' + book,
    book + ' (?:in|of|with|across) ' + count + ' pages?',
    '(?:in|make it|keep it to|length of|page count of|aim for) ' + count + ' pages?',
    '(?:create|write|draw|draft|plan|give me) (?:an? )?' + count + ' pages?'
  ];
  const normalized = idea.toLowerCase().replace(/[-‐‑–—]/g, ' ').replace(/[^\S\n]+/g, ' ');
  // The last stated length wins ("a 4 page comic … actually make it 8 pages" plans 8), as the last look line does.
  let format: RegExpMatchArray | undefined;
  for (const match of normalized.matchAll(new RegExp('\\b(?:' + requirements.join('|') + ')\\b', 'g'))) format = match;
  const token = format?.slice(1).find(Boolean);
  const requested = token ? (/^\d/.test(token) ? Number(token) : words.indexOf(token) + 1) : current;
  return Math.min(maximum, Math.max(1, requested));
}

/** The last line of a kind wins: picking a second Original's look after a first one drafts the second look. */
export const lastLine = (idea: string, re: RegExp): RegExpMatchArray | undefined => {
  let last: RegExpMatchArray | undefined;
  for (const match of idea.matchAll(re)) last = match;
  return last;
};

/** The Library's visible format line ("Format: 8-page comic, portrait, left to right."). */
export const LAYOUT_LINE = /^format:[ \t]*[0-9]{1,3}[- ]pages? (comic|manga),[ \t]*(portrait|landscape),[ \t]*(left to right|right to left)\.?[ \t]*$/gim;

/** The page count a draft of `idea` plans: its (last) format line, else a stated length, else the comic's own. */
export function draftPageCount(doc: { format: Pick<Format, 'pageCount'> }, idea: string, maximum: number): number {
  const layout = lastLine(idea, LAYOUT_LINE);
  return pagesForBrief(layout?.[0] ?? idea, doc.format.pageCount, maximum);
}
