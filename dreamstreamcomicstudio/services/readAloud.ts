// Read aloud: what a reply sounds like when the device speaks it, in which language, and with which voice.
//
// A reply is Markdown. Spoken as written it reads hash signs, asterisks, table pipes, backticks and whole URLs, so it
// is turned into plain spoken text first: code blocks become "Code block.", links read their words, a table reads
// row by row ("Part: Morning, Pages: 1–12."), headings and list items become sentences. The result is spoken in
// sentence-sized pieces (one long utterance stalls in some browsers and cannot be stopped between sentences).
//
// The language is the reply's own when its text says so (its script, or the common words of a few languages), then
// the browser's language, then the page's `lang`. Only voices on this device are used (the words never go to an
// online voice); when the reply's language is clear and no local voice speaks it, the caller says so instead of
// reading it in the wrong accent.

/** True where the browser can speak (the Web Speech synthesis API). */
export const readAloudSupported = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.speechSynthesis?.getVoices === 'function' &&
  typeof window.SpeechSynthesisUtterance === 'function';

const endsSentence = (s: string) => /[.!?…:;。！？]["'”’)\]]*$/.test(s);
/** A line that stands alone (a heading, a list item, a table row) ends as a sentence, so the voice pauses after it. */
const asSentence = (s: string) => {
  const t = s.trim();
  if (!t) return '';
  return endsSentence(t) ? t : `${t}.`;
};

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'a link';
  }
};

