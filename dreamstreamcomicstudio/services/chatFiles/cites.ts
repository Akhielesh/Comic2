// The places an answer cites in the files of its chat. The model writes them in one form, "[Lease.pdf, p. 12]" (the rule
// stands in server/src/ai/files/filesBlock.ts); here the words in the brackets become a place that really exists: a known
// file, and a page, slide, heading or range of rows it really has. Anything else stays the text it was.
import { matchedRun, passageFor, sentencesOf } from '../../shared/citations';
import type { PassageSection } from '../library/passages';
import { atToPlace, placeToAt } from '../reader/place';

/** A file that can be cited, by the name the model was given. */
export interface Citable {
  name: string;
  /** How its places are numbered, when they are: pages or slides, and how many it has. */
  numbered?: { mark: 'p' | 's'; count: number };
  /** Its words, when they are at hand. */
  sections(): readonly PassageSection[] | null;
}

export interface FoundPlace<F extends Citable> {
  file: F;
  /** `ReadingPlace.at`, where the reader opens. */
  at: string;
  /** What the mark says: "p. 12", "slides 3 to 5", "Termination". */
  said: string;
  /** The same in full, for a panel and a screen reader: "Page 12". */
  label: string;
  /** The stretches of the file it points at; empty when their words are not at hand or there are none. */
  sections: readonly PassageSection[];
}

