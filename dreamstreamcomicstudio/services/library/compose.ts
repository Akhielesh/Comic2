// What a chat is given of a document: its contents and the parts that fit the question. The library's items
// (reference.ts) and the files on a message (services/chatFiles) are both written with it.
import { matchWords, overviewPassages, passageKey, pickPassages, type Passage, type PassageIndex } from './passages';
import type { OutlineEntry } from './text';

const OUTLINE_CHARS = 1_600;

export const toDataUrl = (text: string): string => {
  const bytes = new TextEncoder().encode(text);
  let latin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) latin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:text/plain;base64,${btoa(latin)}`;
};

/** What a file holds and its words do not. */
export const leftWords = (left: readonly string[]): string => `In the file, and not given here: ${left.join(', ')}. When the answer may be there, say so.`;
/** For a file that does not say which letters it is written with. */
export const guessedWords = (letters: string): string => `Its letters: taken for "${letters}", a guess. Where words look wrong, say so, and that opening the file offers other letters.`;
export const outlineWords = (outline: readonly OutlineEntry[]): string => {
  let out = '';
  // Whole levels at a time: the chapters first, their parts only when there is room for all of them.
  for (let depth = 0; depth < 4; depth += 1) {
    const lines = outline.filter((o) => o.depth <= depth).map((o) => `${'  '.repeat(o.depth)}- ${o.title}`).join('\n');
    if (lines.length > OUTLINE_CHARS) return out || `${lines.slice(0, lines.lastIndexOf('\n', OUTLINE_CHARS))}\n- and more`;
    out = lines;
  }
  return out;
};

export const passageWords = (passages: readonly Passage[]): string => passages.map((p) => `[${p.label}]\n${p.text}`).join('\n\n');

/** A text that is shown whole needs each mark only once. */
const wholeWords = (passages: readonly Passage[]): string => {
  let mark = '';
  return passages.map((p) => (p.label === mark ? p.text : `[${(mark = p.label)}]\n${p.text}`)).join('\n\n');
};

// ── Places a question names ──────────────────────────────────────────────────

const PLACE = String.raw`(?:pages?|pgs?\.?|pp?\.|slides?|seiten?|p[áa]ginas?|pagin[ae]|diapositives?|folien?|стр(?:аниц[аыуе]?)?\.?|صفحات|صفحه|صفحة|الصفحة|第)`;
const NAMED = new RegExp(String.raw`(?<![\p{L}\p{N}])${PLACE}\s*(\d{1,5})(?:\s*(?:-|–|—|to|through|until|and|&|,|bis|und|al?|y|et|e|до|تا|إلى|و)\s*(\d{1,5}))?`, 'giu');
const CHAPTER_WORD = String.raw`(?:chapter|chapitre|kapitel|cap[íi]tulo|capitolo|глава|فصل|الفصل)`;
const CHAPTER = new RegExp(String.raw`(?<![\p{L}\p{N}])${CHAPTER_WORD}\s*(\d{1,3}|[ivxl]{1,6})(?![\p{L}\p{N}])`, 'giu');
/** ۱۲ and ١٢ are 12. */
const plainDigits = (text: string): string => text.replace(/[۰-۹٠-٩]/g, (d) => String(d.charCodeAt(0) & 0xf));
/** The most pages one question brings. */
const SPAN = 60;

/** The pages or slides a question names, in the order it names them: "what do pages 4 to 6 say" gives 4, 5, 6. */
export const pagesNamed = (question: string): number[] => {
  const out = new Set<number>();
  for (const m of plainDigits(question).matchAll(NAMED)) {
    const [from, to] = [Number(m[1]), m[2] ? Number(m[2]) : Number(m[1])];
    const joined = /[-–—]|to|through|until|bis|до|تا|إلى|\ba\b|\bal\b/i.test(m[0].slice(m[0].indexOf(m[1]) + m[1].length));
    if (m[2] && joined && to >= from) for (let n = from; n <= to && out.size < SPAN; n += 1) out.add(n);
    else for (const n of [from, to]) if (out.size < SPAN) out.add(n);
  }
  return [...out].filter((n) => n > 0);
};

/** Whether a stretch stands at a place the question names: its page, its slide, or a chapter by its number. */
const standsAt = (question: string): ((p: { label: string; at: string }) => boolean) | null => {
  const pages = new Set(pagesNamed(question));
  const chapters = [...question.matchAll(CHAPTER)].map((m) => m[1].toLowerCase());
  if (!pages.size && !chapters.length) return null;
  const titled = chapters.map((c) => new RegExp(String.raw`^(?:${CHAPTER_WORD}\s+)?${c}(?![\p{L}\p{N}])`, 'iu'));
  return ({ label, at }) => {
    const page = /^[ps]:(\d+)/.exec(at)?.[1];
    // "Page 52 (p. 40)": somebody with the paper in hand calls it page 40.
    const printed = page && / \(p\. (\d+)\)$/.exec(label)?.[1];
    return page ? pages.has(Number(page)) || (Boolean(printed) && pages.has(Number(printed))) : titled.some((t) => t.test(label.trim()));
  };
};

// ── Choosing ─────────────────────────────────────────────────────────────────

/** Asked about all of it: a summary, the main points, what it is about. Its matching words would only find stray lines. */
const ABOUT_ALL =
  /\b(?:summar\w*|overview|recap|tl;?dr|gist|in short|main (?:points?|ideas?|topics?|arguments?)|key (?:points?|takeaways?|findings?|facts?)|whole (?:thing|file|book|document|text)|entire (?:file|book|document|text)|what(?:'s| is| are| does)? (?:this|it|the (?:file|book|document|pdf|paper|text))(?: \w+)? (?:about|say)|explain (?:this|it)|go through|walk me through|proofread|translate (?:this|it)|r[ée]sum\w*|zusammenfass\w*|riassu\w*)\b|خلاصه|ملخص|لخص|总结|概要|要約|요약|кратко|резюме/iu;

export interface Chosen {
  /** With a line that says what part of the document it is. */
  words: string;
  /** passageKey of each, so a chat is not given one twice. */
  sent: string[];
  /** The whole document is in it. */
  whole: boolean;
}

const sizeOf = (passages: readonly { text: string }[]): number => passages.reduce((n, p) => n + p.text.length, 0);
const plain = ({ label, at, text }: Passage): Passage => ({ label, at, text });

/**
 * The part of a document that goes with a question, in reading order and within `budget` characters: all of it when it
 * fits, the pages the question names, an overview for a question about all of it, else the passages that match. An empty
 * question gets the beginning.
 */
export const chooseWords = (index: PassageIndex, question: string, budget: number): Chosen => {
  const { chunks } = index;
  if (sizeOf(chunks) <= budget) {
    const all = chunks.map(plain);
    return { words: all.length ? `The whole text:\n\n${wholeWords(all)}` : 'It has no words to show.', sent: all.map(passageKey), whole: true };
  }
  const here = standsAt(question);
  const asked: Passage[] = [];
  let used = 0;
  for (const chunk of here ? chunks.filter(here) : []) {
    if (used + chunk.text.length > budget * 0.8) break;
    asked.push(plain(chunk));
    used += chunk.text.length;
  }
  const known = matchWords(question).some((w) => index.spread.has(w));
  const overview = !asked.length && Boolean(question.trim()) && (ABOUT_ALL.test(question) || !known);
  const rest = overview
    ? overviewPassages(index, budget)
    : pickPassages(index, question, budget - used, { opening: !asked.length, skip: new Set(asked.map(passageKey)) });
  const order = new Map(chunks.map((c, i) => [passageKey(c), i]));
  const place = (p: Passage): number => order.get(passageKey(p)) ?? chunks.findIndex((c) => c.at === p.at && c.text.startsWith(p.text.slice(0, 40)));
  const passages = asked.length ? [...asked, ...rest].sort((a, b) => place(a) - place(b)) : rest;
  const heading = overview
    ? 'An overview: how it begins, then the first lines of places from there to its end (most of it is not shown here):'
    : question.trim()
      ? 'Passages chosen for this question (the rest is not shown here):'
      : 'How it begins (the rest is not shown here):';
  return { words: `${heading}\n\n${passageWords(passages)}`, sent: passages.map(passageKey), whole: false };
};

/**
 * What a later question about a document already in the chat still needs, in reading order: pages it names, and passages
 * that hold two of its own words (or the one word it asks about: "what about termination?"). "Thanks" brings nothing.
 */
export const furtherWords = (index: PassageIndex, question: string, budget: number, sent: ReadonlySet<string>): Passage[] => {
  const { chunks } = index;
  const here = standsAt(question);
  const out: Passage[] = [];
  let left = budget;
  for (const chunk of here ? chunks.filter(here) : []) {
    if (sent.has(passageKey(chunk))) continue;
    if (chunk.text.length > left) break;
    out.push(plain(chunk));
    left -= chunk.text.length;
  }
  const wanted = [...new Set(matchWords(question))];
  if (!wanted.length || left < 500 || (wanted.length === 1 && !/[?？؟]/.test(question))) return out;
  const enough = Math.min(2, wanted.length);
  const taken = new Set([...sent, ...out.map(passageKey)]);
  const more = pickPassages(index, question, left, { opening: false, skip: taken }).filter((p) => {
    const words = new Set(matchWords(`${p.label} ${p.text}`));
    return wanted.filter((w) => words.has(w)).length >= enough;
  });
  const order = new Map(chunks.map((c, i) => [passageKey(c), i]));
  return [...out, ...more].sort((a, b) => (order.get(passageKey(a)) ?? 0) - (order.get(passageKey(b)) ?? 0));
};
