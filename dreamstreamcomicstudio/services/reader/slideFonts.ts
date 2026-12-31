// Typefaces that slides name and this device does not have. Each one gets the nearest face there is under its own name, set
// a little larger or smaller so that a line of it is as long as it was meant to be: words then break where their maker saw
// them break. A face that is on the device, or that came with the file, is never replaced.
//
//   nearFonts(names)          stand-ins for the names that are missing; `end()` takes them away again
//   isHere(name)              whether the device has it
//
// Nothing is fetched but two or four files of our own (Liberation Sans, Comic Relief), and only when a name asks for them
// and the device has no Arial. A name out of a file is put into a rule only when it is made of plain letters.
import comic400 from '@fontsource/comic-relief/files/comic-relief-latin-400-normal.woff2?url';
import comic700 from '@fontsource/comic-relief/files/comic-relief-latin-700-normal.woff2?url';
import hand400 from '@fontsource/patrick-hand/files/patrick-hand-latin-400-normal.woff2?url';
import { isSignFont } from '../../packages/platform-read/src/symbols';
import { PDF_ASSETS_BASE } from './pdfAssets';

type Face = 'sans' | 'serif' | 'mono' | 'comic' | 'hand';
/** The stand-in, and how large it is set, regular and bold, in parts of its own size. */
type Near = readonly [face: Face, regular: number, bold?: number];

/** How long a line of plain words is in each, against Arial for the plain faces and against Times for those with serifs. */
const NEAR: Readonly<Record<string, Near>> = {
  arial: ['sans', 1], helvetica: ['sans', 1], 'helvetica neue': ['sans', 1], 'arial unicode ms': ['sans', 1], 'liberation sans': ['sans', 1], arimo: ['sans', 1], 'microsoft sans serif': ['sans', 1],
  calibri: ['sans', 0.914, 0.873], 'calibri light': ['sans', 0.905, 0.873], carlito: ['sans', 0.914, 0.873], aptos: ['sans', 0.97, 0.95], 'aptos display': ['sans', 0.94, 0.93], 'aptos narrow': ['sans', 0.85, 0.85],
  'segoe ui': ['sans', 0.99, 0.99], 'segoe ui light': ['sans', 0.96], 'segoe ui semibold': ['sans', 1.02], 'segoe ui semilight': ['sans', 0.97], tahoma: ['sans', 1, 1.05], verdana: ['sans', 1.15, 1.2], 'trebuchet ms': ['sans', 1.02, 1.02],
  'arial narrow': ['sans', 0.82, 0.82], 'arial black': ['sans', 1.2, 1.12], impact: ['sans', 0.98, 0.92], 'century gothic': ['sans', 1.07, 1.04], 'gill sans': ['sans', 0.93, 0.95], 'gill sans mt': ['sans', 0.93, 0.95], 'tw cen mt': ['sans', 0.88, 0.9],
  candara: ['sans', 0.95, 0.94], corbel: ['sans', 0.95, 0.94], 'franklin gothic book': ['sans', 0.96], 'franklin gothic medium': ['sans', 0.97], 'lucida sans unicode': ['sans', 1.08], 'lucida grande': ['sans', 1.08], 'lucida sans': ['sans', 1.08], futura: ['sans', 0.98], avenir: ['sans', 1.03], 'avenir next': ['sans', 1.03], 'avenir next lt pro': ['sans', 1.03], bahnschrift: ['sans', 0.98],
  'open sans': ['sans', 1.06, 1.06], roboto: ['sans', 0.985, 0.97], lato: ['sans', 0.97, 0.95], montserrat: ['sans', 1.16, 1.14], poppins: ['sans', 1.14, 1.12], inter: ['sans', 1.065, 1.05], 'source sans pro': ['sans', 0.93, 0.91], 'source sans 3': ['sans', 0.93, 0.91], ubuntu: ['sans', 1.03, 1], raleway: ['sans', 1.05, 1.03], nunito: ['sans', 1.01], 'nunito sans': ['sans', 1.01], 'work sans': ['sans', 1.07], 'dm sans': ['sans', 1.02], oswald: ['sans', 0.82, 0.82], 'proxima nova': ['sans', 0.98],
  'times new roman': ['serif', 1], times: ['serif', 1], 'liberation serif': ['serif', 1], tinos: ['serif', 1], georgia: ['serif', 1.11, 1.13], cambria: ['serif', 1.001, 1.041], 'cambria math': ['serif', 1.001], caladea: ['serif', 1.001, 1.041], garamond: ['serif', 0.93, 0.97], 'eb garamond': ['serif', 0.95], 'palatino linotype': ['serif', 1.08], palatino: ['serif', 1.08], 'book antiqua': ['serif', 1.08],
  constantia: ['serif', 1.05], 'bookman old style': ['serif', 1.2], 'century schoolbook': ['serif', 1.13], century: ['serif', 1.13], baskerville: ['serif', 1.02], 'baskerville old face': ['serif', 0.96], 'bodoni mt': ['serif', 0.96], didot: ['serif', 0.98], rockwell: ['serif', 1.12], merriweather: ['serif', 1.24], 'playfair display': ['serif', 1.1], lora: ['serif', 1.13], 'perpetua': ['serif', 0.9], 'sitka text': ['serif', 1.12], 'georgia pro': ['serif', 1.11],
  'courier new': ['mono', 1], courier: ['mono', 1], consolas: ['mono', 0.916], 'cascadia code': ['mono', 0.976], 'cascadia mono': ['mono', 0.976], 'lucida console': ['mono', 1.004], monaco: ['mono', 1], menlo: ['mono', 1.003], 'source code pro': ['mono', 1], 'fira code': ['mono', 1], 'roboto mono': ['mono', 1], 'jetbrains mono': ['mono', 1],
  'comic sans ms': ['comic', 1], 'comic sans': ['comic', 1], 'chalkboard': ['comic', 1], 'segoe print': ['hand', 1.25], 'ink free': ['hand', 1.1], 'bradley hand itc': ['hand', 1.15], 'segoe script': ['hand', 1.3], 'lucida handwriting': ['hand', 1.4], 'mv boli': ['hand', 1.25]
};
const SERIF = /serif|roman|times|garamond|bodoni|baskerville|bookman|book antiqua|palat|caslon|didot|minion|century|georgia|cambria|slab|rockwell|明朝|宋|song|ming|batang|myeongjo/i;
const NO_SERIF = /sans|gothic|grotesk/i;
const MONO = /\b(?:mono|code|console|courier|typewriter)\b/i;

