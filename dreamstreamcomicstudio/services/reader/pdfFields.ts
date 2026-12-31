// What people wrote into a PDF after it was made: the fields of a form, text typed onto the page, and comments. pdf.js
// keeps them apart from the page's own words. Fields and typed text are given as letters at the place where they stand, so
// they are read, found and marked like the rest of the page ("Yearly income: 48,250.00"); a comment has no place in the
// text and is given beside it.
//
// Pure: no DOM and no pdf.js.
import type { RawText } from './pdfLayout';

/** The parts of pdf.js's annotation data that are used here. */
export interface RawNote {
  subtype?: string;
  rect?: number[];
  rotation?: number;
  hidden?: boolean;
  annotationFlags?: number;
  fieldType?: string;
  fieldValue?: unknown;
  password?: boolean;
  checkBox?: boolean;
  radioButton?: boolean;
  exportValue?: string;
  buttonValue?: string | null;
  options?: { exportValue?: string; displayValue?: string }[];
  /** The lines its own drawing shows. */
  textContent?: string[];
  defaultAppearanceData?: { fontSize?: number };
  contentsObj?: { str?: string };
  titleObj?: { str?: string };
}

const INVISIBLE = 2;
const NOT_SHOWN = 32;
/** Longer than any form asks for: a page made of notes does not grow without end. */
const MOST_CHARACTERS = 20_000;
const MOST_COMMENTS = 200;

const linesIn = (words: string): string[] => words.split(/\r\n?|\n/).map((l) => l.trim());

const valueOf = (a: RawNote): string[] => {
  if (a.subtype === 'FreeText') return a.textContent?.some((t) => t.trim()) ? a.textContent : linesIn(a.contentsObj?.str ?? '');
  if (a.checkBox || a.radioButton) {
    const on = a.checkBox ? a.exportValue : a.buttonValue;
    return [on && a.fieldValue === on ? '[x]' : '[ ]'];
  }
  if ((a.fieldType !== 'Tx' && a.fieldType !== 'Ch') || a.password) return [];
  // What is drawn there is what a person sees: "48,250.00" for 48250.
  if (a.textContent?.some((t) => t.trim())) return a.textContent;
  const values = (Array.isArray(a.fieldValue) ? a.fieldValue : [a.fieldValue]).filter((v): v is string => typeof v === 'string');
  return linesIn(values.map((v) => a.options?.find((o) => o.exportValue === v)?.displayValue ?? v).join(', '));
};

const seen = (a: RawNote): a is RawNote & { rect: number[] } => !a.hidden && !((a.annotationFlags ?? 0) & (INVISIBLE | NOT_SHOWN)) && Array.isArray(a.rect) && a.rect.length === 4 && a.rect.every(Number.isFinite);

/** The filled fields and typed words of a page as letters of it. */
export const writtenIn = (notes: readonly RawNote[]): RawText[] => {
  const out: RawText[] = [];
  let left = MOST_CHARACTERS;
  for (const a of notes) {
    if ((a.subtype !== 'Widget' && a.subtype !== 'FreeText') || !seen(a)) continue;
    const lines = valueOf(a).map((l) => l.replace(/\s+/g, ' ').trim());
    while (lines.length && !lines[lines.length - 1]) lines.pop();
    if (!lines.some(Boolean) || left <= 0) continue;
    const [x0, y0, x1, y1] = [Math.min(a.rect[0], a.rect[2]), Math.min(a.rect[1], a.rect[3]), Math.max(a.rect[0], a.rect[2]), Math.max(a.rect[1], a.rect[3])];
    const turned = (((a.rotation ?? 0) % 360) + 360) % 360;
    const [wide, high] = turned % 180 ? [y1 - y0, x1 - x0] : [x1 - x0, y1 - y0];
    if (wide < 1 || high < 1) continue;
    const [cos, sin] = [Math.round(Math.cos((turned * Math.PI) / 180)), Math.round(Math.sin((turned * Math.PI) / 180))];
    const corner = turned === 90 ? [x1, y0] : turned === 180 ? [x1, y1] : turned === 270 ? [x0, y1] : [x0, y0];
    const said = a.defaultAppearanceData?.fontSize ?? 0;
    const size = Math.min(said > 2 ? said : 12, (0.8 * high) / lines.length, 40);
    const step = Math.min(1.2 * size, high / lines.length);
    lines.forEach((str, i) => {
      if (!str || left <= 0) return;
      const up = lines.length === 1 ? (high - size) / 2 + 0.2 * size : high - step * (i + 1) + 0.2 * size;
      const width = Math.min(wide, str.length * size * 0.5);
      left -= str.length;
      out.push({ str, width, height: size, fontName: 'filled-in', transform: [size * cos, size * sin, -size * sin, size * cos, corner[0] + 2 * cos - up * sin, corner[1] + 2 * sin + up * cos], hasEOL: true });
    });
  }
  return out;
};

/** Comments as lines of their own: "Comment by Ada: Is this right?" */
export const commentsIn = (notes: readonly RawNote[]): string[] => {
  const out = new Set<string>();
  for (const a of notes) {
    if (!a.subtype || ['Widget', 'FreeText', 'Link', 'Popup'].includes(a.subtype) || a.hidden || (a.annotationFlags ?? 0) & INVISIBLE) continue;
    const words = (a.contentsObj?.str ?? '').replace(/\s+/g, ' ').trim();
    const by = (a.titleObj?.str ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (words && out.size < MOST_COMMENTS) out.add(`[Comment${by ? ` by ${by}` : ''}: ${words.slice(0, 4000)}]`);
  }
  return [...out];
};
