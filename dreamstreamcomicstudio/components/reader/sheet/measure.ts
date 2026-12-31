// How wide words are, asked of the browser's own letters.

export const FONT_PX = 13;
/** Room at both sides of a cell. */
export const PAD = 6;
/** The usual letters of a sheet are 11 points, 14.7 pixels; ours are as wide at 13. */
export const FONT_SHARE = 13 / 14.667;

export type Measure = (text: string, how?: { bold?: boolean; size?: number }) => number;

let pen: CanvasRenderingContext2D | null | undefined;
const MOST_KEPT = 20_000;

/** `family`: the letters of the page the words will stand on. */
export const measureWith = (family: string): Measure => {
  if (pen === undefined) {
    try {
      pen = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
    } catch {
      pen = null;
    }
  }
  const known = new Map<string, number>();
  return (text, { bold = false, size = FONT_PX } = {}) => {
    if (!text) return 0;
    // Every digit is drawn as wide as a zero, so columns of numbers line up.
    const short = (text.length > 2000 ? text.slice(0, 2000) : text).replace(/\d/g, '0');
    const key = `${bold ? 'b' : ''}${size}|${short}`;
    const was = known.get(key);
    if (was !== undefined) return was;
    let width = short.length * size * (bold ? 0.58 : 0.54);
    if (pen) {
      pen.font = `${bold ? 600 : 400} ${size}px ${family}`;
      width = pen.measureText(short).width;
    }
    if (known.size > MOST_KEPT) known.clear();
    known.set(key, width);
    return width;
  };
};

/** How many lines words take in a width, broken at spaces. A guess that is never much too small. */
export const linesIn = (text: string, width: number, measure: Measure, how: { bold?: boolean; size?: number } = {}): number => {
  let lines = 0;
  for (const paragraph of text.split('\n')) {
    const whole = measure(paragraph, how);
    if (whole <= width) {
      lines += 1;
      continue;
    }
    // Words that do not fill the end of a line cost about half a word each.
    const longest = Math.min(width, whole / Math.max(1, paragraph.split(' ').length));
    lines += Math.ceil(whole / Math.max(20, width - longest / 2));
    if (lines > 60) return 60;
  }
  return lines;
};