/** Inline Markdown to plain words: images by their alt text, links by their words, code by its text, no emphasis. */
const inline = (s: string): string =>
  s
    // Citation and footnote markers: [1], [12], [^note].
    .replace(/\[\^[^\]]*\]/g, '')
    .replace(/\[(\d{1,3})\](?!\()/g, '')
    // A place in a file: [Lease.pdf, p. 12].
    .replace(/\s*\[[^[\]\n]{1,140}\.[a-z0-9]{2,5},\s[^[\]\n]{1,160}\](?!\()/gi, '')
    // Images: their alt text, or nothing.
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, (_, alt: string) => alt.trim())
    // Links: their words, never the address.
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    // Autolinks and bare addresses: the site's name.
    .replace(/<(https?:\/\/[^>\s]+)>/g, (_, url: string) => hostOf(url))
    // A full stop or comma after the address is the sentence's, not the link's: it stays, so the pause stays.
    .replace(/\bhttps?:\/\/[^\s)<>\]]+/g, (url) => {
      const tail = /[.,;:!?]+$/.exec(url)?.[0] ?? '';
      return hostOf(url.slice(0, url.length - tail.length)) + tail;
    })
    // HTML tags.
    .replace(/<\/?[a-z][^>]*>/gi, '')
    // Inline code: its text.
    .replace(/`+([^`]+)`+/g, '$1')
    // Emphasis and strike-through (underscores only at word edges, so snake_case stays).
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[^\w*])\*(?!\s)([^*]+?)\*(?!\w)/g, '$1$2')
    .replace(/(^|[^\w])_(?!\s)([^_]+?)_(?!\w)/g, '$1$2')
    .replace(/~~(.+?)~~/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

const tableCells = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => inline(c));

const isTableRule = (line: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);

/**
 * A reply's Markdown as the words a voice should say: code blocks are named, not read; links read their words; a
 * table reads one sentence per row; headings and list items are sentences; markup, URLs and citation markers go.
 */
export const toSpokenText = (markdown: string): string => {
  const lines = (markdown || '').replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    // A fenced code block: said once, never spelled out.
    const fence = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fence) {
      const marker = fence[1];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(marker)) i++;
      i++; // the closing fence
      out.push('Code block.');
      continue;
    }
    // A table: a header row, its rule, then rows read as "Header: cell, Header: cell."
    if (line.includes('|') && i + 1 < lines.length && isTableRule(lines[i + 1])) {
      const head = tableCells(line);
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        const cells = tableCells(lines[i]);
        const parts = cells
          .map((cell, c) => (cell ? (head[c] ? `${head[c]}: ${cell}` : cell) : ''))
          .filter(Boolean);
        if (parts.length) out.push(asSentence(parts.join(', ')));
        i++;
      }
      continue;
    }
    i++;
    const t = line.trim();
    if (!t) {
      out.push('');
      continue;
    }
    // Rules and footnote definitions say nothing.
    if (/^([-*_])(\s*\1){2,}$/.test(t) || /^\[\^[^\]]+\]:/.test(t)) continue;
    const heading = /^#{1,6}\s+(.*?)\s*#*$/.exec(t);
    if (heading) {
      out.push(asSentence(inline(heading[1])));
      continue;
    }
    const quote = t.replace(/^(>\s?)+/, '');
    const item = /^(?:[-*+]|\d{1,3}[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/.exec(quote);
    if (item) {
      out.push(asSentence(inline(item[1])));
      continue;
    }
    out.push(inline(quote));
  }
  // Paragraph lines join with spaces; a blank line (a paragraph break) keeps its pause as a sentence end.
  const paragraphs: string[] = [];
  let current: string[] = [];
  for (const piece of out) {
    if (!piece) {
      if (current.length) paragraphs.push(asSentence(current.join(' ')));
      current = [];
    } else current.push(piece);
  }
  if (current.length) paragraphs.push(current.join(' '));
  return paragraphs
    .join(' ')
    .replace(/\s+([.,;:!?])/g, '$1')
    .replace(/\.{2,}(?!\.)/g, '.')
    .replace(/\s{2,}/g, ' ')
    .trim();
};

type SentenceSegmenter = { segment: (text: string) => Iterable<{ segment: string }> };

const sentences = (text: string, lang?: string): string[] => {
  const Seg = (Intl as unknown as { Segmenter?: new (lang?: string, o?: { granularity: 'sentence' }) => SentenceSegmenter }).Segmenter;
  if (typeof Seg === 'function') {
    try {
      return Array.from(new Seg(lang, { granularity: 'sentence' }).segment(text), (s) => s.segment.trim()).filter(Boolean);
    } catch {
      /* an unknown locale: the plain split below */
    }
  }
  return (text.match(/[^.!?。！？]+(?:[.!?。！？]+["'”’)\]]*|$)/g) || [text]).map((s) => s.trim()).filter(Boolean);
};

/** Split one overlong sentence at commas, then at spaces, into pieces of at most `max` characters. */
const splitLong = (sentence: string, max: number): string[] => {
  if (sentence.length <= max) return [sentence];
  const out: string[] = [];
  let rest = sentence;
  while (rest.length > max) {
    const window = rest.slice(0, max + 1);
    let cut = Math.max(window.lastIndexOf(', '), window.lastIndexOf('; '));
    if (cut < max / 3) cut = window.lastIndexOf(' ');
    if (cut <= 0) cut = max;
    out.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) out.push(rest);
  return out;
};

/** The spoken text in pieces of whole sentences, each at most `max` characters (a longer sentence is split). */
export const speechChunks = (text: string, max = 220, lang?: string): string[] => {
  const chunks: string[] = [];
  let current = '';
  for (const s of sentences(text, lang).flatMap((sentence) => splitLong(sentence, max))) {
    if (!current) current = s;
    else if (current.length + 1 + s.length <= max) current = `${current} ${s}`;
    else {
      chunks.push(current);
      current = s;
    }
  }
  if (current) chunks.push(current);
  return chunks;
};

// Scripts that name their language (or a clear default for it).
const SCRIPTS: Array<[RegExp, string]> = [
  [/[぀-ヿ]/g, 'ja'], // kana: Japanese, even with kanji around it
  [/[가-힯ᄀ-ᇿ]/g, 'ko'],
  [/[一-鿿]/g, 'zh'],
  [/[Ѐ-ӿ]/g, 'ru'],
  [/[Ͱ-Ͽ]/g, 'el'],
  [/[֐-׿]/g, 'he'],
  [/[؀-ۿ]/g, 'ar'],
  [/[ऀ-ॿ]/g, 'hi'],
  [/[฀-๿]/g, 'th']
];

// The commonest short words of a few Latin-script languages: enough to tell them apart in a sentence or two. A word
// that several of them use often ('de', 'en', 'la', 'a', 'in', 'is'…) is in each of their lists, so a shared word
// never tips the guess on its own (a short Spanish reply full of 'de' and 'en' used to read as Dutch); the words only
// one of them uses decide.
const STOPWORDS: Record<string, string[]> = {
  en: ['the', 'and', 'is', 'are', 'was', 'of', 'to', 'a', 'an', 'in', 'on', 'at', 'by', 'as', 'do', 'be', 'it', 'you', 'your', 'that', 'this', 'with', 'for', 'from', 'what', 'can', 'have', 'has', 'will', 'not', 'yes', 'if', 'or', 'but', 'so', 'they', 'there', 'would', 'which', 'about', 'just', 'when', 'how', 'we', 'my', 'i', 'me', 'no', 'all', 'here', 'some'],
  es: ['el', 'la', 'los', 'las', 'de', 'del', 'en', 'un', 'una', 'y', 'a', 'al', 'que', 'es', 'por', 'para', 'con', 'como', 'pero', 'muy', 'está', 'puedes', 'puede', 'se', 'no', 'lo', 'le', 'les', 'su', 'mi', 'te', 'me', 'si', 'sí', 'más', 'o', 'hay', 'son', 'esto', 'eso', 'también', 'aquí', 'tu', 'yo'],
  fr: ['le', 'la', 'les', 'de', 'des', 'du', 'un', 'une', 'et', 'est', 'en', 'à', 'a', 'au', 'aux', 'pour', 'dans', 'que', 'qui', 'vous', 'pas', 'avec', 'sur', 'ce', 'cette', 'ces', 'il', 'elle', 'je', 'ne', 'se', 'on', 'nous', 'sont', 'mais', 'plus', 'ou', 'tu', 'son', 'sa', 'ses', 'très', 'aussi', 'voici', 'si'],
  de: ['der', 'die', 'das', 'und', 'ist', 'nicht', 'ein', 'eine', 'einen', 'mit', 'auf', 'für', 'sie', 'ich', 'du', 'den', 'dem', 'zu', 'es', 'in', 'im', 'an', 'von', 'sich', 'auch', 'wir', 'kann', 'wie', 'oder', 'aber', 'wenn', 'noch', 'nur', 'so', 'was', 'da', 'hier', 'sind'],
  pt: ['o', 'os', 'a', 'as', 'de', 'do', 'da', 'dos', 'das', 'em', 'no', 'na', 'um', 'uma', 'e', 'é', 'que', 'não', 'com', 'para', 'por', 'você', 'mais', 'isso', 'muito', 'também', 'são', 'pelo', 'ao', 'se', 'mas', 'seu', 'sua', 'eu', 'ele', 'ela', 'te', 'me', 'como'],
  it: ['il', 'lo', 'la', 'gli', 'le', 'i', 'di', 'del', 'della', 'un', 'una', 'e', 'è', 'a', 'al', 'che', 'per', 'non', 'con', 'sono', 'anche', 'questo', 'molto', 'ma', 'nel', 'in', 'da', 'mi', 'ti', 'ci', 'si', 'se', 'te', 'come', 'più', 'cosa', 'io', 'o'],
  nl: ['de', 'het', 'een', 'en', 'van', 'is', 'niet', 'dat', 'op', 'met', 'voor', 'zijn', 'je', 'ook', 'maar', 'wat', 'te', 'in', 'er', 'was', 'aan', 'die', 'naar', 'om', 'kan', 'als', 'bij', 'ik', 'we', 'hoe', 'dit', 'wel']
};
const STOP_SETS = Object.fromEntries(Object.entries(STOPWORDS).map(([k, v]) => [k, new Set(v)])) as Record<string, Set<string>>;

/** A quick guess at the reply's language from its own words, or null when the text does not make it clear. */
export const guessReplyLang = (text: string): string | null => {
  const sample = (text || '').slice(0, 2000);
  const letters = (sample.match(/\p{L}/gu) || []).length;
  if (!letters) return null;
  let best: [string, number] | null = null;
  for (const [re, lang] of SCRIPTS) {
    const n = (sample.match(re) || []).length;
    if (n && (!best || n > best[1])) best = [lang, n];
  }
  // A script counts when it is a real share of the letters (a stray symbol in an English reply does not).
  if (best && best[1] >= Math.max(2, letters * 0.2)) return best[0];
  const words: string[] = sample.toLowerCase().match(/\p{L}+/gu) ?? [];
  if (words.length < 3) return null;
  const scores: Array<{ lang: string; hits: number }> = Object.entries(STOP_SETS)
    .map(([lang, set]) => ({ lang, hits: words.reduce((n, w) => n + (set.has(w) ? 1 : 0), 0) }))
    .sort((a, b) => b.hits - a.hits);
  const [top, second] = scores;
  // Clear with at least two hits and more than any other language (the shared words count for each language that uses
  // them, so a lead comes from words of its own). A tie stays unsure: the browser's language reads it.
  if (top.hits >= 2 && top.hits > second.hits) return top.lang;
  return null;
};

/** A language tag to compare: case-blind, '_' read as '-' ('en_GB' → 'en-gb'). */
export const langKey = (lang: string): string => lang.replace('_', '-').toLowerCase();
/** Its language without the region or script ('en-GB' → 'en'). */
export const langBase = (lang: string): string => langKey(lang).split('-')[0];
const base = langBase;

/**
 * The language to read a reply in: its own (from its words, in the reader's regional form when the browser lists
 * one), else the browser's language, else the page's, else English. `confident` when the reply's words decided.
 */
export const readAloudLang = (
  text: string,
  navigatorLanguages: readonly string[] = [],
  htmlLang = ''
): { lang: string; confident: boolean } => {
  const guess = guessReplyLang(text);
  const browser = navigatorLanguages.filter((l) => typeof l === 'string' && l.trim());
  if (guess) {
    const regional = browser.find((l) => base(l) === guess);
    return { lang: regional || guess, confident: true };
  }
  if (browser[0]) return { lang: browser[0], confident: false };
  if (htmlLang.trim()) return { lang: htmlLang.trim(), confident: false };
  return { lang: 'en', confident: false };
};

export interface ReadAloudVoice {
  lang: string;
  localService: boolean;
  default?: boolean;
  name?: string;
}

// Apple's novelty voices (macOS and iOS list them as local en-US voices): they sing, bubble, buzz or croak. Fine as a
// joke, wrong for a story or a reply, so they are never picked while the device has any other voice for the language.
// Matched by name without its bracketed language ("Cellos (English (United States))" is Cellos).
const NOVELTY_VOICES = new Set([
  'albert',
  'bad news',
  'bahh',
  'bells',
  'boing',
  'bubbles',
  'cellos',
  'deranged',
  'good news',
  'hysterical',
  'jester',
  'organ',
  'pipe organ',
  'superstar',
  'trinoids',
  'whisper',
  'wobble',
  'zarvox'
]);

/** One of Apple's novelty voices (Bubbles, Cellos, Zarvox…), by name. */
export const isNoveltyVoice = (v: { name?: string }): boolean => NOVELTY_VOICES.has((v.name || '').replace(/\s*\(.*$/, '').trim().toLowerCase());

/**
 * The local voices that speak `lang`, best first: the exact locale, then the same language; in each, the device's
 * default first, then the device's own order. Novelty voices drop out while any other voice speaks the language.
 * Empty when no local voice speaks it (never a cloud voice: the words stay on the device).
 */
export const localVoicesFor = <V extends ReadAloudVoice>(voices: readonly V[], lang: string): V[] => {
  const want = langKey(lang);
  const local = voices.filter((v) => v.localService && v.lang);
  const defaultFirst = (list: V[]) => [...list.filter((v) => v.default), ...list.filter((v) => !v.default)];
  const exact = defaultFirst(local.filter((v) => langKey(v.lang) === want));
  const same = defaultFirst(local.filter((v) => langKey(v.lang) !== want && langBase(v.lang) === langBase(want)));
  const all = [...exact, ...same];
  const plain = all.filter((v) => !isNoveltyVoice(v));
  return plain.length ? plain : all;
};

/**
 * A local voice for `lang`: the exact locale, then the same language (the device's default among them first; never a
 * novelty voice while another speaks it). When the language came from the reply itself and no local voice speaks it,
 * none (the caller explains); otherwise the device's default local voice.
 */
export const pickReadAloudVoice = <V extends ReadAloudVoice>(voices: readonly V[], lang: string, confident: boolean): V | null => {
  const local = voices.filter((v) => v.localService);
  if (!local.length) return null;
  const speaking = localVoicesFor(voices, lang);
  if (speaking.length) return speaking[0];
  if (confident) return null;
  const plain = local.filter((v) => !isNoveltyVoice(v));
  const pool = plain.length ? plain : local;
  return pool.find((v) => v.default) || pool[0];
};

/**
 * What to do when the device has no voice for these words. `name` is the language when it is known (languageName);
 * `what` is what cannot be read: "this reply". "A voice for English", so the sentence is right for every language.
 */
export const installVoiceWords = (name: string | null, what?: string): string =>
  `Install a voice${name ? ` for ${name}` : ''} on this device to listen${what ? ` to ${what}` : ''}.`;

/** "Spanish" for 'es' (in English, the app's language), or null when the browser cannot name it. */
export const languageName = (lang: string): string | null => {
  try {
    const names = new Intl.DisplayNames(['en'], { type: 'language' });
    const name = names.of(base(lang));
    // "und" is a page saying that it does not know its language; browsers call that one "root".
    return name && base(lang) !== 'und' && name.toLowerCase() !== base(lang) ? name : null;
  } catch {
    return null;
  }
};
