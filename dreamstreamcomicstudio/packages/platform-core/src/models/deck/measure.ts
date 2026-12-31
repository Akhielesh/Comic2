/**
 * How wide words are in the faces the looks use, so the layout can fit text before anyone draws it.
 *
 * The widths are the advance widths of the font files the app ships (latin subsets, per 1000 of the font size, two
 * base-36 digits each: U+0020 to U+007E, then the signs in `MORE`). An accented letter is as wide as its base letter;
 * a letter of a script those files do not cover is measured by its class, on the wide side, because the reader's own
 * font draws it. A program that has none of these faces sets the words in its own, which is nearly always narrower.
 */

/** The faces of the looks; `weight` is one the app ships. */
export type FaceId = 'grotesk' | 'plex' | 'fredoka' | 'atkinson' | 'dela' | 'ultra';

/** The name a font menu, a CSS rule and a presentation file call it by. */
export const FACE_NAMES: Record<FaceId, string> = {
  grotesk: 'Space Grotesk',
  plex: 'IBM Plex Sans',
  fredoka: 'Fredoka',
  atkinson: 'Atkinson Hyperlegible',
  dela: 'Dela Gothic One',
  ultra: 'Ultra',
};

interface FaceMetrics {
  up: number;
  down: number;
  ascii: string;
  more: string;
}

const MORE = '\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026\u20ac\u2212\u00d7\u00b7\u00b0\u00a3\u00df\u00e6\u00f8';

const METRICS: Record<string, FaceMetrics> = {
  'grotesk-500': { up: 984, down: 292, ascii: '737od2hkgxl9gm7lataneqh87lcb7oajhxc3gmguhignh3fjgzh37o7oh8h8h8g3schkifhvihfjexidi872gqh6f4oaijipgriphkgxgcilh7onhth5g19naj9nh8h880g1htgghtg8c7hsh37476fb74nth3h3hthtarelcqh2f4m0ghh2efch6xchh8', more: 'gjoz7l7ld2d2akkjiwh8h85nashlhrozh3' },
  'grotesk-700': { up: 984, down: 292, ascii: '728aeahogul2gf86b2auf0h886c08aasi0ckgigwhogoh6fegoh68a8ah8h8h8g2s6hmighwiifeeuiei87cgyhef2oiimisgsishkgugcioh6oyhwhcg09yas9yh8h888g2hqgahqg1c4hqh47e7gfo7enqh4h0hqhqb0ekcoh4f8lsggh4eecy76cyh8', more: 'g8oo8686eaeab4m6iuh8h862ayhqi3oah0' },
  'plex-400': { up: 1025, down: 275, ascii: '6k7wbnjtgmprja6q9b9bcigo7kb37kangogogogogogogogogogo8484gogogod9orhti5h9ing7fjjbjnb4e6hmdxmkjnjogujohsg5fwiugxorh1ghg48tan8tgofpgoeug4dzg4f990eofs6y6yen7ko9fsfkg4g4a7dj9rfsdolce3dvcw9j8q9jgo', more: 'gclo7l7ld7d6b0mbhdgogo92d0gjhso0fs' },
  'plex-600': { up: 1025, down: 275, ascii: '6k8ld3i8goqojt789d9dfggo8bb68bc5gogogogogogogogogogo8v8vgogogodpozioifhuj5gog1jsjzbrf5iuehmpjzjshtjsiggzg4j5hqqdi7hkgn95c595gofjgofjgoe9gofi9qf5gc7n7nfm86oogcfngogoaxdvaegcekmrf4ekdya3aga3go', more: 'gclo8484ededboo5hegogo9pd1gaito0fv' },
  'fredoka-600': { up: 974, down: 236, ascii: '6p6qaikacim2ji59a4a4d9e268bf61dufwang1fwf9dxemetf7em6962fkckfkddnbjph7hvijgyh7jvie6gewgjfpmmizk5glm0gzf6i0j4k7qhj7hqge96dw96dslrbefnfne1fpexb9fcfe6q6ke08dmbfnfjfcfbbrcqbffkfokqejfjf0a15qa1ff', more: 'f7io5m5jb1b083kjfzf8d65ra3hsgbnvfj' },
  'atkinson-400': { up: 950, down: 290, ascii: '7s7t8di7giprjl4g8c8cc1gq5pa85pahi0b6f9fyh2g7gme6h3gm5p5pfdgqfdegloheh7i8ipfrf8jqj6bie6hfezmsj5k7gpkxh6gkfij6gdnchbgjgv8rah8rfcb07gemfqdwfoez8nfkf67q72dm6nndf6fcfqg09gd390ewc9i6ctbxcs8v6h8vff', more: 'dcm86j6jb2b2c6jciggqeo6j9sgagloafc' },
  'atkinson-700': { up: 950, down: 290, ascii: '8w7vbelrh7r5ji66a6a6c2h66rae6rcai4cggagtheh0hkf3hdfl6r6rfxh6fxh2kyj6hripj2g4f4jzivcqfkibexnejgl8helpi6h7h5ifi8ojjfj3h999ca99gdby8qfdgkeggkfqa7glfw8r77fr8qomfwfxgkgpaceuajfuemk3eteeecaa6iaaet', more: 'e4ne7p7pduduc6mbipgiez8db8h5h9ojfx' },
  'dela-400': { up: 1160, down: 288, ascii: '5k8ldxpoonoplf869y9ydbfw7kdm7kdvphgcn7ohpooknsllocns7k7kf7h5f7l8nyq7ouq7oto3nwpjpiidokpgmcudpjqzopqzojpoq3pkp3ugogq7o1a0dva0h3eqgoklkojnkek5d2kojb9o8zkq8suijbkgkekeg1jpe9jbjeogizjein9s6y9sm8', more: 'fzjr8g86dmdlammqn7fwfp82bokonev9kg' },
  'ultra-400': { up: 1009, down: 274, ascii: '8ca8dnksgpp4rc79dcdceijg96bo94cilcdnjqkwk6jnkahekskaa8a8jgjgjghqq3mcndlxpskgkgocq8dkkhpokqwmp4p0mjpjobkemgn7kywjlaldk8cpcicpjggodwkrm7i6m6jmerllnactbpnsctxanakomcmhhshpejmqjcsikbjwhvdl9qdljg', more: 'dwrs8u8ug2g2atrclojgjg9495k0mjt1ko' },
};

