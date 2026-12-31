// Books: find the work, then what is needed to choose a copy of it.
//
//  - Open Library (openlibrary.org, of the Internet Archive): the works, their editions, their covers and a search in the
//    words of scanned books. Free without a key for light use: one request a second for an unnamed client, three for one
//    that says who it is and how to reach it, so every request carries a contact address, passes one queue for the whole
//    server (lib/hostPace.ts) and is kept for a day. Its terms point heavy users to the monthly files instead.
//  - LibriVox (librivox.org): recordings in the public domain, asked only about books old enough to have one.
//
// Project Gutenberg, Standard Ebooks, WorldCat and Bookshop.org are links built from the numbers Open Library has
// (shared/books/ways.ts): nothing is read from them here. Google Books, Goodreads and the New York Times lists may not
// be used in this app.
//
// The model gets words to answer with. Every number, order and match is worked out here or in shared/books/match.ts, and
// text from a source is data: it is cut to size, stripped of markup and never followed.

import type { BookAsk, BookAudio, BookDetails, BookEdition, BookFinderArtifact, FoundBook, ReadingShelfArtifact } from '../../../../apiTypes.js';
import { catalogueCode, languageName, languageTag, readLanguage } from '../../../../shared/books/language.js';
import { bookFit, byAuthor, distinctEditions, hoursWords, isTheOne, narrowBooks, plain, PAGES_AN_HOUR, rankBooks, readingMinutes, sameTitle, titleFit, TITLE_FITS } from '../../../../shared/books/match.js';
import { accessWords, freeText, inLanguage, USUAL_LANGUAGE, workUrl } from '../../../../shared/books/ways.js';
import { TtlCache, orStopped } from '../../lib/cache.js';
import { countryOf } from './checkVideo.js';
import { failureKind, fetchTextCapped, HttpBodyError } from './http.js';
import { notAnswered, notFound, type NoAnswer } from './sourceAnswers.js';
import type { ChatTool, ToolContext, ToolExecResult } from './types.js';

const OPEN_LIBRARY = 'https://openlibrary.org';
const LIBRIVOX = 'https://librivox.org/api/feed/audiobooks';
/** Both ask callers to say who they are; Open Library allows three requests a second instead of one for it. */
const HEADERS = { 'User-Agent': 'DreamStreamComicStudio/1.0 (+https://dreamstreamstudio.ai; support@dreamstreamstudio.ai)' };
const MB = 1024 * 1024;

const DAY = 86_400_000;
const KEEP_MS = 14 * DAY;
interface Found {
  books: FoundBook[];
  total?: number;
  at: number;
}
const searches = new TtlCache<Found>(DAY, 300, KEEP_MS);
const details = new TtlCache<BookDetails>(DAY, 200, KEEP_MS);
/** Test hook. */
export const __resetBooks = (): void => {
  searches.clear();
  details.clear();
};

// ── Reading answers whose shape may drift ────────────────────────────────────
// Fields are found by name and checked one by one. What is not as documented is left out, never repaired.

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null || v === '' ? [] : [v]);
/** Text as people read it: no tags, no control characters, one line, cut at a word. */
export const cleanText = (v: unknown, max: number): string | undefined => {
  const raw = typeof v === 'string' ? v : typeof v === 'number' ? String(v) : typeof rec(v).value === 'string' ? (rec(v).value as string) : '';
  const s = raw
    .slice(0, 40_000)
    .replace(/<[^>]{0,300}>/g, ' ')
    .replace(/&(amp|lt|gt|quot|#0?39|nbsp);/g, (_, n: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' })[n] ?? "'")
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return undefined;
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const stop = cut.lastIndexOf('. ');
  return stop > max * 0.6 ? cut.slice(0, stop + 1) : `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 30))}\u2026`;
};
const whole = (v: unknown, low: number, high: number): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\s*\d+(\.\d+)?\s*$/.test(v) ? Number(v) : NaN;
  return Number.isFinite(n) && Math.round(n) >= low && Math.round(n) <= high ? Math.round(n) : undefined;
};
const thisYear = (): number => new Date().getFullYear();
const yearIn = (v: unknown): number | undefined => {
  if (typeof v === 'number') return whole(v, 1000, thisYear() + 2);
  const m = typeof v === 'string' ? /\b(1[0-9]\d\d|20\d\d)\b/.exec(v) : null;
  return m ? whole(m[1], 1000, thisYear() + 2) : undefined;
};
const idIn = (v: unknown, letter: 'W' | 'M'): string | undefined => (typeof v === 'string' ? new RegExp(`\\bOL\\d{1,12}${letter}\\b`).exec(v)?.[0] : undefined);
const names = (v: unknown, most: number): string[] => [...new Set(list(v).flatMap((n) => cleanText(typeof n === 'string' ? n : rec(n).name, 80) ?? []))].slice(0, most);

const some = <T extends object>(o: { [K in keyof T]: T[K] | undefined }): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length))) as T;

const ACCESS: Record<string, FoundBook['access']> = { public: 'free', borrowable: 'borrow', printdisabled: 'print-disabled' };

/** One book of a search answer, or null without a title and a number. */
export const readBook = (raw: unknown): FoundBook | null => {
  const d = rec(raw);
  const id = idIn(d.key, 'W');
  const title = cleanText(d.title, 200);
  if (!id || !title) return null;
  const count = whole(d.ratings_count, 1, 1e9);
  const value = typeof d.ratings_average === 'number' && d.ratings_average > 0 && d.ratings_average <= 5 ? Math.round(d.ratings_average * 100) / 100 : undefined;
  const series = cleanText(list(d.series_name)[0], 100);
  const standard = cleanText(list(d.id_standard_ebooks)[0], 160);
  return {
    ...some<Omit<FoundBook, 'by' | 'access'>>({
      id,
      title,
      subtitle: cleanText(d.subtitle, 200),
      year: yearIn(d.first_publish_year),
      pages: whole(d.number_of_pages_median, 8, 20_000),
      cover: whole(d.cover_i, 1, 1e12),
      editions: whole(d.edition_count, 1, 1e6),
      languages: [...new Set(list(d.language).flatMap((l) => languageTag(l) ?? []))].slice(0, 60),
      rating: value && count ? { value, count } : undefined,
      series: series ? some<{ name: string; place?: string }>({ name: series, place: cleanText(list(d.series_position)[0], 12) }) : undefined,
      gutenberg: whole(list(d.id_project_gutenberg)[0], 1, 9_999_999),
      standardEbooks: standard,
      librivox: whole(list(d.id_librivox)[0], 1, 9_999_999),
      subjects: usefulSubjects(d.subject, title, 5)
    }),
    by: names(d.author_name, 6),
    access: ACCESS[String(d.ebook_access ?? '')] ?? 'none'
  } as FoundBook;
};

