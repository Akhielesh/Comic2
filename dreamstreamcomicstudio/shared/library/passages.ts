// Which parts of a document fit a question. A chat is given these and the outline, never the whole file. Plain word
// matching (BM25): no model is called, nothing is sent anywhere, and it costs nothing. The library, the files on a message
// (services/chatFiles) and the server's read_file tool (server/src/ai/tools/readFile.ts) all choose with it.

/** One stretch of a document in reading order (services/library/text.ts TextSection, platform-read's ReadSection). */
export interface PassageSection {
  /** For a person: "Page 12", "Chapter 3". */
  label: string;
  /** Where it starts, as `ReadingPlace.at` writes it. */
  at: string;
  text: string;
}

export interface Passage {
  /** "Page 12", "Chapter 3". */
  label: string;
  at: string;
  text: string;
}
interface Chunk extends Passage {
  order: number;
  words: Map<string, number>;
  length: number;
}
export interface PassageIndex {
  chunks: Chunk[];
  /** In how many chunks a word appears. */
  spread: Map<string, number>;
  average: number;
}

const CHUNK_CHARS = 900;

const COMMON = new Set(
  'a about after all also an and any are as at be because been before being between both but by can could did do does doing done each either else for from further get give had has have having he her here him his how i if in into is it its just like made make many me more most much my no nor not now of off on once one only or other our out over own please same she should so some such tell than that the their them then there these they this those through to too under up us very was we were what when where which while who why will with would you your book chapter page explain describe summarise summarize mean means'.split(' ')
);

/** Words worth matching, folded: lower case, no accents, a plain plural or ending removed. */
export const matchWords = (text: string): string[] => {
  const folded = text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const out: string[] = [];
  for (const word of folded.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]|[\p{L}\p{N}]+/gu) ?? []) {
    if (word.length < 2 && !/[^\p{Script=Latin}\p{N}]/u.test(word)) continue;
    if (COMMON.has(word)) continue;
    out.push(word.length > 5 ? word.replace(/(?:ations?|ings?|edly|ies|ed|es|ly|s)$/, '') || word : word.length > 3 ? word.replace(/s$/, '') : word);
  }
  return out;
};

