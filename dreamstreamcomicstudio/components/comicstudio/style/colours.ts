// Colours in plain words, and the colours a comic's drawn pages are really made of. Both are worked out on this device
// from small copies of pictures already on the screen: nothing is sent, asked of a model or stored, and a picture the
// browser may not read simply gives no colours.

export const HEX = /^#[0-9a-f]{6}$/i;

interface Lab {
  l: number;
  a: number;
  b: number;
}

const rgbOf = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const hexOf = (r: number, g: number, b: number): string => `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;

/** Oklab: distances here follow how different two colours look. */
const labOf = (r: number, g: number, b: number): Lab => {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const L = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const M = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const S = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return { l: 0.2104542553 * L + 0.793617785 * M - 0.0040720468 * S, a: 1.9779984951 * L - 2.428592205 * M + 0.4505937099 * S, b: 0.0259040371 * L + 0.7827717662 * M - 0.808675766 * S };
};
const apart = (x: Lab, y: Lab): number => Math.hypot(x.l - y.l, x.a - y.a, x.b - y.b);

/** How different two colours look, 0 (the same) to about 1 (black beside white). */
export const colourDistance = (a: string, b: string): number => (HEX.test(a) && HEX.test(b) ? apart(labOf(...rgbOf(a)), labOf(...rgbOf(b))) : 1);

// Everyday names by Oklab hue angle (degrees), each up to the angle given.
const HUES: readonly (readonly [number, string])[] = [
  [12, 'pink'],
  [38, 'red'],
  [68, 'orange'],
  [105, 'yellow'],
  [128, 'lime'],
  [165, 'green'],
  [215, 'teal'],
  [250, 'sky blue'],
  [282, 'blue'],
  [308, 'violet'],
  [338, 'purple'],
  [360, 'pink']
];

const say = (word: string) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`;

/** A colour's everyday name ("Navy", "Cream", "Rust"). */
export const colourName = (hex: string): string => {
  if (!HEX.test(hex)) return 'Colour';
  const { l, a, b } = labOf(...rgbOf(hex));
  const chroma = Math.hypot(a, b);
  const hue = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  const between = (from: number, to: number) => hue >= from && hue < to;
  if (l < 0.2) return 'Black';
  if (chroma < 0.022) {
    if (l > 0.97) return 'White';
    if (l > 0.9) return between(40, 115) ? 'Paper white' : 'Off white';
    return l > 0.75 ? 'Light grey' : l > 0.5 ? 'Grey' : l > 0.32 ? 'Dark grey' : 'Charcoal';
  }
  // Browns, ochres and the like are what people call a dark or quiet orange and yellow.
  if (between(20, 105)) {
    if (l > 0.86 && chroma < 0.06 && hue > 40) return 'Cream';
    if (l > 0.8 && chroma < 0.1 && hue > 40) return 'Sand';
    if (l < 0.46 && (hue >= 38 || chroma < 0.1)) return 'Dark brown';
    if (hue >= 38 && l < 0.62 && chroma < 0.12) return 'Brown';
    if (hue >= 38 && chroma < 0.11 && l < 0.76) return chroma < 0.08 ? 'Sand' : 'Tan';
    if (between(36, 60) && l < 0.62) return 'Rust';
    if (hue >= 64 && l < 0.8) return chroma < 0.13 ? 'Ochre' : 'Gold';
  }
  if (between(100, 128) && l < 0.65) return 'Olive';
  if (between(235, 290) && l < 0.42) return 'Navy';
  if ((hue < 12 || hue >= 320) && l < 0.47) return 'Plum';
  const name = HUES.find(([to]) => hue < to)?.[1] ?? 'pink';
  if (name === 'red') {
    if (l < 0.47) return 'Deep red';
    if (l > 0.72 || chroma < 0.09) return 'Dusty pink';
    return l > 0.62 && chroma < 0.18 ? 'Coral' : 'Red';
  }
  if (name === 'orange' && (l > 0.82 || (l > 0.76 && chroma < 0.13))) return 'Peach';
  if (name === 'teal' && l > 0.7 && chroma > 0.09) return hue < 185 ? 'Mint' : hue < 200 ? 'Turquoise' : 'Cyan';
  if (name === 'sky blue' && l < 0.62 && chroma < 0.07) return 'Slate blue';
  if (l > 0.84 && chroma < 0.1) return say(`pale ${name}`);
  if (l < 0.44) return say(`deep ${name}`);
  return say(chroma < 0.07 ? `soft ${name}` : name);
};