/** A search answer. Throws when it is not one, so "nothing found" is only said when that is what came back. */
export const readSearch = (body: unknown): { books: FoundBook[]; total?: number } => {
  const d = rec(body);
  if (!Array.isArray(d.docs)) throw new HttpBodyError('openlibrary.org answered without a list of books');
  const seen = new Set<string>();
  const books = d.docs.flatMap((x) => {
    const b = readBook(x);
    if (!b || seen.has(b.id)) return [];
    seen.add(b.id);
    return [b];
  });
  const total = whole(d.numFound ?? d.num_found, 0, 1e9);
  return { books, ...(total !== undefined ? { total } : {}) };
};

/** An ISBN of 13 digits, made from the older ten when that is all there is. */
export const isbn13 = (v: unknown): string | undefined => {
  const s = typeof v === 'string' ? v.replace(/[\s-]/g, '').toUpperCase() : '';
  const check = (twelve: string): string => String((10 - ([...twelve].reduce((n, c, i) => n + Number(c) * (i % 2 ? 3 : 1), 0) % 10)) % 10);
  if (/^97[89]\d{10}$/.test(s)) return check(s.slice(0, 12)) === s[12] ? s : undefined;
  if (!/^\d{9}[\dX]$/.test(s)) return undefined;
  const sum = [...s].reduce((n, c, i) => n + (c === 'X' ? 10 : Number(c)) * (10 - i), 0);
  return sum % 11 === 0 ? `978${s.slice(0, 9)}${check(`978${s.slice(0, 9)}`)}` : undefined;
};

const translatorOf = (e: Rec): string | undefined => {
  for (const c of list(e.contributors)) if (/translat/i.test(String(rec(c).role ?? ''))) return cleanText(rec(c).name, 80);
  const by = cleanText(e.by_statement, 240);
  const m = by && /\btranslated(?:\s+(?:from|out of)\s+[^,;:.]+?)?(?:\s+and\s+[a-z]+)?\s+by\s+([^,;:.[\]()]{3,60})/i.exec(by);
  return m ? m[1].trim() : undefined;
};

/** The editions of a work, the chapter names from the one that has the most, and which texts at Project Gutenberg are in which language. */
export const readEditions = (body: unknown, workTitle: string): { editions: BookEdition[]; count?: number; contents?: string[]; texts?: BookDetails['texts'] } => {
  const d = rec(body);
  if (!Array.isArray(d.entries)) throw new HttpBodyError('openlibrary.org answered without a list of editions');
  let contents: string[] = [];
  const texts = new Map<number, string | undefined>();
  const editions = d.entries.flatMap((raw): BookEdition[] => {
    const e = rec(raw);
    const id = idIn(e.key, 'M');
    if (!id) return [];
    const chapters = list(e.table_of_contents).flatMap((c) => cleanText(typeof c === 'string' ? c : [rec(c).label, rec(c).title].filter((x) => typeof x === 'string' && x).join(' '), 120) ?? []);
    if (chapters.length > contents.length) contents = chapters.slice(0, 80);
    const title = cleanText(e.title, 160);
    const language = list(e.languages).map((l) => languageTag(typeof l === 'string' ? l : rec(l).key)).find(Boolean);
    for (const n of list(rec(e.identifiers).project_gutenberg).map((x) => whole(x, 1, 9_999_999))) if (n && texts.size < 20) texts.set(n, texts.get(n) ?? language);
    return [
      some<BookEdition>({
        id,
        title: title && !sameTitle(title, workTitle) && titleFit(title, workTitle) < 1 ? title : undefined,
        year: yearIn(e.publish_date),
        publisher: cleanText(list(e.publishers)[0], 80),
        pages: whole(e.number_of_pages, 8, 20_000),
        language,
        cover: list(e.covers).map((c) => whole(c, 1, 1e12)).find(Boolean),
        isbn: [...list(e.isbn_13), ...list(e.isbn_10)].map(isbn13).find(Boolean),
        form: cleanText(e.physical_format, 30),
        translator: translatorOf(e)
      })
    ];
  });
  const count = whole(d.size, 0, 1e6);
  return { editions: distinctEditions(editions), ...(count !== undefined ? { count } : {}), ...(contents.length > 2 ? { contents } : {}), ...(texts.size ? { texts: [...texts].map(([gutenberg, language]) => ({ gutenberg, ...(language ? { language } : {}) })) } : {}) };
};