/** The heavier or lighter file a face really has for a weight. */
export const weightOf = (face: FaceId, bold: boolean): number => {
  switch (face) {
    case 'grotesk': return bold ? 700 : 500;
    case 'plex': return bold ? 600 : 400;
    case 'fredoka': return 600;
    case 'atkinson': return bold ? 700 : 400;
    default: return 400;
  }
};

const metricsOf = (face: FaceId, bold: boolean): FaceMetrics => METRICS[`${face}-${weightOf(face, bold)}`];

/** Ascent and descent as parts of the font size, for a program that places baselines itself. */
export const faceRise = (face: FaceId, bold: boolean): { up: number; down: number } => {
  const m = metricsOf(face, bold);
  return { up: m.up / 1000, down: m.down / 1000 };
};

const two = (text: string, i: number): number => parseInt(text.substr(i * 2, 2), 36);

/** A letter outside the shipped files, by its class (per 1000 of the size). */
const classWidth = (c: number): number => {
  if ((c >= 0x0300 && c <= 0x036f) || (c >= 0x064b && c <= 0x0655) || c === 0x0670 || c === 0x200b || c === 0x200c || c === 0x200d || c === 0x200e || c === 0x200f || (c >= 0xfe00 && c <= 0xfe0f)) return 0;
  if ((c >= 0x1100 && c <= 0x11ff) || (c >= 0x2e80 && c <= 0x9fff) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xff00 && c <= 0xff60) || c >= 0x1f000) return 1000;
  if (c >= 0x0590 && c <= 0x08ff) return 600;
  if (c >= 0x0900 && c <= 0x0dff) return 720;
  if (c >= 0x0400 && c <= 0x052f) return 690;
  if (c === 0x00a0 || (c >= 0x2000 && c <= 0x200a)) return 300;
  return 680;
};

/** A face ready to measure with. A layout measures the same words at many sizes, so their widths are kept. */
interface Ruler {
  m: FaceMetrics;
  ascii: number[];
  letters: Map<string, number>;
  words: Map<string, number>;
}
const rulers = new Map<string, Ruler>();
const WORDS_KEPT = 4000;

const rulerOf = (face: FaceId, bold: boolean): Ruler => {
  const key = bold ? `${face}+` : face;
  let ruler = rulers.get(key);
  if (!ruler) {
    const m = metricsOf(face, bold);
    const ascii: number[] = [];
    for (let i = 0; i <= 0x7e - 0x20; i++) ascii.push(two(m.ascii, i));
    ruler = { m, ascii, letters: new Map(), words: new Map() };
    rulers.set(key, ruler);
  }
  return ruler;
};