const fold = (text: string): string =>
  text.normalize('NFKC').replace(/["“”'‘’`*_]/g, '').replace(/[‐‑–—]/g, '-').replace(/\s+/g, ' ').trim().toLowerCase();
const withoutEnding = (name: string): string => name.replace(/\.[a-z0-9]{1,8}$/i, '');

const NUMBERS = /^(?:p{1,2}\.?|pgs?\.?|pages?|slides?|s\.?|seiten?|p[áa]ginas?|стр\.?|صفحه|صفحة)?\s*(\d{1,6}(?:\s*(?:-|to|and|&|,)\s*(?:p{1,2}\.?\s*|pages?\s*|slides?\s*)?\d{1,6})*)$/i;
const LINES = /^(?:lines?|l\.)\s*(\d{1,7})(?:\s*(?:-|to)\s*(\d{1,7}))?$/i;
/** "Costs, B12", "Costs!B2:C5", and "B12" alone. */
const CELLS = /^(?:(.*?)\s*[,!]\s*)?(?:cells?\s+)?(\$?[A-Z]{1,3}\$?\d{1,7}(?:\s*(?::|-|–|to)\s*\$?[A-Z]{1,3}\$?\d{1,7})?)$/i;
const sheetOf = (at: string): string | undefined => {
  const place = atToPlace(at);
  return place?.in === 'cells' ? place.sheet : undefined;
};
const rowsOf = (range: string): [number, number] => {
  const rows = [...range.matchAll(/\d+/g)].map((m) => Number(m[0]));
  return [Math.min(...rows), Math.max(...rows)];
};
/** The sheet of a cell given without one: the only sheet that goes down that far. Of several, which one is meant is not known. */
const sheetWith = (range: string, sections: readonly PassageSection[]): string | undefined => {
  const last = rowsOf(range)[1];
  const deep = new Set(sections.filter((s) => atToPlace(s.at)?.in === 'cells' && rowsOf(s.at.slice(s.at.lastIndexOf('!')))[1] >= last).map((s) => sheetOf(s.at)));
  return deep.size === 1 ? [...deep][0] : undefined;
};

const said = (mark: 'p' | 's', numbers: readonly number[]): { said: string; label: string } => {
  const [first, last] = [numbers[0], numbers[numbers.length - 1]];
  const inRow = numbers.length > 2 || last === first + 1;
  const words = numbers.length === 1 ? `${first}` : inRow ? `${first} to ${last}` : numbers.join(', ');
  const many = numbers.length > 1;
  return mark === 'p' ? { said: `p. ${words}`, label: `${many ? 'Pages' : 'Page'} ${words}` } : { said: `slide${many ? 's' : ''} ${words}`, label: `Slide${many ? 's' : ''} ${words}` };
};

/** The numbers of "3", "3 to 6", "3, 7 and 9", in the order given; a span is filled in. */
const numbersOf = (words: string): number[] => {
  const out: number[] = [];
  for (const m of words.matchAll(/(\d+)(?:\s*(?:-|to)\s*\D{0,8}(\d+))?/gi)) {
    const [from, to] = [Number(m[1]), m[2] ? Number(m[2]) : Number(m[1])];
    for (let n = from; n <= Math.max(from, Math.min(to, from + 200)); n += 1) if (!out.includes(n)) out.push(n);
  }
  return out;
};

/** `before`: the sheet that was spoken of just before. */
const placeIn = <F extends Citable>(file: F, place: string, before?: string): FoundPlace<F> | null => {
  const wanted = fold(place).replace(/^(?:at|on|in|see)\s+/, '');
  if (!wanted) return null;
  const { numbered } = file;
  const sections = file.sections();
  const inNumbers = NUMBERS.exec(wanted)?.[1];
  if (numbered && inNumbers) {
    const numbers = numbersOf(inNumbers).filter((n) => n >= 1 && n <= numbered.count);
    if (!numbers.length) return null;
    const wantedAt = new Set(numbers.map((n) => `${numbered.mark}:${n}`));
    return { file, at: `${numbered.mark}:${numbers[0]}`, ...said(numbered.mark, numbers), sections: (sections ?? []).filter((s) => wantedAt.has(s.at.split(':').slice(0, 2).join(':'))) };
  }
  if (!sections?.length) return null;
  const labelled = (test: (label: string) => boolean): PassageSection[] => sections.filter((s) => test(fold(s.label)));
  // A line of code: the reader opens at the line itself, and not at the stretch it stands in.
  const line = sections[0].at.startsWith('l:') ? LINES.exec(wanted) : null;
  if (line) {
    const from = Number(line[1]);
    const inside = sections.filter((s) => Number(s.at.slice(2)) <= from).at(-1);
    if (!inside || from >= Number(inside.at.slice(2)) + inside.text.split('\n').length) return null;
    const words = line[2] && line[2] !== line[1] ? `ines ${from} to ${line[2]}` : `ine ${from}`;
    return { file, at: `l:${from}`, said: `l${words}`, label: `L${words}`, sections: [{ ...inside, text: inside.text.split('\n').slice(from - Number(inside.at.slice(2)), Number(line[2] ?? line[1]) - Number(inside.at.slice(2)) + 1).join('\n') }] };
  }
  // All of a heading's parts, and every place it stands at: which one is meant is told by the words (`wordsBehind`).
  let found = labelled((l) => l === wanted);
  if (found.length) found = labelled((l) => l === wanted || (l.startsWith(`${wanted}, part `) && /^\d+$/.test(l.slice(wanted.length + 7))));
  const sheets = [...new Set(sections.map((s) => sheetOf(s.at)).filter((n): n is string => n !== undefined))];
  // A sheet on its own: "Q1" is the sheet of that name before it is a cell.
  if (!found.length && sheets.length) found = sections.filter((s) => fold(sheetOf(s.at) ?? '') === wanted);
  if (!found.length) {
    const cell = sheets.length ? CELLS.exec(place.trim()) : null;
    if (cell) {
      const range = cell[2].replace(/\$/g, '').replace(/\s*(?::|-|–|to)\s*/i, ':').toUpperCase();
      const sheet = cell[1] ? sheets.find((n) => fold(n) === fold(cell[1])) : (sheets.find((n) => n === before) ?? (sheets.length === 1 ? sheets[0] : sheetWith(range, sections)));
      const at = sheet ? placeToAt({ in: 'cells', sheet, range }) : null;
      if (sheet && at) return { file, at, said: `${sheet}, ${range}`, label: `${sheet}, ${range}`, sections: sections.filter((s) => sheetOf(s.at) === sheet) };
    }
    // A heading said shorter or longer than it stands: "Termination" for "12. Termination and renewal".
    if (wanted.length >= 4 && !numbered && !wanted.includes(';')) found = labelled((l) => l.length >= 4 && (l.includes(wanted) || wanted.includes(l)));
  }
  if (!found.length) return null;
  const { at } = found[0];
  const names = new Set(found.map((s) => s.label.replace(/, part \d+$/, '')));
  const label = names.size > 1 ? place.trim() : found[0].label;
  return { file, at, said: label, label, sections: found };
};

/** The files the words may begin with, the longest name first: "Report (2).pdf" before "Report". A name may hold commas itself. */
const namedFirst = <F extends Citable>(words: string, files: readonly F[]): { file: F; name: string }[] => {
  const plain = fold(words);
  return files
    .flatMap((file) => [...new Set([fold(file.name), fold(withoutEnding(file.name))])].map((name) => ({ file, name })))
    .filter(({ name }) => name && plain.startsWith(name))
    .sort((a, b) => b.name.length - a.name.length);
};

const inFiles = <F extends Citable>(words: string, files: readonly F[]): FoundPlace<F> | null => {
  const text = words.trim();
  for (const { file, name } of namedFirst(text, files)) {
    // The same cut in the words as they were written: folding only ever shortens.
    for (let cut = name.length; cut <= text.length; cut += 1) {
      if (fold(text.slice(0, cut)) !== name) continue;
      const rest = /^\s*[,:]\s*(.+)$/s.exec(text.slice(cut));
      const place = rest ? placeIn(file, rest[1]) : null;
      if (place) return place;
      if (!/^["“”'‘’`*_\s]/.test(text.slice(cut))) break;
    }
  }
  return null;
};

/**
 * The places behind the words in a pair of brackets: one, or several parted by semicolons ("[Lease.pdf, p. 3; p. 9]").
 * Empty when any of them is not there: then the words are shown as they were written.
 */
export const placesCited = <F extends Citable>(words: string, files: readonly F[]): FoundPlace<F>[] => {
  if (!files.length) return [];
  const one = inFiles(words, files);
  if (one) return [one];
  const out: FoundPlace<F>[] = [];
  const parts = words.split(/\s*;\s*/).filter(Boolean);
  if (parts.length < 2) return [];
  for (const part of parts) {
    const last = out[out.length - 1];
    const place = inFiles(part, files) ?? (last ? placeIn(last.file, part, sheetOf(last.at)) : null);
    if (!place) return [];
    out.push(place);
  }
  return out;
};

/** The files these brackets name whose words are not at hand: whether they have such a place is not known before they are. */
export const citedUnread = <F extends Citable>(words: string, files: readonly F[]): F[] => {
  const named = words.split(/\s*;\s*/).flatMap((part) => namedFirst(part, files).slice(0, 1).map((n) => n.file));
  return [...new Set(named)].filter((file) => file.sections() === null);
};

const QUOTE_CHARS = 380;
const SHOW_CHARS = 160;

/** The words of a passage as the file itself writes them: what the assistant is given names a note where it stands and
 *  puts crossed out words between ~~ and ~~ (packages/platform-read/src/blocks.ts). */
export const asWritten = (words: string): string => words.replace(/ ?\[note [^\]\s]{1,8}\]|~~/g, '');

/**
 * The words of the file a sentence of the answer stands on, for the panel, and the sentence of them the reader shows.
 * `at`: the stretch they were found in, when the place has several ("pp. 3 to 5", a heading that comes back).
 */
export const wordsBehind = (place: Pick<FoundPlace<Citable>, 'sections'>, claim: string): { quote: string; show: string; at?: string } | null => {
  // A line of a page ends where the paper did, not where the sentence does; a row of a sheet and a point of a slide are lines.
  const points = place.sections.every((s) => s.at.startsWith('s:'));
  const texts = place.sections.map((s) => (points || /^[xl]:/.test(s.at) ? s.text : s.text.replace(/([^\n])\n(?!\n)/g, '$1 ')));
  // A line with # ends a passage: words of two places, or two sentences, are not run together.
  const quote = passageFor(texts.join('\n#\n'), claim ? [claim] : [], QUOTE_CHARS);
  if (!quote) return null;
  const matched = claim && matchedRun(quote, claim);
  const sentences = !matched ? [] : points ? texts.flatMap((t) => t.split('\n')) : sentencesOf(quote).map((s) => quote.slice(s.at, s.end));
  const show = (sentences.length ? passageFor(sentences.join('\n#\n'), [claim], SHOW_CHARS) : '').replace(/^…|…$/g, '');
  const own = show && texts.length > 1 ? texts.findIndex((t) => t.replace(/\s+/g, ' ').includes(show)) : -1;
  return { quote, show, ...(own >= 0 ? { at: place.sections[own].at } : {}) };
};