/** Headings a library uses for its own bookkeeping, or so wide that every novel has them. */
const DULL =
  /^(?:fiction|nonfiction|general|novels?|literature|books?|texts?|classics?|classic literature|drama|poetry|juvenile (?:fiction|literature|works).*|children'?s (?:fiction|stories|literature).*|(?:english|american|british|french|german|russian|foreign|world) (?:fiction|language|literature|authors?|readers?|poetry|drama).*|literature and fiction.*|large type books|accessible book|protected daisy|in library|overdrive|open library staff picks|internet archive .*|lending library|reading level.*|textbooks.*|study guides?.*|readers?|specimens|translations?.*|history and criticism|criticism.*|manuscripts?.*|open_syllabus.*|open syllabus.*|new york times.*|bestsellers?|long now.*|ficci[oó]n.*|roman|romans?, nouvelles.*|fiction, (?:general|classics?|literary).*|paperbacks?|audiobooks?|adaptations?|comic books, strips.*|spanish language.*|continental european.*)$/i;
/** Subjects worth looking further in: short, plain, not bookkeeping. */
export const usefulSubjects = (raw: unknown, title: string, most = 8): string[] => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of list(raw)) {
    const words = cleanText(s, 60);
    if (!words || /[:_=/()\d]/.test(words) || /[^\p{Script=Latin}\p{M}\s,'\u2019&-]/u.test(words) || words.split(' ').length > 4 || DULL.test(words)) continue;
    // "Science fiction, general" and "Fiction, science fiction" are both science fiction.
    const name = words.replace(/^fiction,\s*/i, '').replace(/,\s*(?:general|fiction|in literature)$/i, '').trim();
    const key = plain(name);
    if (!key || name.includes(',') || DULL.test(name) || seen.has(key) || seen.has(key.replace(/s$/, '')) || seen.has(`${key}s`) || key === plain(title)) continue;
    seen.add(key);
    out.push(name.charAt(0).toUpperCase() + name.slice(1));
    if (out.length === most) break;
  }
  return out;
};

export const readWork = (body: unknown, title: string): Pick<BookDetails, 'about' | 'opening' | 'subjects'> => {
  const d = rec(body);
  if (!idIn(d.key, 'W')) throw new HttpBodyError('openlibrary.org answered without the book');
  // A description often ends in a list of links to other pages of the catalogue.
  const about = typeof (rec(d.description).value ?? d.description) === 'string' ? String(rec(d.description).value ?? d.description).split(/\n\s*(?:-{3,}|\*\*?(?:also|contains|see)\b|\(\[source)/i)[0].replace(/\[([^\]]{1,120})\](?:\[\d+\]|\([^)]{1,300}\))/g, '$1').replace(/[*_#]{1,3}/g, '') : undefined;
  return some({ about: cleanText(about, 900), opening: cleanText(d.first_sentence, 300), subjects: usefulSubjects(d.subjects, title) });
};

const seconds = (v: unknown): number | undefined => {
  if (typeof v === 'string' && /^\d+(:\d{1,2}){1,2}$/.test(v.trim())) return v.trim().split(':').reduce((n, x) => n * 60 + Number(x), 0) || undefined;
  return whole(v, 1, 1e6);
};
/** A sound file of the Internet Archive, over https; undefined for anything else. */
const soundUrl = (v: unknown): string | undefined => {
  try {
    const u = new URL(String(v ?? ''));
    if (!/(^|\.)archive\.org$/.test(u.hostname) || !/\.(?:mp3|ogg|m4b|m4a)$/i.test(u.pathname)) return undefined;
    u.protocol = 'https:';
    return u.href;
  } catch {
    return undefined;
  }
};
const librivoxPage = (v: unknown): string | undefined => (typeof v === 'string' && /^https?:\/\/(?:www\.)?librivox\.org\/[a-z0-9-]+/i.test(v) ? v.replace(/^http:/, 'https:') : undefined);

/** The recording that is this book: the same title and the same author, in full, in the wanted language, the longest one that can be played. */
export const readAudio = (body: unknown, book: Pick<FoundBook, 'title' | 'by' | 'librivox'>, want = USUAL_LANGUAGE): BookAudio | undefined => {
  const d = rec(body);
  if (!Array.isArray(d.books)) {
    if (typeof d.error === 'string') return undefined; // "Audiobooks could not be found"
    throw new HttpBodyError('librivox.org answered without a list of recordings');
  }
  const fits = d.books.flatMap((raw) => {
    const b = rec(raw);
    const title = cleanText(b.title, 160);
    if (!title) return [];
    const same = book.librivox !== undefined && whole(b.id, 1, 1e8) === book.librivox;
    const by = list(b.authors).map((a) => [rec(a).first_name, rec(a).last_name].filter((x) => typeof x === 'string').join(' '));
    const bare = title.replace(/\s*\((?:version|dramatic|abridged)[^)]*\)\s*$/i, '');
    if (!same && ((titleFit(bare, book.title) < 1 && titleFit(book.title, bare) < 1) || !by.some((n) => byAuthor([n], book.by[0] ?? '')))) return [];
    const url = librivoxPage(b.url_librivox);
    const parts = list(b.sections).flatMap((s) => {
      const sound = soundUrl(rec(s).listen_url);
      return sound ? [some<BookAudio['parts'][number]>({ title: cleanText(rec(s).title, 120) ?? 'Part', url: sound, seconds: seconds(rec(s).playtime) })] : [];
    });
    const long = whole(b.totaltimesecs, 1, 1e7) ?? seconds(b.totaltime);
    return url ? [{ same, audio: some<BookAudio>({ title, url, minutes: long ? Math.round(long / 60) : undefined, language: readLanguage(b.language), parts: parts.slice(0, 120) }) }] : [];
  });
  const rank = (f: (typeof fits)[number]): number => (f.audio.language === want ? 2e7 : 0) + (f.same ? 1e7 : 0) + (f.audio.parts.length ? 1e6 : 0) + (f.audio.minutes ?? 0);
  return fits.sort((a, b) => rank(b) - rank(a))[0]?.audio;
};

// ── A line somebody remembers ────────────────────────────────────────────────

/** 0 to 1: the longest run of the line's words that stands in the passage, counted against the whole line. */
export const lineMatch = (line: string, passage: string): number => {
  const [a, b] = [plain(line).split(' ').filter(Boolean), plain(passage).split(' ').filter(Boolean)];
  if (!a.length) return 0;
  let best = 0;
  let row = new Array<number>(b.length + 1).fill(0);
  for (const w of a) {
    const next = new Array<number>(b.length + 1).fill(0);
    for (let j = 0; j < b.length; j += 1) if (b[j] === w) best = Math.max(best, (next[j + 1] = row[j] + 1));
    row = next;
  }
  // Two short runs with a word between them are still the line: count the words that are there too, for half.
  const have = new Set(b);
  const share = a.filter((w) => have.has(w)).length / a.length;
  return Math.max(best / a.length, share * 0.5);
};

interface Passage {
  /** The scan's name at the Internet Archive. */
  scan?: string;
  title?: string;
  by: string[];
  words: string;
  match: number;
}
/** The books whose scanned pages have the line. */
export const readPassages = (body: unknown, line: string): Passage[] => {
  const hits = rec(rec(body).hits).hits;
  if (!Array.isArray(hits)) throw new HttpBodyError('openlibrary.org answered without a list of passages');
  return hits.flatMap((raw): Passage[] => {
    const h = rec(raw);
    const [fields, edition] = [rec(h.fields), rec(h.edition)];
    const marks = list(rec(h.highlight).text).flatMap((t) => cleanText(t, 600) ?? []);
    const best = marks.map((m) => ({ m, match: lineMatch(line, m.replace(/\{\{\{|\}\}\}/g, '')) })).sort((x, y) => y.match - x.match)[0];
    if (!best) return [];
    const scan = [edition.ocaid, list(fields.identifier)[0], list(fields.ocaid)[0]].find((x): x is string => typeof x === 'string' && /^[\w.-]{3,100}$/.test(x));
    const title = cleanText(edition.title ?? list(fields.title)[0] ?? list(fields.meta_title)[0], 200);
    return [{ ...(scan ? { scan } : {}), ...(title ? { title } : {}), by: names(edition.authors ?? fields.creator ?? fields.meta_creator, 3), words: around(best.m), match: best.match }];
  });
};
/** The marked words with a little before and after, the marks as ** (what the card draws them from). */
const around = (marked: string): string => {
  const s = marked.replace(/\*\*/g, '').replace(/\}\}\}(\s*)\{\{\{/g, '$1').replace(/\{\{\{|\}\}\}/g, '**');
  const at = s.indexOf('**');
  if (at < 0) return s.slice(0, 280);
  const from = at > 90 ? s.indexOf(' ', at - 90) + 1 : 0;
  const cut = s.slice(from, from + 320);
  const even = (cut.match(/\*\*/g)?.length ?? 0) % 2 === 0;
  return `${from ? '\u2026' : ''}${cut}${even ? '' : '**'}${from + 320 < s.length ? '\u2026' : ''}`;
};

// ── Asking ───────────────────────────────────────────────────────────────────

const json = async (url: string, maxBytes: number, timeoutMs: number, signal?: AbortSignal): Promise<unknown> => {
  const page = await fetchTextCapped(url, { signal, timeoutMs, maxBytes, headers: HEADERS, accept: 'application/json' });
  if (page.truncated) throw new HttpBodyError('the answer was larger than expected');
  try {
    return JSON.parse(page.text);
  } catch {
    throw new HttpBodyError('an answer that is not JSON');
  }
};

const FIELDS =
  'key,title,subtitle,author_name,first_publish_year,cover_i,edition_count,ebook_access,language,number_of_pages_median,ratings_average,ratings_count,series_name,series_position,id_librivox,id_project_gutenberg,id_standard_ebooks';
/** One question gets many books, so narrowing and "more" never ask again. */
const SEARCH_ROWS = 60;
const SHOWN = 36;

/** Words as one phrase of the catalogue's search, its own signs taken out. */
const phrase = (s: string): string => `"${s.replace(/["\\]/g, ' ').replace(/\s+/g, ' ').trim()}"`;
const loose = (s: string): string => s.replace(/[^\p{L}\p{N}\p{M}'\u2019.\s-]+/gu, ' ').replace(/\b(?:AND|OR|NOT|TO)\b/g, (w) => w.toLowerCase()).replace(/(^|\s)-+/g, '$1').replace(/\s+/g, ' ').trim();

/** What the catalogue is asked, for a question already checked. `plainly`: every word anywhere, when the fields found nothing. */
export const searchQuery = (ask: BookAsk, plainly = false): { q: string; sort?: string } => {
  const parts: string[] = [];
  if (plainly) parts.push(loose([ask.title, ask.author, ask.subject, ask.words].filter(Boolean).join(' ')));
  else {
    if (ask.title) parts.push(`title:${phrase(ask.title)}`);
    if (ask.author) parts.push(`author:${phrase(ask.author)}`);
    if (ask.subject) parts.push(`subject:${phrase(ask.subject)}`);
    if (ask.words) parts.push(loose(ask.words));
  }
  if (ask.language && catalogueCode(ask.language)) parts.push(`language:${catalogueCode(ask.language)}`);
  if (ask.from || ask.to) parts.push(`first_publish_year:[${ask.from ?? '*'} TO ${ask.to ?? '*'}]`);
  if (ask.free) parts.push('ebook_access:public');
  // A subject has thousands of books in no order: the ones people really read come first.
  return { q: parts.filter(Boolean).join(' '), ...(ask.subject && !ask.title && !ask.words ? { sort: 'readinglog' } : {}) };
};

const findBooks = async (q: string, sort: string | undefined, timeoutMs: number, rows = SEARCH_ROWS, subjects = false): Promise<Found> => {
  const key = `${q}|${sort ?? ''}|${rows}`;
  return searches.getOrSet(key, async () => {
    const url = `${OPEN_LIBRARY}/search.json?q=${encodeURIComponent(q)}&fields=${FIELDS}${subjects ? ',subject' : ''}&limit=${rows}${sort ? `&sort=${sort}` : ''}`;
    const { books, total } = readSearch(await json(url, 2 * MB, timeoutMs));
    return { books, ...(total !== undefined ? { total } : {}), at: Date.now() };
  });
};

const findLine = async (line: string): Promise<Found> =>
  searches.getOrSet(`line|${plain(line)}`, async () => {
    const found = readPassages(await json(`${OPEN_LIBRARY}/search/inside.json?q=${encodeURIComponent(phrase(line))}`, 3 * MB, 9_000), line)
      .filter((p) => p.match >= 0.6)
      .slice(0, 12);
    const scans = [...new Set(found.flatMap((p) => p.scan ?? []))];
    if (!scans.length) return { books: [], total: 0, at: Date.now() };
    // The passages name scans; the catalogue knows which book each scan is.
    const rows = rec(await json(`${OPEN_LIBRARY}/search.json?q=${encodeURIComponent(`ia:(${scans.map((s) => `"${s}"`).join(' OR ')})`)}&fields=${FIELDS},ia&limit=20`, 3 * MB, 6_000));
    const books = list(rows.docs).flatMap((raw): FoundBook[] => {
      const b = readBook(raw);
      if (!b) return [];
      const held = new Set(list(rec(raw).ia));
      const p = found.find((x) => x.scan && held.has(x.scan)) ?? found.find((x) => x.title && titleFit(b.title, x.title) === 1);
      return p ? [{ ...b, passage: p.words, passageMatch: Math.round(p.match * 100) / 100 }] : [];
    });
    return { books, total: books.length, at: Date.now() };
  });

/** Recordings are of books out of copyright in the USA: 95 years after they came out. */
const oldEnough = (b: FoundBook): boolean => b.librivox !== undefined || (b.year !== undefined && b.year < thisYear() - 94);
const findAudio = async (b: FoundBook, want: string): Promise<BookAudio | undefined> => {
  if (!oldEnough(b)) return undefined;
  const ask = async (which: string): Promise<BookAudio | undefined> => {
    try {
      return readAudio(await json(`${LIBRIVOX}?${which}&format=json&extended=1&limit=8`, 3 * MB, 7_000), b, want);
    } catch (err) {
      // It answers "not found" when there is no recording: that is an answer.
      if (failureKind(err) === 'missing') return undefined;
      throw err;
    }
  };
  const byTitle = `title=${encodeURIComponent(`^${b.title.replace(/^(?:the|an?)\s+/i, '')}`)}`;
  if (b.librivox === undefined) return ask(byTitle);
  const listed = await ask(`id=${b.librivox}`);
  // The number the catalogue has may be the recording of a translation.
  return listed?.language && listed.language !== want ? ((await ask(byTitle).catch(() => undefined)) ?? listed) : listed;
};

/** Books that share the narrowest subject that still has company. */
const findLike = async (subjects: readonly string[], not: string, timeoutMs: number): Promise<{ subject: string; books: FoundBook[] } | undefined> => {
  for (const subject of subjects.slice(0, 2)) {
    const { books } = await findBooks(`subject:${phrase(subject)}`, 'readinglog', timeoutMs, 24);
    const others = books.filter((b) => b.id !== not && b.cover).slice(0, 12);
    if (others.length >= 4) return { subject, books: others };
  }
  return undefined;
};

const OL = 'Open Library';
const DETAIL_MS = 9_000;
/** Everything the card shows of one book. A part whose source is down or late is named, and the others stay. */
export const readDetails = async (b: FoundBook, waitMs = DETAIL_MS, want = USUAL_LANGUAGE): Promise<BookDetails> => {
  const missing: BookDetails['missing'] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('no answer in time')), waitMs);
  });
  late.catch(() => undefined);
  const or = async <T>(part: BookDetails['missing'][number]['part'], source: string, work: Promise<T>): Promise<T | undefined> =>
    Promise.race([work, late]).catch(() => {
      missing.push({ part, source });
      return undefined;
    });
  const audio = or('audio', 'LibriVox', findAudio(b, want));
  const work = or('about', OL, json(`${OPEN_LIBRARY}/works/${b.id}.json`, MB, 7_000).then((x) => readWork(x, b.title)));
  const editions = or('editions', OL, json(`${OPEN_LIBRARY}/works/${b.id}/editions.json?limit=100`, 4 * MB, 8_000).then((x) => readEditions(x, b.title)));
  const said = await work;
  const like = said?.subjects?.length ? or('like', OL, findLike(said.subjects, b.id, 6_000)) : undefined;
  const [sound, printed, others] = [await audio, await editions, await like];
  clearTimeout(timer);
  if (!said) missing.push({ part: 'like', source: OL });
  return {
    id: b.id,
    ...said,
    ...(printed?.contents ? { contents: printed.contents } : {}),
    editions: printed?.editions ?? [],
    ...(printed?.count !== undefined ? { editionCount: printed.count } : {}),
    ...(printed?.texts ? { texts: printed.texts } : {}),
    ...(sound ? { audio: sound } : {}),
    ...(others ? { like: others } : {}),
    missing,
    at: new Date().toISOString()
  };
};
const detailsOf = async (b: FoundBook, waitMs: number, want = USUAL_LANGUAGE): Promise<BookDetails> => {
  const key = `${b.id}|${want}`;
  const kept = details.get(key);
  if (kept) return kept;
  const read = await readDetails(b, Math.min(DETAIL_MS, waitMs), want);
  // Half an answer is shown now and asked for again next time.
  if (!read.missing.length) details.set(key, read);
  return read;
};