/** What to end a list of names with, so that a name nobody has does not fall to the browser's own choice. */
export const genericOf = (name: string): 'serif' | 'sans-serif' | 'monospace' => {
  const near = NEAR[name.trim().toLowerCase()];
  if (near) return near[0] === 'serif' ? 'serif' : near[0] === 'mono' ? 'monospace' : 'sans-serif';
  if (NO_SERIF.test(name)) return MONO.test(name) ? 'monospace' : 'sans-serif';
  return MONO.test(name) ? 'monospace' : SERIF.test(name) ? 'serif' : 'sans-serif';
};
const nearTo = (name: string): Near => {
  const known = NEAR[name.toLowerCase()];
  if (known) return known;
  const generic = genericOf(name);
  return [generic === 'serif' ? 'serif' : generic === 'monospace' ? 'mono' : 'sans', 1];
};

/** Letters, digits and what stands between them: nothing that could end the name or the rule. */
const PLAIN_NAME = /^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} _.&+-]{0,60}$/u;

const local = (...names: string[]): string => names.map((n) => `local("${n}")`).join(', ');
const liberation = (kind: string): string => `url("${PDF_ASSETS_BASE}standard_fonts/LiberationSans-${kind}.ttf") format("truetype")`;
interface Cut {
  weight: 400 | 700;
  italic: boolean;
  /** On this device first; `file` is ours, for a device that has none of them. */
  here: string;
  file?: string;
}
const CUTS: Record<Face, readonly Cut[]> = {
  sans: [
    { weight: 400, italic: false, here: local('Arial', 'ArialMT', 'Helvetica', 'Liberation Sans', 'LiberationSans', 'Arimo'), file: liberation('Regular') },
    { weight: 700, italic: false, here: local('Arial Bold', 'Arial-BoldMT', 'Helvetica Bold', 'Helvetica-Bold', 'Liberation Sans Bold', 'LiberationSans-Bold', 'Arimo Bold'), file: liberation('Bold') },
    { weight: 400, italic: true, here: local('Arial Italic', 'Arial-ItalicMT', 'Helvetica Oblique', 'Helvetica-Oblique', 'Liberation Sans Italic', 'LiberationSans-Italic', 'Arimo Italic'), file: liberation('Italic') },
    { weight: 700, italic: true, here: local('Arial Bold Italic', 'Arial-BoldItalicMT', 'Helvetica Bold Oblique', 'Helvetica-BoldOblique', 'Liberation Sans Bold Italic', 'LiberationSans-BoldItalic', 'Arimo Bold Italic'), file: liberation('BoldItalic') }
  ],
  serif: [
    { weight: 400, italic: false, here: local('Times New Roman', 'TimesNewRomanPSMT', 'Times', 'Times-Roman', 'Liberation Serif', 'LiberationSerif', 'Noto Serif', 'NotoSerif', 'DejaVu Serif') },
    { weight: 700, italic: false, here: local('Times New Roman Bold', 'TimesNewRomanPS-BoldMT', 'Times Bold', 'Times-Bold', 'Liberation Serif Bold', 'LiberationSerif-Bold', 'Noto Serif Bold', 'NotoSerif-Bold', 'DejaVu Serif Bold') },
    { weight: 400, italic: true, here: local('Times New Roman Italic', 'TimesNewRomanPS-ItalicMT', 'Times Italic', 'Times-Italic', 'Liberation Serif Italic', 'LiberationSerif-Italic', 'Noto Serif Italic', 'NotoSerif-Italic', 'DejaVu Serif Italic') },
    { weight: 700, italic: true, here: local('Times New Roman Bold Italic', 'TimesNewRomanPS-BoldItalicMT', 'Times Bold Italic', 'Times-BoldItalic', 'Liberation Serif Bold Italic', 'LiberationSerif-BoldItalic', 'Noto Serif Bold Italic', 'NotoSerif-BoldItalic') }
  ],
  mono: [
    { weight: 400, italic: false, here: local('Courier New', 'CourierNewPSMT', 'Liberation Mono', 'LiberationMono', 'Cousine', 'Menlo', 'Menlo-Regular', 'Roboto Mono', 'Droid Sans Mono', 'DroidSansMono', 'DejaVu Sans Mono') },
    { weight: 700, italic: false, here: local('Courier New Bold', 'CourierNewPS-BoldMT', 'Liberation Mono Bold', 'LiberationMono-Bold', 'Cousine Bold', 'Menlo Bold', 'Menlo-Bold', 'DejaVu Sans Mono Bold') }
  ],
  comic: [
    { weight: 400, italic: false, here: local('Comic Sans MS', 'ComicSansMS', 'Comic Relief'), file: `url("${comic400}") format("woff2")` },
    { weight: 700, italic: false, here: local('Comic Sans MS Bold', 'ComicSansMS-Bold', 'Comic Relief Bold'), file: `url("${comic700}") format("woff2")` }
  ],
  hand: [{ weight: 400, italic: false, here: local('Patrick Hand'), file: `url("${hand400}") format("woff2")` }]
};

