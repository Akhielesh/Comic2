// The words of a film or a recording, as WebVTT or SubRip write them down, read into lines with a start and an end. Only
// their words are kept: nothing of the file's own markup reaches the page.

export interface Cue {
  from: number;
  to: number;
  text: string;
}

/** More lines than a day of talking has, and more letters than one of them holds. */
const MOST = 50_000;
const MOST_LETTERS = 2_000;
const ARROW = /^\s*((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})\s*-->\s*((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})/;
const NAMED: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', nbsp: ' ', lrm: '\u200e', rlm: '\u200f', quot: '"', apos: "'" };

const seconds = (stamp: string): number => stamp.replace(',', '.').split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
const plain = (line: string): string =>
  line
    // Somebody's name on a line stays; every other tag goes. A tag is short: what never closes is not looked at to the end
    // of the file again and again.
    .replace(/<v(?:\.[^\s<>]{1,80})?\s{1,20}([^\s<>][^<>]{0,200})>/gi, '$1: ')
    .replace(/<\/?[a-z\d][^<>]{0,300}>|\{\\[^{}]{0,300}\}/gi, '')
    .replace(/&(#\d+|#x[\da-f]+|[a-z]+);/gi, (all, name: string) => {
      if (name[0] !== '#') return NAMED[name.toLowerCase()] ?? all;
      const code = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return code > 31 && code < 0x110000 ? String.fromCodePoint(code) : '';
    })
    .trim();

/** Empty when these are no captions. */
export const readCues = (words: string): Cue[] => {
  const lines = words.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split('\n');
  const cues: Cue[] = [];
  for (let i = 0; i < lines.length && cues.length < MOST; i += 1) {
    const stamp = ARROW.exec(lines[i]);
    if (!stamp) continue;
    const said: string[] = [];
    while (i + 1 < lines.length && lines[i + 1].trim() && !ARROW.test(lines[i + 1])) said.push(plain(lines[(i += 1)]));
    // The next line's number stands right above its times where the blank line between them was forgotten.
    if (i + 1 < lines.length && ARROW.test(lines[i + 1]) && /^\d+$/.test(said[said.length - 1] ?? '')) said.pop();
    const [from, to] = [seconds(stamp[1]), seconds(stamp[2])];
    const all = said.filter(Boolean).join('\n');
    const text = all.length > MOST_LETTERS ? `${all.slice(0, MOST_LETTERS)} …` : all;
    if (text && to > from) cues.push({ from, to, text });
  }
  return cues.sort((a, b) => a.from - b.from || a.to - b.to);
};

/** The line being said at a moment, or the last one before it; -1 before the first. */
export const cueAt = (cues: readonly Cue[], at: number): number => {
  let [low, high] = [0, cues.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (cues[middle].from <= at + 0.01) low = middle + 1;
    else high = middle;
  }
  return low - 1;
};

/** "1:02:09", "4:07". */
export const clock = (at: number): string => {
  const s = Math.max(0, Math.floor(Number.isFinite(at) ? at : 0));
  const [h, m] = [Math.floor(s / 3600), Math.floor(s / 60) % 60];
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`;
};
/** For a voice: "1 hour 2 minutes 9 seconds". */
export const clockWords = (at: number): string => {
  const s = Math.max(0, Math.floor(Number.isFinite(at) ? at : 0));
  const said = (n: number, one: string): string => (n ? `${n} ${one}${n === 1 ? '' : 's'}` : '');
  return [said(Math.floor(s / 3600), 'hour'), said(Math.floor(s / 60) % 60, 'minute'), said(s % 60, 'second')].filter(Boolean).join(' ') || '0 seconds';
};

/** Files beside this one with its name and the ending of captions: "film.vtt", "film.en.srt". */
export const captionsBeside = (path: string, all: readonly string[]): { path: string; name: string }[] => {
  const cut = path.lastIndexOf('/') + 1;
  const stem = path.slice(cut).replace(/\.[^.]+$/, '').toLowerCase();
  const folder = path.slice(0, cut);
  return all.flatMap((other) => {
    if (!other.startsWith(folder)) return [];
    const found = /^(.*?)\.(?:vtt|srt)$/i.exec(other.slice(folder.length));
    if (!found) return [];
    const rest = found[1].toLowerCase();
    if (rest !== stem && !(rest.startsWith(stem) && /^[._ -][\w -]{1,24}$/.test(rest.slice(stem.length)))) return [];
    return [{ path: other, name: found[1].slice(stem.length).replace(/^[._ -]+/, '') || 'Captions' }];
  });
};