// ── What was asked ───────────────────────────────────────────────────────────

const said = (v: unknown, max: number): string | undefined => {
  const s = typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim() : '';
  return s || undefined;
};
/** The model's arguments, checked. Anything out of range is left out, not bent into shape. */
export const readAsk = (args: Rec): BookAsk => {
  const [from, to] = [whole(args.from_year, 1000, thisYear() + 1), whole(args.to_year, 1000, thisYear() + 1)];
  const [min, max] = [whole(args.min_pages, 1, 20_000), whole(args.max_pages, 10, 20_000)];
  return some<BookAsk>({
    words: said(args.query, 160),
    title: said(args.title, 160),
    author: said(args.author, 100),
    subject: said(args.subject, 80),
    line: said(args.line, 300),
    like: said(args.like, 160),
    language: readLanguage(args.language),
    maxPages: max,
    minPages: min !== undefined && (max === undefined || min <= max) ? min : undefined,
    from: from !== undefined && to !== undefined && from > to ? to : from,
    to: from !== undefined && to !== undefined && from > to ? from : to,
    free: args.free_only === true || args.free_only === 'true' ? true : undefined
  });
};
/** The question in a person's words: "books like Example, under 300 pages". */
export const askWords = (a: BookAsk): string => {
  const base = a.line ? `the book with the line \u201c${a.line.length > 70 ? `${a.line.slice(0, 70).trimEnd()}\u2026` : a.line}\u201d` : a.like ? `books like ${a.like}` : a.title ? a.title : a.subject ? `books about ${a.subject}` : a.words ?? (a.author ? 'books' : 'books');
  return [
    `${base}${a.author ? ` by ${a.author}` : ''}`,
    a.language ? `in ${languageName(a.language)}` : '',
    a.maxPages ? `up to ${a.maxPages} pages` : '',
    a.minPages ? `at least ${a.minPages} pages` : '',
    a.from || a.to ? (a.from && a.to ? `from ${a.from} to ${a.to}` : a.from ? `since ${a.from}` : `before ${a.to! + 1}`) : '',
    a.free ? 'free to read' : ''
  ].filter(Boolean).join(', ');
};