/** One character's advance, per 1000 of the size. */
const advance = (ch: string, ruler: Ruler): number => {
  const c = ch.codePointAt(0) || 32;
  if (c >= 0x20 && c <= 0x7e) return ruler.ascii[c - 0x20];
  const seen = ruler.letters.get(ch);
  if (seen !== undefined) return seen;
  const m = ruler.m;
  let w: number;
  const at = MORE.indexOf(ch);
  if (at !== -1) w = two(m.more, at);
  else {
    const base = c < 0x0250 || (c >= 0x1e00 && c <= 0x1eff) ? ch.normalize('NFD').charCodeAt(0) : 0;
    w = base > 0x20 && base <= 0x7e ? two(m.ascii, base - 0x20) : classWidth(c);
  }
  ruler.letters.set(ch, w);
  return w;
};

/** Slack for rounding. Kerning only ever makes a line shorter. */
const SLACK = 1.012;

export interface TextStyle {
  face: FaceId;
  bold: boolean;
  size: number;
}

/** The width of one line of text, in points. */
export const textWidth = (text: string, style: TextStyle): number => {
  const ruler = rulerOf(style.face, style.bold);
  let sum = ruler.words.get(text);
  if (sum === undefined) {
    sum = 0;
    for (const ch of text) sum += advance(ch, ruler);
    if (ruler.words.size >= WORDS_KEPT) ruler.words.clear();
    ruler.words.set(text, sum);
  }
  return (sum * style.size * SLACK) / 1000;
};

/** Scripts written without spaces break between letters. */
const breaksAnywhere = (c: number): boolean => (c >= 0x2e80 && c <= 0x9fff) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xff00 && c <= 0xff60) || (c >= 0x0e00 && c <= 0x0eff);
/** Marks that may not start a line. */
const CLINGS = '\u3001\u3002\uff0c\uff0e\uff1a\uff1b\uff01\uff1f\u300d\u300f\uff09\u3011\u30fc';

const cut = new Map<string, string[]>();
const TEXTS_KEPT = 400;

/** Pieces a line may break between: words with their following space, and single letters of scripts without spaces. */
const pieces = (text: string): string[] => {
  const known = cut.get(text);
  if (known) return known;
  const out: string[] = [];
  if (cut.size >= TEXTS_KEPT) cut.clear();
  cut.set(text, out);
  let word = '';
  for (const ch of text) {
    const c = ch.codePointAt(0) || 32;
    if (ch === ' ') {
      out.push(`${word} `);
      word = '';
    } else if (breaksAnywhere(c)) {
      if (CLINGS.indexOf(ch) !== -1 && !word && out.length) out[out.length - 1] += ch;
      else {
        if (word) out.push(word);
        word = '';
        out.push(ch);
      }
    } else {
      word += ch;
      if (ch === '-' || ch === '\u2013' || ch === '\u2014' || ch === '/') {
        out.push(word);
        word = '';
      }
    }
  }
  if (word) out.push(word);
  return out;
};

const trimEnd = (t: string): string => (t.charAt(t.length - 1) === ' ' ? t.replace(/ +$/, '') : t);

/**
 * The lines a text takes in a width. A word wider than the line is cut between letters, as every program does. A host
 * that can measure its own fonts gives a function in place of a style.
 */
export const wrapText = (text: string, width: number, by: TextStyle | ((text: string) => number)): string[] => {
  const wide = typeof by === 'function' ? by : (t: string): number => textWidth(t, by);
  const lines: string[] = [];
  text.split('\n').forEach((para) => {
    let line = '';
    let used = 0;
    pieces(para).forEach((piece) => {
      const w = wide(trimEnd(piece));
      const full = wide(piece);
      if (line && used + w > width) {
        lines.push(trimEnd(line));
        line = '';
        used = 0;
      }
      if (w <= width) {
        line += piece;
        used += full;
        return;
      }
      for (const ch of piece) {
        const cw = wide(ch);
        if (line && used + cw > width) {
          lines.push(trimEnd(line));
          line = '';
          used = 0;
        }
        line += ch;
        used += cw;
      }
    });
    lines.push(trimEnd(line));
  });
  return lines;
};

/** True when a word would have to be cut to fit the width. */
export const cutsAWord = (text: string, width: number, style: TextStyle): boolean =>
  text.split('\n').some((para) => pieces(para).some((piece) => piece.length > 1 && textWidth(trimEnd(piece), style) > width));

export { readsRtl } from '../../schema/direction.js';
