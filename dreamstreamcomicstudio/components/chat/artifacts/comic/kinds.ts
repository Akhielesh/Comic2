// The ways a comic can be told, as New comic offers them (shared/comic/startLines.ts). Kept small here so that a chat
// answer does not bring the comic engine with it; kinds.test.ts holds the two lists together.

export type Kind = 'strip' | 'comic' | 'manga' | 'webtoon' | 'storybook';
export interface KindWords {
  kind: Kind;
  label: string;
  line: string;
  /** Width and height of its page. */
  page: [number, number];
  rtl?: true;
}
export const KINDS: readonly KindWords[] = [
  { kind: 'strip', label: 'Strip', line: 'One row, one joke', page: [4, 1] },
  { kind: 'comic', label: 'Comic', line: 'Panels and balloons', page: [2, 3] },
  { kind: 'manga', label: 'Manga', line: 'Reads right to left', page: [2, 3], rtl: true },
  { kind: 'webtoon', label: 'Webtoon', line: 'One long scroll', page: [9, 16] },
  { kind: 'storybook', label: 'Picture book', line: 'Big pictures, few words', page: [3, 4] }
];
export const LENGTHS: readonly number[] = [1, 4, 6, 8, 12, 24];
export const FEELS: readonly string[] = ['Funny', 'Cozy', 'Exciting', 'Mysterious', 'Spooky', 'Romantic', 'Dramatic', 'Quiet'];

/** The kind the idea's own words name, read as New comic reads them. */
export const kindIn = (format: string | undefined): Kind | null => {
  const f = format ?? '';
  return /\b(?:picture[- ]?book|story[- ]?book)\b/i.test(f) ? 'storybook' : /\bwebtoon\b/i.test(f) ? 'webtoon' : /\bmanga\b/i.test(f) ? 'manga' : /\bstrip\b/i.test(f) ? 'strip' : /\b(?:comic|graphic novel)\b/i.test(f) ? 'comic' : null;
};
export const feelIn = (feel: string | undefined): string | null => FEELS.find((f) => f.toLowerCase() === feel?.trim().toLowerCase()) ?? null;

/** Where the panels of one page stand, in shares of the page: [x, y, width, height]. */
export type Frame = [number, number, number, number];
const row = (y: number, h: number, ...parts: number[]): Frame[] => {
  let x = 0;
  return parts.map((w) => {
    const f: Frame = [x, y, w, h];
    x += w;
    return f;
  });
};
/** How wide each part stands in the card, in sixtieths of a row: as on its page, and a strip in rows that come out even. */
export const widthsFor = (kind: Kind, n: number): number[] => {
  if (kind === 'webtoon') return Array.from({ length: n }, () => 60);
  if (kind === 'strip') return Array.from({ length: n }, (_, i) => (n <= 4 ? 60 / n : n === 5 && i > 2 ? 30 : 20));
  return framesFor(kind, n).map(([, , w]) => Math.round(w * 60));
};
/** A page of `n` parts told this way. Manga starts at the right. */
export const framesFor = (kind: Kind, n: number): Frame[] => {
  const count = Math.max(1, Math.min(6, n));
  const third = 1 / 3;
  const laid: Frame[] =
    kind === 'strip' ? row(0, 1, ...Array.from({ length: Math.min(4, count) }, () => 1 / Math.min(4, count)))
      : kind === 'webtoon' ? Array.from({ length: count }, (_, i): Frame => [0, i / count, 1, 1 / count])
        : count === 1 ? row(0, 1, 1)
          : count === 2 ? [...row(0, 0.5, 1), ...row(0.5, 0.5, 1)]
            : count === 3 ? [...row(0, 0.5, 1), ...row(0.5, 0.5, 0.5, 0.5)]
              : count === 4 ? [...row(0, 0.5, 0.6, 0.4), ...row(0.5, 0.5, 0.4, 0.6)]
                : count === 5 ? [...row(0, third, 0.6, 0.4), ...row(third, third, 1), ...row(2 * third, third, 0.4, 0.6)]
                  : [...row(0, third, 0.6, 0.4), ...row(third, third, 0.5, 0.5), ...row(2 * third, third, 0.4, 0.6)];
  return kind === 'manga' ? laid.map(([x, y, w, h]) => [1 - x - w, y, w, h]) : laid;
};