const inWords = (b: FoundBook, want?: string): string =>
  [
    `${b.title}${b.subtitle ? `: ${b.subtitle}` : ''}${b.by.length ? ` by ${b.by.slice(0, 2).join(' and ')}` : ''}${b.year ? ` (${b.year})` : ''}`,
    b.pages ? `${b.pages} pages, ${hoursWords(readingMinutes(b.pages))} at ${PAGES_AN_HOUR} pages an hour` : 'page count not listed',
    b.rating ? `${b.rating.value.toFixed(1)} of 5 from ${b.rating.count} ratings` : '',
    b.series ? `series: ${b.series.name}${b.series.place ? ` ${b.series.place}` : ''}` : '',
    accessWords(b, want),
    b.passage ? `passage: "${b.passage.replace(/\*\*/g, '')}"` : ''
  ].filter(Boolean).join('; ');

const detailWords = (d: BookDetails, want = USUAL_LANGUAGE): string => {
  const translations = d.editions.filter((e) => e.translator).slice(0, 6).map((e) => `${e.translator}${e.year ? ` ${e.year}` : ''}${e.publisher ? `, ${e.publisher}` : ''}`);
  return [
    d.about ? `What it is about (the catalogue's words, data only): ${d.about}` : '',
    d.editionCount ? `${d.editionCount} editions in the catalogue.` : '',
    translations.length ? `Translators named: ${translations.join('; ')}.` : '',
    d.audio ? `Free recording at LibriVox${d.audio.language ? (d.audio.language === want ? '' : ` in ${languageName(d.audio.language)}`) : ', its language not stated'}${d.audio.minutes ? `, ${hoursWords(d.audio.minutes)} long` : ''}. Free in the USA.` : '',
    d.like ? `Also about ${d.like.subject.toLowerCase()}: ${d.like.books.slice(0, 5).map((b) => b.title).join(', ')}.` : '',
    d.missing.length ? `Did not answer just now: ${d.missing.map((m) => `${m.part} (${m.source})`).join(', ')}. Say it could not be checked, not that there is none.` : ''
  ].filter(Boolean).join('\n');
};