const rulesFor = (name: string, files: boolean): string => {
  const [face, regular, bold = regular] = nearTo(name);
  return CUTS[face]
    .map((c) => `@font-face{font-family:"${name}";font-weight:${c.weight};font-style:${c.italic ? 'italic' : 'normal'};font-display:swap;size-adjust:${Math.round((c.weight === 700 ? bold : regular) * 1000) / 10}%;src:${files && c.file ? `${c.here}, ${c.file}` : c.here}}`)
    .join('\n');
};

/** Asked once for each name, before a stand-in has it. */
const known = new Map<string, boolean>();
const SAMPLE = 'mmmWWWiiillllOO00&Qgj@';
let ruler: CanvasRenderingContext2D | null | undefined;
export const isHere = (name: string): boolean => {
  const key = name.trim().toLowerCase();
  const was = known.get(key);
  if (was !== undefined) return was;
  ruler ??= typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  if (!ruler || !PLAIN_NAME.test(name)) return true;
  const long = (family: string): number => {
    (ruler as CanvasRenderingContext2D).font = `64px ${family}`;
    return (ruler as CanvasRenderingContext2D).measureText(SAMPLE).width;
  };
  // A name nobody has is set in what stands after it.
  const here = ['monospace', 'serif'].some((other) => Math.abs(long(`"${name}", ${other}`) - long(other)) > 0.01);
  known.set(key, here);
  return here;
};

/** Under this it is worth waiting for a face; words set once must not jump when it comes. */
const WAIT_MS = 1_800;

export interface NearFonts {
  /** Stand-ins for more names. Resolves when they are there, or when they take too long. */
  add(names: Iterable<string>): Promise<void>;
  /** The rules without our own files, for a picture of a slide, which can fetch nothing. */
  readonly rules: string;
  end(): void;
}
export const nearFonts = (): NearFonts => {
  const have = new Set<string>();
  let style: HTMLStyleElement | null = null;
  let plain = '';
  let coming: Promise<unknown> = Promise.resolve();
  return {
    add(names) {
      const missing = [...new Set([...names].map((n) => n.trim()))].filter((n) => PLAIN_NAME.test(n) && !have.has(n.toLowerCase()) && !isSignFont(n) && !isHere(n));
      if (missing.length && typeof document !== 'undefined') {
        if (!style) {
          style = document.createElement('style');
          style.dataset.slideFonts = '';
          document.head.append(style);
        }
        for (const name of missing) {
          have.add(name.toLowerCase());
          style.append(`${rulesFor(name, true)}\n`);
          plain += `${rulesFor(name, false)}\n`;
        }
        const { fonts } = document;
        if (fonts?.load) coming = Promise.all([coming, ...missing.flatMap((n) => [`400 20px "${n}"`, `700 20px "${n}"`].map((font) => fonts.load(font).catch(() => undefined)))]);
      }
      return Promise.race([coming.then(() => undefined), new Promise<void>((resolve) => setTimeout(resolve, WAIT_MS))]);
    },
    get rules() {
      return plain;
    },
    end() {
      style?.remove();
      style = null;
    }
  };
};

/** The typefaces a part of a slide names, without those that stand for the theme's own. */
export const fontsNamed = (xml: string): string[] => [...new Set([...xml.matchAll(/<(?:\w+:)?(?:latin|ea|cs|sym)\s[^>]*?typeface="([^"+][^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, '&')))];