const chunksOf = (section: PassageSection): string[] => {
  const out: string[] = [];
  let current = '';
  const flush = () => {
    if (current.trim()) out.push(current.trim());
    current = '';
  };
  for (const paragraph of section.text.split(/\n{2,}/)) {
    // A paragraph longer than a passage is cut after a sentence.
    const parts = paragraph.length <= CHUNK_CHARS * 1.5 ? [paragraph] : (paragraph.match(/[\s\S]{1,900}(?:[.!?。！？]["'”’)]*(?=\s|$)|\s|$)|[\s\S]{1,900}/g) ?? [paragraph]);
    for (const part of parts) {
      if (current && current.length + part.length > CHUNK_CHARS) flush();
      current += `${current ? '\n\n' : ''}${part.trim()}`;
    }
  }
  flush();
  return out;
};

export const indexPassages = (text: { sections: readonly PassageSection[] }): PassageIndex => {
  const chunks: Chunk[] = [];
  const spread = new Map<string, number>();
  let total = 0;
  for (const section of text.sections) {
    for (const part of chunksOf(section)) {
      const words = new Map<string, number>();
      const list = matchWords(`${section.label} ${part}`);
      for (const w of list) words.set(w, (words.get(w) ?? 0) + 1);
      for (const w of words.keys()) spread.set(w, (spread.get(w) ?? 0) + 1);
      total += list.length;
      chunks.push({ label: section.label, at: section.at, text: part, order: chunks.length, words, length: list.length });
    }
  }
  return { chunks, spread, average: chunks.length ? total / chunks.length : 0 };
};

/**
 * The passages that fit the question best, in reading order, within `budget` characters. With nothing to go on (no
 * question, or none of its words in the text) `opening` decides: the start of the document, or nothing at all.
 */
export const pickPassages = (index: PassageIndex, question: string, budget: number, { opening = true, skip }: { opening?: boolean; skip?: ReadonlySet<string> } = {}): Passage[] => {
  const wanted = [...new Set(matchWords(question))];
  const usable = skip ? index.chunks.filter((c) => !skip.has(passageKey(c))) : index.chunks;
  const n = index.chunks.length;
  const scored = usable
    .map((chunk) => {
      let score = 0;
      let hits = 0;
      for (const w of wanted) {
        const tf = chunk.words.get(w) ?? 0;
        if (!tf) continue;
        hits += 1;
        const df = index.spread.get(w) ?? 0;
        score += Math.log(1 + (n - df + 0.5) / (df + 0.5)) * ((tf * 2.2) / (tf + 1.2 * (0.25 + (0.75 * chunk.length) / (index.average || 1))));
      }
      return { chunk, score: score * (1 + hits / Math.max(1, wanted.length)) };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.chunk.order - b.chunk.order);
  const best = scored[0]?.score ?? 0;
  const from = scored.length ? scored.filter((s) => s.score >= best * 0.25).map((s) => s.chunk) : opening ? usable : [];
  const picked: Chunk[] = [];
  let used = 0;
  for (const chunk of from) {
    if (used + chunk.text.length > budget) {
      // The first is cut to fit, and then there is no room for another.
      if (!picked.length) {
        picked.push({ ...chunk, text: chunk.text.slice(0, budget) });
        break;
      }
      // The opening is read from the top without gaps; the best matches may skip one that is too long.
      if (!scored.length) break;
      continue;
    }
    picked.push(chunk);
    used += chunk.text.length;
  }
  return picked.sort((a, b) => a.order - b.order).map(({ label, at, text }) => ({ label, at, text }));
};

/** Names a passage, to not give a chat the same one twice. */
export const passageKey = (p: Passage): string => `${p.at}|${p.text.length}|${p.text.slice(0, 40)}`;

/** Where a passage taken for an overview ends: after a sentence near `max`, else after a word. */
const openingOf = (text: string, max: number): string => {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const sentence = Math.max(...['. ', '! ', '? ', '.\n', '。', '！', '？'].map((end) => cut.lastIndexOf(end)));
  return sentence > max / 2 ? cut.slice(0, sentence + 1) : `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max / 2)).trimEnd()} …`;
};

/** How much of an overview is the document's own beginning, and how long the opening of each later part is. */
const OVERVIEW_START = 0.35;
const OPENING_CHARS = 420;

/**
 * For a question about the whole of it: the beginning, then the first lines of parts spread evenly to the end, in reading
 * order, within `budget`. Everything when it fits.
 */
export const overviewPassages = (index: PassageIndex, budget: number): Passage[] => {
  const { chunks } = index;
  if (chunks.reduce((n, c) => n + c.text.length, 0) <= budget) return chunks.map(({ label, at, text }) => ({ label, at, text }));
  const out: Passage[] = [];
  let used = 0;
  let next = 0;
  while (next < chunks.length && (!out.length || used + chunks[next].text.length <= budget * OVERVIEW_START)) {
    const { label, at, text } = chunks[next];
    out.push({ label, at, text: text.slice(0, budget) });
    used += Math.min(text.length, budget);
    next += 1;
  }
  // The first passage of every later section stands for it.
  const started = new Set(out.map((p) => p.at));
  const firsts = chunks.slice(next).filter((c) => !started.has(c.at) && Boolean(started.add(c.at)));
  const from = firsts.length ? firsts : chunks.slice(next);
  const room = Math.floor((budget - used) / (OPENING_CHARS + 10));
  const count = Math.min(room, from.length);
  for (let i = 0; i < count; i += 1) {
    // The last one is the end of the document, where conclusions stand.
    const { label, at, text } = from[count === 1 ? from.length - 1 : Math.round((i * (from.length - 1)) / (count - 1))];
    out.push({ label, at, text: openingOf(text, OPENING_CHARS) });
  }
  return out;
};