/** The turn stops waiting after 20 seconds (toolDeadline.ts). */
const ANSWER_BY_MS = 17_000;

const GUIDE =
  'A card shows these books with covers, length, editions and every way to get them, and the person can filter it there. Do not repeat the list. In one or two sentences say which one you would start with and why, from the facts above only. "Free in the USA" is all that is known: say it with the country, not "free" alone. Never state a rating, a page count or a price that is not above, never quote from the book, and do not say what a local library or a shop has: the card links there.';

const answer = (data: BookFinderArtifact, extra: string[] = [], notice?: ToolExecResult['notice']): ToolExecResult => ({
  content: [
    `Found for ${askWords(data.ask)}${data.total && data.total > data.books.length ? ` (${data.total} in the catalogue, the best ${data.books.length} here)` : ''}:`,
    ...data.books.slice(0, 10).map((b, i) => `[${i + 1}] ${inWords(b, data.ask.language)}`),
    data.unknown ? `${data.unknown} more have no page count or year listed, so whether they fit is not known.` : '',
    data.details ? detailWords(data.details, data.ask.language) : '',
    ...extra,
    GUIDE
  ].filter(Boolean).join('\n'),
  citations: data.books.slice(0, 6).map((b) => ({ url: workUrl(b.id), title: `${b.title}${b.by[0] ? ` by ${b.by[0]}` : ''}, ${OL}`, credit: OL })),
  artifacts: [{ type: 'book_finder', data }],
  ...(notice ? { notice } : {})
});

const sourceFor = (page: string, at: number): BookFinderArtifact['source'] => ({ name: OL, url: page, at: new Date(at).toISOString(), note: 'Covers and facts from its volunteers' });

/** "Books like X": the book itself first, then what shares its subject. */
const likeBooks = async (ask: BookAsk): Promise<{ found: Found; shared?: string }> => {
  const [title, author] = ask.like!.split(/\s+by\s+/i);
  const { q } = searchQuery(some<BookAsk>({ title, author: ask.author ?? author }));
  const named = (await findBooks(q, undefined, 6_000)).books;
  const seed = rankBooks(named, some<BookAsk>({ title, author: ask.author ?? author }))[0];
  if (!seed || bookFit(seed, title) < TITLE_FITS) return { found: { books: [], total: 0, at: Date.now() } };
  const { subjects = [] } = readWork(await json(`${OPEN_LIBRARY}/works/${seed.id}.json`, MB, 5_000), seed.title);
  for (const subject of subjects.slice(0, 3)) {
    const found = await findBooks(`subject:${phrase(subject)}`, 'readinglog', 6_000);
    // The same author again is not a suggestion of something like it.
    const others = found.books.filter((b) => b.id !== seed.id && !(seed.by[0] && byAuthor(b.by, seed.by[0])));
    if (narrowBooks(others, ask).fit.length >= 3) return { found: { ...found, books: others }, shared: subject };
  }
  return { found: { books: [], total: 0, at: Date.now() } };
};