interface Bucket {
  n: number;
  r: number;
  g: number;
  b: number;
}

/** Colours this close look like one colour with two names. */
const SAME = 0.13;

/**
 * The colours that carry these pixels (RGBA), strongest first and clearly apart from each other. Paper white and ink
 * black are left out: every comic has them, so they say nothing about this one. A grey page gives none.
 */
export const mainColours = (pixels: readonly ArrayLike<number>[], count = 5): string[] => {
  const buckets = new Map<number, Bucket>();
  let total = 0;
  for (const data of pixels) {
    for (let p = 0; p + 3 < data.length; p += 4) {
      if (data[p + 3] < 200) continue;
      total += 1;
      const [r, g, b] = [data[p], data[p + 1], data[p + 2]];
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      const hit = buckets.get(key);
      if (hit) {
        hit.n += 1;
        hit.r += r;
        hit.g += g;
        hit.b += b;
      } else buckets.set(key, { n: 1, r, g, b });
    }
  }
  if (!total) return [];
  const all = [...buckets.values()]
    .map((k) => {
      const [r, g, b] = [k.r / k.n, k.g / k.n, k.b / k.n];
      const lab = labOf(r, g, b);
      return { n: k.n, r, g, b, lab, chroma: Math.hypot(lab.a, lab.b) };
    })
    .filter((k) => k.chroma > 0.035 && k.lab.l > 0.18 && k.lab.l < 0.96);
  const out: string[] = [];
  let rest = all;
  while (out.length < count && rest.length) {
    // The strongest colour left counts the pixels that look like it, with a nod to the vivid ones the eye goes to.
    const top = rest.reduce((a, b) => (b.n * (0.4 + b.chroma * 4) > a.n * (0.4 + a.chroma * 4) ? b : a));
    const near = rest.filter((k) => apart(k.lab, top.lab) < SAME);
    const n = near.reduce((a, k) => a + k.n, 0);
    rest = rest.filter((k) => apart(k.lab, top.lab) >= SAME);
    if (n < total * 0.012) continue;
    const close = near.filter((k) => apart(k.lab, top.lab) < SAME / 2);
    const m = close.reduce((a, k) => a + k.n, 0);
    out.push(hexOf(close.reduce((a, k) => a + k.r * k.n, 0) / m, close.reduce((a, k) => a + k.g * k.n, 0) / m, close.reduce((a, k) => a + k.b * k.n, 0) / m));
  }
  return out;
};

/** The found colours the palette does not already have. */
export const newColours = (found: readonly string[], palette: readonly string[]): string[] => found.filter((c) => palette.every((p) => colourDistance(c, p) >= SAME));

/** The longest side of the copy that is read: plenty for a colour, a millisecond of work. */
const SIDE = 72;
const READ = new Map<string, Promise<ArrayLike<number> | null>>();
const KEEP = 24;

const readPixels = (url: string): Promise<ArrayLike<number> | null> => {
  const hit = READ.get(url);
  if (hit) return hit;
  const job = new Promise<ArrayLike<number> | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      try {
        const scale = Math.min(1, SIDE / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const ctx = canvas.getContext('2d', { willReadFrequently: true } as CanvasRenderingContext2DSettings);
        if (!ctx) return resolve(null);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(ctx.getImageData(0, 0, canvas.width, canvas.height).data);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
  READ.set(url, job);
  if (READ.size > KEEP) READ.delete(READ.keys().next().value as string);
  void job.then((data) => {
    if (!data) READ.delete(url);
  });
  return job;
};

/** The main colours of these pictures ([] when none can be read). */
export const coloursOf = async (urls: readonly string[], count = 5): Promise<string[]> => {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return [];
  const read = await Promise.all(urls.map(readPixels));
  return mainColours(read.filter((d): d is ArrayLike<number> => !!d), count);
};
