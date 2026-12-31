// The colours a file asks for, on our own page. A sheet is made for white paper: in the dark theme a pale yellow behind
// black words becomes a deep one behind light words, and a colour that could not be read on its ground is moved until it can.

export type Rgb = readonly [number, number, number];
export interface Ground {
  night: boolean;
}

const PAPER: Rgb = [255, 255, 255];
const NIGHT: Rgb = [17, 17, 17];
const DARK_INK: Rgb = [10, 10, 10];
const LIGHT_INK: Rgb = [250, 250, 250];
const READABLE = 4.5;

export const toRgb = (hex: string): Rgb | null => {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex);
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : null;
};
const css = (c: Rgb): string => `rgb(${c.map((n) => Math.round(n)).join(' ')})`;
const linear = (n: number): number => (n / 255 <= 0.04045 ? n / 255 / 12.92 : ((n / 255 + 0.055) / 1.055) ** 2.4);
const light = ([r, g, b]: Rgb): number => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
export const contrast = (a: Rgb, b: Rgb): number => {
  const [x, y] = [light(a), light(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** A fill as it is drawn. On dark paper a light one keeps its colour and gives up its light. */
export const groundOf = (fill: Rgb, night: boolean): Rgb => {
  if (!night) return fill;
  const l = light(fill);
  if (l < 0.18) return l < 0.012 ? mix(fill, [255, 255, 255], 0.06) : fill;
  // What is left of its colour when the white in it is taken out.
  const white = Math.min(...fill);
  const hue = fill.map((n) => n - white) as unknown as Rgb;
  const most = Math.max(...hue);
  // Greys stay greys: the paler, the darker.
  if (most < 14) return mix(NIGHT, [120, 120, 120], Math.min(1, (255 - white) / 160 + 0.08));
  const strong = hue.map((n) => (n / most) * 255) as unknown as Rgb;
  // A pale colour stays a calm one: a hint of green is no lawn.
  return mix(NIGHT, mix([150, 150, 150], strong, Math.min(1, 0.45 + most / 200)), 0.24 + 0.3 * (most / 255));
};

/** Words in a colour, moved towards black or white until they can be read on their ground. */
export const inkOn = (wanted: Rgb, ground: Rgb, least = READABLE): Rgb => {
  if (contrast(wanted, ground) >= least) return wanted;
  const goal: Rgb = light(ground) > 0.18 ? [0, 0, 0] : [255, 255, 255];
  for (let t = 0.12; t < 1; t += 0.12) {
    const c = mix(wanted, goal, t);
    if (contrast(c, ground) >= least) return c;
  }
  return goal;
};

export interface Painted {
  /** Left out where the page's own colour is right. */
  background?: string;
  color?: string;
}
const kept = new Map<string, Painted>();
/** What a cell is painted with: `fill` and `color` as #rrggbb, or left out. */
export const paint = (fill: string | undefined, color: string | undefined, night: boolean): Painted => {
  const key = `${fill ?? ''}|${color ?? ''}|${night}`;
  const known = kept.get(key);
  if (known) return known;
  const f = fill ? toRgb(fill) : null;
  const c = color ? toRgb(color) : null;
  const page = night ? NIGHT : PAPER;
  // White paper is our own page, so a white cell only hides the lines.
  const plain = f !== null && light(f) > 0.985;
  const ground = f && !plain ? groundOf(f, night) : page;
  const usual = night ? LIGHT_INK : DARK_INK;
  const out: Painted = {};
  if (f) out.background = plain ? 'var(--ds-surface)' : css(ground);
  // Black, and no colour at all, mean the page's own ink.
  const black = !c || light(c) < 0.004;
  if (black) {
    if (f && !plain) out.color = css(contrast(usual, ground) >= READABLE ? usual : inkOn(night ? DARK_INK : LIGHT_INK, ground));
  } else if (c && light(c) > 0.985 && !f) {
    // White words on white paper are meant not to be seen: a reader shows them, quietly.
    out.color = 'var(--ds-muted)';
  } else if (c) out.color = css(inkOn(c, ground));
  if (kept.size > 4000) kept.clear();
  kept.set(key, out);
  return out;
};