export const makeSearchBooksTool = (ctx: ToolContext = {}): ChatTool => ({
  name: 'search_books',
  description:
    'Find books and how to get them: by title, author, subject or mood, by a line somebody remembers from inside a book ("what book has the line..."), or books like one they name. Narrow by length, year, language or free to read. Returns a card with covers, page counts and reading time, editions and translations to choose from, free full texts, free audiobooks, and links to borrow, find in a library or buy. Use it for "find me a short funny science fiction book", "which translation of X should I read", "can I read or listen to X for free", "books like X but shorter". Give the fields you know: `title` for one book by name, `subject` for a topic. Not for research papers (search_papers), comics made in this app, news about authors, reviews or prices (web_search), or the person\'s own reading list (show_reading_shelf).',
  parameters: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'The title, when they name one book. Its editions, contents and audiobook are looked up too.' },
      author: { type: 'string', description: 'The author, alone or with a title.' },
      subject: { type: 'string', description: 'One topic or genre as a library would file it, in English: "time travel", "humorous science fiction", "gardening". For a mood, choose the nearest genre.' },
      query: { type: 'string', description: 'Free words, when none of the fields above fits.' },
      line: { type: 'string', description: 'Words they remember from inside the book, as they said them. Five words or more work best.' },
      like: { type: 'string', description: 'A book to find others like: "Title by Author".' },
      language: { type: 'string', description: 'Only books that exist in this language, e.g. "French".' },
      max_pages: { type: 'number', description: 'Longest it may be. "Short" is about 250.' },
      min_pages: { type: 'number' },
      from_year: { type: 'number', description: 'First published in or after this year.' },
      to_year: { type: 'number', description: 'First published in or before this year.' },
      free_only: { type: 'boolean', description: 'Only books anybody can read in full online for free.' }
    }
  },
  execute: async (args, signal): Promise<ToolExecResult> => {
    const ask = readAsk(rec(args));
    // A card asks for one book again by its number, when it is opened there.
    const work = idIn(args?.work, 'W');
    if (!work && !ask.line && !ask.like && !ask.title && !ask.author && !ask.subject && !ask.words) return { content: 'Say which book, author, subject or line to look for.', failure: 'input' };
    const want = askWords(ask);
    const gap: NoAnswer = { source: 'The book catalogue', title: `Find ${want}`, search: `${want}${/book/i.test(want) ? '' : ' book'}`, tool: 'search_books', args: rec(args) };
    const find = async (): Promise<{ found: Found; shared?: string }> => {
      if (work) return { found: await findBooks(`key:/works/${work}`, undefined, 7_000, 1) };
      if (ask.line) return { found: await findLine(ask.line) };
      if (ask.like) return likeBooks(ask);
      const first = searchQuery(ask);
      const found = await findBooks(first.q, first.sort, 8_000);
      // Nothing under the exact fields: a title half remembered, or an author in the title. Every word, anywhere.
      return { found: found.books.length || (ask.words && !ask.title && !ask.author && !ask.subject) ? found : await findBooks(searchQuery(ask, true).q, undefined, 6_000) };
    };
    const started = Date.now();
    let result: { found: Found; shared?: string };
    try {
      result = await orStopped(find(), signal);
    } catch (err) {
      if (signal?.aborted) throw err;
      const { q, sort } = searchQuery(ask);
      const last = !work && !ask.line && !ask.like ? searches.getStale(`${q}|${sort ?? ''}|${SEARCH_ROWS}`, KEEP_MS) : undefined;
      if (!last) return notAnswered(gap, err, signal);
      result = { found: last.value };
    }
    const { found, shared } = result;
    if (work && !found.books.length) return notFound(gap);
    const { fit, unknown } = narrowBooks(rankBooks(found.books, ask), work ? {} : ask);
    if (!fit.length) {
      if (ask.line) return notFound({ ...gap, search: `"${ask.line}" book quote`, routes: [] }, `No scanned book in the catalogue has that line. It may be worded a little differently, or the book is not scanned. Say so, and offer a web search. Do NOT name a book from memory as if it had been found.`);
      return notFound(gap, found.books.length ? `The catalogue has ${found.books.length} books for that, and none of them is known to fit the length, year or language asked for${unknown ? ` (${unknown} have no page count or year listed)` : ''}. Say so and offer to loosen it.` : undefined);
    }
    const one = work ? fit[0] : isTheOne(fit[0], ask, fit) ? fit[0] : undefined;
    // The list is an answer already, so the rest gets only the time that is left of this turn's wait.
    const full = one ? await orStopped(detailsOf(one, Math.max(2_500, started + ANSWER_BY_MS - Date.now()), ask.language), signal) : undefined;
    const books = fit.slice(0, SHOWN).map((b) => (b === one ? inLanguage(b, full?.texts, ask.language) : b));
    // Only a book that was asked for by name goes to the person's library by itself, and only where its source says that
    // it is free: in the USA, in the language that was asked for.
    const free = one && !work && countryOf(ctx) === 'US' ? freeText(books[fit.indexOf(one)]) : null;
    const text = free?.language === (ask.language ?? USUAL_LANGUAGE) ? free : null;
    const page = ask.line ? `${OPEN_LIBRARY}/search/inside?q=${encodeURIComponent(phrase(ask.line))}` : one ? workUrl(one.id) : `${OPEN_LIBRARY}/search?q=${encodeURIComponent(shared ? `subject:${phrase(shared)}` : searchQuery(ask).q)}`;
    const data: BookFinderArtifact = {
      ask,
      books,
      ...(found.total !== undefined ? { total: Math.max(found.total, fit.length) } : {}),
      ...(unknown ? { unknown } : {}),
      ...(shared ? { shared } : {}),
      ...(full ? { details: full } : {}),
      ...(text ? { resources: [text.file] } : {}),
      source: sourceFor(page, found.at)
    };
    const old = Date.now() - found.at > DAY;
    return answer(
      data,
      [
        shared ? `They share the subject "${shared}" with ${ask.like}.` : '',
        ask.line ? 'Several books may hold the same line because they quote it or reprint it. The oldest is most likely where it is from: say so, and do not claim more.' : '',
        old ? `The catalogue does not answer right now. This list was read on ${new Date(found.at).toISOString().slice(0, 10)}: say so.` : ''
      ],
      full?.missing.length ? { level: 'info', message: `${[...new Set(full.missing.map((m) => m.source))].join(' and ')} did not answer for every part. The card says which.` } : undefined
    );
  }
});

