// What can be said about a video from what its page states: how long it is, the chapters its maker listed, what it is
// about, and which chapter answers a question. The server reads these when it searches and the card reads them again for
// older chats, so both say the same. Nothing here guesses: no chapters listed means none, and a moment is only named
// when the maker's own chapter title holds the words that were asked for.

/** One chapter: the second it starts at, and its title as the maker wrote it. */
export interface VideoChapterMark {
  at: number;
  title: string;
}

export const MAX_CHAPTERS = 60;
export const MAX_ABOUT = 700;

const CLOCK = /^(?:(\d{1,3}):)?(\d{1,3}):([0-5]\d)$/;
const ISO = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)(?:\.\d+)?S)?)?$/;

/** "12:34", "1:02:03" or "PT1H2M3S" in seconds. Undefined for anything else, and for a length of nothing. */
export const secondsOf = (length: unknown): number | undefined => {
  if (typeof length === 'number') return Number.isFinite(length) && length > 0 ? Math.round(length) : undefined;
  if (typeof length !== 'string') return undefined;
  const text = length.trim();
  const clock = CLOCK.exec(text);
  const iso = clock ? null : ISO.exec(text);
  const total = clock
    ? Number(clock[1] || 0) * 3600 + Number(clock[2]) * 60 + Number(clock[3])
    : iso
      ? Number(iso[1] || 0) * 86_400 + Number(iso[2] || 0) * 3600 + Number(iso[3] || 0) * 60 + Number(iso[4] || 0)
      : 0;
  return total > 0 ? total : undefined;
};

/** A point in a video or its whole length on a clock: 4:05, 1:02:03. */
export const playClock = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds));
  const two = (n: number) => String(n).padStart(2, '0');
  const hours = Math.floor(s / 3600);
  return hours ? `${hours}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
};

/** A length in words: "45 sec", "12 min", "1 h 5 min". */
export const lengthWords = (seconds: number): string => {
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))} sec`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ''}`;
};

const STAMP = /(?<![\d:.])((?:\d{1,2}:)?\d{1,3}:[0-5]\d)(?![\d:])/g;
const LINK = /(?:https?:\/\/|www\.)\S+/gi;
/** Dashes, dots, brackets and list marks left at the ends of a title once its time is taken out. */
const EDGES = /^[\s\-–—:|•·.,>)\]}*#]+|[\s\-–—:|•·,<([{*]+$/g;

const titleOf = (raw: string): string => raw.replace(STAMP, ' ').replace(/[([{]\s*[)\]}]/g, ' ').replace(LINK, ' ').replace(/\s+/g, ' ').replace(EDGES, '').slice(0, 120).trim();

/** The first list that starts at 0:00 and only goes forward; three marks at least, as the player itself asks. */
const firstRun = (marks: VideoChapterMark[], length?: number): VideoChapterMark[] => {
  const start = marks.findIndex((m) => m.at === 0);
  if (start < 0) return [];
  const run = [marks[start]];
  for (const mark of marks.slice(start + 1)) {
    if (mark.at <= run[run.length - 1].at || (length && mark.at >= length)) break;
    run.push(mark);
  }
  return run.length >= 3 ? run.slice(0, MAX_CHAPTERS) : [];
};

/** The chapters a maker listed in the description: one to a line, or run together when the source dropped the lines. */
export const chaptersIn = (description: unknown, length?: number): VideoChapterMark[] => {
  if (typeof description !== 'string' || !description) return [];
  const byLine = description.split(/\r?\n/).flatMap((line) => {
    const stamp = line.match(STAMP)?.[0];
    const title = stamp ? titleOf(line) : '';
    return stamp && title ? [{ at: secondsOf(stamp) ?? 0, title }] : [];
  });
  const lined = firstRun(byLine, length);
  if (lined.length) return lined;
  const stamps = [...description.matchAll(STAMP)];
  return firstRun(
    stamps.flatMap((m, i) => {
      const title = titleOf(description.slice(m.index + m[0].length, stamps[i + 1]?.index).split(/\r?\n/)[0]);
      return title && title.length <= 100 ? [{ at: secondsOf(m[0]) ?? 0, title }] : [];
    }),
    length
  );
};

/** Lines that ask, sell or link rather than say what the video is about. */
const ASIDE = /subscribe|follow (?:me|us)|affiliate|sponsor|patreon|instagram|tiktok|facebook|twitter|discord|merch\b|promo code|discount|coupon|% off|business inquir|copyright|all rights reserved|#\w+\s+#\w+/i;

/** What the maker says the video is about: the description without its chapter list, links, tags and asides. */
export const aboutIn = (description: unknown, max = MAX_ABOUT): string | undefined => {
  if (typeof description !== 'string') return undefined;
  const listed = chaptersIn(description).length > 0;
  const kept: string[] = [];
  for (const raw of description.split(/\r?\n/)) {
    const stamp = listed ? raw.search(STAMP) : -1;
    const line = (stamp >= 0 ? raw.slice(0, stamp) : raw).trim();
    if (/(?:https?:\/\/|www\.)/i.test(line) || ASIDE.test(line) || /^[#@]/.test(line)) continue;
    const clean = line.replace(/\s+/g, ' ').trim();
    // A line that only names what follows ("Chapters:") says nothing once that has moved elsewhere.
    if (!/[\p{L}\p{N}]/u.test(clean) || /^[^.!?]{0,40}:$/.test(clean)) continue;
    kept.push(clean);
  }
  const text = kept.join('\n').trim();
  if (text.length < 20) return undefined;
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const sentence = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('.\n'), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
  return sentence > max * 0.5 ? cut.slice(0, sentence + 1) : `${cut.slice(0, cut.lastIndexOf(' ') > 0 ? cut.lastIndexOf(' ') : max).trimEnd()}…`;
};

/** Words that carry no subject of their own, so matching them says nothing. */
const FILLER = new Set(
  ('a an and are as at be best by can do does for from get good guide help how i in intro is it its learn make me my new of on one or our out part show step steps that the their them there these this tips to tutorial up use using video videos vs was watch way what when where which who why will with without you your').split(' ')
);

/** The words of a phrase that name something, lower case, without accents or plural endings. */
export const subjectWords = (text: string): string[] => {
  const seen = new Set<string>();
  for (const word of (text || '').normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []) {
    if (FILLER.has(word) || (word.length < 3 && !/\d|[^\u0000-\u024f]/.test(word))) continue;
    seen.add(word.length > 4 ? word.replace(/(?:ies|es|s)$/, '') : word);
  }
  return [...seen];
};

/** "sharpen" is in "sharpening"; "art" is not in "start". */
const sameWord = (a: string, b: string): boolean => a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)));

export interface VideoMoment extends VideoChapterMark {
  /** How many of the words that were asked for its title holds. */
  words: number;
}

/**
 * The one chapter whose title holds what was asked, or null. Words the video's own title already holds say what the
 * whole video is about, not where in it: they count half, and never on their own. Two chapters that match equally well
 * are no answer.
 */
export const momentFor = (question: string, chapters: readonly VideoChapterMark[] | undefined, videoTitle = ''): VideoMoment | null => {
  const asked = subjectWords(question);
  if (!asked.length || !chapters || chapters.length < 3) return null;
  const whole = subjectWords(videoTitle);
  const scored = chapters.map((chapter) => {
    const words = subjectWords(chapter.title);
    const hits = asked.filter((word) => words.some((w) => sameWord(word, w)));
    const own = hits.filter((word) => !whole.some((w) => sameWord(word, w))).length;
    return { chapter, words: hits.length, score: own ? own + (hits.length - own) / 2 : 0 };
  });
  const best = scored.reduce((a, b) => (b.score > a.score ? b : a));
  if (best.score < 1 || scored.filter((s) => s.score === best.score).length > 1) return null;
  return { ...best.chapter, words: best.words };
};

/** Whether a video plays for the person, as far as its site says. */
export type VideoState = 'plays' | 'elsewhere' | 'age' | 'region' | 'closed' | 'gone';

/** Said in place of the play button, so nobody finds out by pressing it. Null when it plays or was not checked. */
export const stateWords = (state: VideoState | undefined, site = 'YouTube'): string | null => {
  switch (state) {
    case 'elsewhere': return `Its maker lets it play only on ${site}`;
    case 'age': return `It has an age limit, so it plays only on ${site} after signing in`;
    case 'region': return 'It is not shown in your country';
    case 'closed': return `It is private, or plays only on ${site}`;
    case 'gone': return `${site} has taken it down or made it private`;
    default: return null;
  }
};