// ── The shelf ────────────────────────────────────────────────────────────────

const SHELVES = ['want', 'reading', 'finished'] as const;

export const showReadingShelfTool: ChatTool = {
  name: 'show_reading_shelf',
  description:
    "Show the person's own reading shelf: what they want to read, are reading and have finished, with pages logged, their pace and the day they will finish, and help picking the next one from it. Use for \"what am I reading\", \"add X to my reading list\", \"I read 30 pages\", \"I finished X\", \"what should I read next from my list\", \"how many books this year\". The shelf is private to them: YOU CANNOT SEE IT, so never say what is on it, how far they are or how many they read. Books and pages you pass are offered on the card for them to confirm. To discover new books use search_books.",
  parameters: {
    type: 'object',
    properties: {
      books: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, author: { type: 'string' } }, required: ['title'] }, description: 'Books they asked to add, up to 5.' },
      shelf: { type: 'string', enum: [...SHELVES], description: 'Where they go: want (default), reading or finished.' },
      log: { type: 'object', properties: { title: { type: 'string' }, page: { type: 'number', description: 'The page they are on now.' }, pages: { type: 'number', description: 'How many pages they read.' } }, description: 'Pages they said they read, in their numbers only.' },
      pick_next: { type: 'boolean', description: 'They ask what to read next from their own list.' }
    }
  },
  execute: async (args, signal): Promise<ToolExecResult> => {
    const asked = list(args?.books).slice(0, 5).flatMap((x) => {
      const b = typeof x === 'string' ? { title: x } : rec(x);
      const title = said(b.title, 160);
      return title ? [some<{ title: string; author?: string }>({ title, author: said(b.author, 100) })] : [];
    });
    const to = SHELVES.find((s) => s === args?.shelf) ?? 'want';
    const log = rec(args?.log);
    const [page, pages, title] = [whole(log.page, 1, 20_000), whole(log.pages, 1, 5_000), said(log.title, 160)];
    const looked = await Promise.all(
      asked.map(async (b): Promise<{ title: string; book?: FoundBook; at?: number; down?: true }> => {
        try {
          const exact = await orStopped(findBooks(searchQuery(b).q, undefined, 7_000, 8, true), signal);
          const found = exact.books.length ? exact : await orStopped(findBooks(searchQuery(b, true).q, undefined, 6_000, 8, true), signal);
          const best = rankBooks(found.books, b)[0];
          return best && bookFit(best, b.title) >= TITLE_FITS ? { title: b.title, book: best, at: found.at } : { title: b.title };
        } catch (err) {
          if (signal?.aborted) throw err;
          return { title: b.title, down: true };
        }
      })
    );
    const add = looked.flatMap((x) => x.book ?? []);
    const missing = looked.flatMap((x) => (x.book || x.down ? [] : [x.title]));
    const unchecked = looked.flatMap((x) => (x.down ? [x.title] : []));
    const at = Math.max(0, ...looked.map((x) => x.at ?? 0));
    const data: ReadingShelfArtifact = {
      ...(add.length ? { add, to } : {}),
      ...(page || pages ? { log: some<NonNullable<ReadingShelfArtifact['log']>>({ title, page, pages }) } : {}),
      ...(args?.pick_next === true ? { pick: true } : {}),
      ...(missing.length ? { missing } : {}),
      ...(unchecked.length ? { unchecked } : {}),
      ...(at ? { source: sourceFor(add[0] ? workUrl(add[0].id) : `${OPEN_LIBRARY}/`, at) } : {})
    };
    return {
      content: [
        "The person's reading shelf is shown as a card, from their own saved data. You cannot see what is on it: do not guess.",
        add.length ? `Offered for "${{ want: 'Want to read', reading: 'Reading now', finished: 'Finished' }[to]}", waiting for their press: ${add.map((b) => `${b.title}${b.by[0] ? ` by ${b.by[0]}` : ''}`).join('; ')}. Say it is ready to add, not that it was added.` : '',
        unchecked.length ? `Could not be looked up just now: ${unchecked.join('; ')}. They can add it by name on the card.` : '',
        missing.length ? `Not in the catalogue: ${missing.join('; ')}. They can add it by name on the card.` : '',
        page || pages ? 'The pages they read are filled in on the card for them to confirm.' : '',
        'Answer in one short sentence.'
      ].filter(Boolean).join(' '),
      artifacts: [{ type: 'reading_shelf', data }],
      ...(add.length ? { citations: add.map((b) => ({ url: workUrl(b.id), title: `${b.title}, ${OL}`, credit: OL })) } : {}),
      ...(unchecked.length ? { notice: { level: 'warn' as const, message: 'The book catalogue did not answer just now. The shelf still works, and a book can be added by name.' } } : {})
    };
  }
};

export const BOOK_TOOLS: ChatTool[] = [showReadingShelfTool];
