// A synthetic photographed notebook page (seeded, deterministic), with its ground truth. Never a real child's book:
// the "handwriting" is invented strokes and the figures are generated shapes.
//
// The page: off-white paper with a faint grain, blue rules and a red margin, then either a cover (big marker
// "letters", two round-headed figures with dot eyes and a ponytail stroke, a car and a flag, crayon hatching with
// gaps) or a text page (invented stroke "words" on the rules, some cut off at the right edge).
// The photo: the page under a perspective warp and a crumple, a shadow gradient, a crease, mirrored show-through from
// the other side, a skin-tone hand over the bottom edge, a wood-noise floor and a sliver of the facing page; or a
// two-page spread; or a page running off the right side of the frame.

import { applyH, homography, invert, type Mat3 } from '../geometry.js';
import { clamp, makeImage, sampleBilinear, seededRandom, type Rgba } from '../image.js';
import type { Pt, Quad } from '../types.js';

export type RGB = [number, number, number];

export const PAPER: RGB = [247, 245, 238];
export const RULE: RGB = [150, 186, 226];
export const MARGIN: RGB = [226, 122, 126];
export const MARKER: RGB = [30, 28, 34];
export const CRAYONS: Record<'red' | 'blue' | 'yellow' | 'green', RGB> = {
  red: [212, 58, 72],
  blue: [52, 104, 198],
  yellow: [236, 186, 40],
  green: [58, 156, 82]
};

export interface SynthOptions {
  seed?: number;
  kind?: 'cover' | 'text';
  /** The photo's size (px). */
  photo?: { w: number; h: number };
  /** The page's own size (px): letter proportions by default. */
  page?: { w: number; h: number };
  /** Page corners in the photo (normalized). */
  quad?: Quad;
  shadow?: number;
  crease?: boolean;
  hand?: boolean;
  facing?: boolean;
  showThrough?: boolean;
  crumple?: number;
  /** Two pages side by side (both of `kind`), joined at a soft spine. */
  spread?: boolean;
  /** The page runs off the right side of the photo. */
  cutRight?: boolean;
  /** A finger reaching from the bottom edge up to this point of the page (normalized), over the drawing. */
  finger?: Pt;
}

export interface CrayonTruth {
  name: keyof typeof CRAYONS;
  color: RGB;
  /** Page px inside solid crayon (a hatch line's centre, away from outlines). */
  samples: Pt[];
}

export interface SynthTruth {
  page: Rgba;
  quad: Quad;
  /** A spread: the left and right pages' corners. */
  halves?: [Quad, Quad];
  /** Page px → photo px. */
  pageToPhoto: Mat3;
  /** Page-sized masks. */
  ink: Uint8Array;
  rules: Uint8Array;
  showThrough: Uint8Array;
  /** Page px covered by the hand. */
  hand: Uint8Array;
  crayons: CrayonTruth[];
  rule: { pitch: number; first: number; width: number };
}

export interface SynthNotebook {
  photo: Rgba;
  truth: SynthTruth;
}

// ── Drawing on a float page ──────────────────────────────────────────────────

class Canvas {
  readonly px: Float32Array;
  readonly ink: Uint8Array;
  readonly rules: Uint8Array;
  constructor(readonly w: number, readonly h: number) {
    this.px = new Float32Array(w * h * 3);
    this.ink = new Uint8Array(w * h);
    this.rules = new Uint8Array(w * h);
  }
  blend(x: number, y: number, c: RGB, a: number, kind: 'ink' | 'rule' | 'none' = 'ink') {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || a <= 0) return;
    const i = (y * this.w + x) * 3;
    const t = Math.min(1, a);
    this.px[i] += (c[0] - this.px[i]) * t;
    this.px[i + 1] += (c[1] - this.px[i + 1]) * t;
    this.px[i + 2] += (c[2] - this.px[i + 2]) * t;
    if (t > 0.3) {
      if (kind === 'ink') this.ink[y * this.w + x] = 1;
      else if (kind === 'rule') this.rules[y * this.w + x] = 1;
    }
  }
  multiply(x: number, y: number, f: number) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 3;
    this.px[i] *= f;
    this.px[i + 1] *= f;
    this.px[i + 2] *= f;
  }
  /** A round-capped stroke. */
  line(x0: number, y0: number, x1: number, y1: number, width: number, c: RGB, kind: 'ink' | 'rule' = 'ink') {
    const r = width / 2 + 1;
    const minX = Math.floor(Math.min(x0, x1) - r);
    const maxX = Math.ceil(Math.max(x0, x1) + r);
    const minY = Math.floor(Math.min(y0, y1) - r);
    const maxY = Math.ceil(Math.max(y0, y1) + r);
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len2 = dx * dx + dy * dy || 1;
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        const t = clamp(((x + 0.5 - x0) * dx + (y + 0.5 - y0) * dy) / len2, 0, 1);
        const d = Math.hypot(x + 0.5 - (x0 + dx * t), y + 0.5 - (y0 + dy * t));
        this.blend(x, y, c, width / 2 + 0.5 - d, kind);
      }
    }
  }
  polyline(pts: Pt[], width: number, c: RGB) {
    for (let i = 1; i < pts.length; i += 1) this.line(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], width, c);
  }
  arc(cx: number, cy: number, r: number, a0: number, a1: number, width: number, c: RGB) {
    const steps = Math.max(8, Math.ceil(Math.abs(a1 - a0) * r / 3));
    const pts: Pt[] = [];
    for (let i = 0; i <= steps; i += 1) {
      const a = a0 + ((a1 - a0) * i) / steps;
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
    this.polyline(pts, width, c);
  }
  dot(cx: number, cy: number, r: number, c: RGB) {
    for (let y = Math.floor(cy - r - 1); y <= Math.ceil(cy + r + 1); y += 1) {
      for (let x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r + 1); x += 1) this.blend(x, y, c, r + 0.5 - Math.hypot(x + 0.5 - cx, y + 0.5 - cy));
    }
  }
}

/** Crayon hatching (diagonal waxy strokes with gaps) inside a region; returns sample points on stroke centres. */
const hatch = (cv: Canvas, inside: (x: number, y: number) => boolean, box: [number, number, number, number], c: RGB, rand: () => number, edge: (x: number, y: number) => number): Pt[] => {
  const spacing = 6.4;
  const width = 4.6;
  const samples: Pt[] = [];
  const [x0, y0, x1, y1] = box;
  for (let y = Math.floor(y0); y <= Math.ceil(y1); y += 1) {
    for (let x = Math.floor(x0); x <= Math.ceil(x1); x += 1) {
      if (!inside(x + 0.5, y + 0.5)) continue;
      const s = ((x + 0.5 + y + 0.5) / Math.SQRT2) % spacing;
      const d = Math.abs(s - spacing / 2);
      const a = width / 2 + 0.5 - d;
      if (a <= 0) continue;
      // Wax texture: a few levels of variation, never a colour shift.
      const k = 1 + (rand() - 0.5) * 0.04;
      cv.blend(x, y, [c[0] * k, c[1] * k, c[2] * k], a);
      if (d < 0.4 && edge(x + 0.5, y + 0.5) > 7 && rand() < 0.12) samples.push([x + 0.5, y + 0.5]);
    }
  }
  return samples;
};

/** An invented marker "letter": two or three strokes in a box. */
const glyph = (cv: Canvas, x: number, y: number, w: number, h: number, width: number, rand: () => number) => {
  const kind = Math.floor(rand() * 4);
  if (kind === 0) {
    cv.line(x, y, x, y + h, width, MARKER);
    cv.arc(x + w * 0.35, y + h * 0.28, w * 0.4, -Math.PI / 2, Math.PI / 2, width, MARKER);
  } else if (kind === 1) {
    cv.line(x, y + h, x + w / 2, y, width, MARKER);
    cv.line(x + w / 2, y, x + w, y + h, width, MARKER);
    cv.line(x + w * 0.25, y + h * 0.6, x + w * 0.75, y + h * 0.6, width, MARKER);
  } else if (kind === 2) {
    cv.arc(x + w / 2, y + h / 2, Math.min(w, h) / 2, 0.4, Math.PI * 2 - 0.4, width, MARKER);
  } else {
    cv.line(x, y, x + w, y, width, MARKER);
    cv.line(x + w / 2, y, x + w / 2, y + h, width, MARKER);
  }
};

/** An invented handwritten "word" (small loops and ascenders). */
const word = (cv: Canvas, x: number, base: number, len: number, xh: number, width: number, c: RGB, rand: () => number) => {
  const pts: Pt[] = [];
  let px = x;
  while (px < x + len) {
    const up = rand() < 0.25 ? xh * 1.9 : xh;
    pts.push([px, base], [px + xh * 0.25, base - up], [px + xh * 0.5, base]);
    px += xh * 0.55;
  }
  cv.polyline(pts, width, c);
};

const renderPage = (w: number, h: number, kind: 'cover' | 'text', rand: () => number, opts: { showThrough: boolean; crease: boolean }) => {
  const cv = new Canvas(w, h);
  for (let i = 0; i < w * h; i += 1) {
    const g = (rand() - 0.5) * 2;
    cv.px[i * 3] = PAPER[0] + g;
    cv.px[i * 3 + 1] = PAPER[1] + g;
    cv.px[i * 3 + 2] = PAPER[2] + g;
  }
  const pitch = h * 0.042;
  const first = h * 0.12;
  const ruleW = Math.max(1.6, h * 0.0028);
  for (let y = first; y < h - pitch * 0.4; y += pitch) cv.line(-2, y, w + 2, y, ruleW, RULE, 'rule');
  cv.line(w * 0.12, -2, w * 0.12, h + 2, Math.max(1.6, w * 0.003), MARGIN, 'rule');

  const showThrough = new Uint8Array(w * h);
  const crayons: CrayonTruth[] = [];
  const stroke = w * 0.012;
  if (kind === 'cover') {
    // Big marker "title" letters.
    const gw = w * 0.085;
    for (let i = 0; i < 6; i += 1) glyph(cv, w * 0.2 + i * gw * 1.3, h * 0.08, gw, h * 0.1, w * 0.014, rand);
    const figure = (cx: number, color: keyof typeof CRAYONS, pony: 1 | -1) => {
      const headY = h * 0.36;
      const r = w * 0.06;
      // Dress: a trapezoid filled with crayon, outlined in marker.
      const top = headY + r * 1.15;
      const bottom = h * 0.62;
      const halfTop = w * 0.04;
      const halfBottom = w * 0.095;
      const inside = (x: number, y: number) => {
        if (y < top || y > bottom) return false;
        const t = (y - top) / (bottom - top);
        return Math.abs(x - cx) < halfTop + (halfBottom - halfTop) * t;
      };
      const edgeDist = (x: number, y: number) => {
        const t = (y - top) / (bottom - top);
        const half = halfTop + (halfBottom - halfTop) * t;
        return Math.min(y - top, bottom - y, half - Math.abs(x - cx));
      };
      const samples = hatch(cv, inside, [cx - halfBottom, top, cx + halfBottom, bottom], CRAYONS[color], rand, edgeDist);
      crayons.push({ name: color, color: CRAYONS[color], samples });
      cv.polyline(
        [
          [cx - halfTop, top],
          [cx + halfTop, top],
          [cx + halfBottom, bottom],
          [cx - halfBottom, bottom],
          [cx - halfTop, top]
        ],
        stroke,
        MARKER
      );
      cv.arc(cx, headY, r, 0, Math.PI * 2, stroke, MARKER);
      cv.dot(cx - r * 0.35, headY - r * 0.1, r * 0.12, MARKER);
      cv.dot(cx + r * 0.35, headY - r * 0.1, r * 0.12, MARKER);
      cv.arc(cx, headY + r * 0.1, r * 0.45, 0.3, Math.PI - 0.3, stroke * 0.6, MARKER);
      cv.arc(cx + pony * r * 1.2, headY - r * 0.2, r * 0.8, pony > 0 ? -Math.PI / 2 : Math.PI / 2, pony > 0 ? Math.PI * 0.2 : Math.PI * 0.8, stroke, MARKER);
      cv.line(cx - halfTop, top + 10, cx - w * 0.13, h * 0.5, stroke, MARKER);
      cv.line(cx + halfTop, top + 10, cx + w * 0.13, h * 0.5, stroke, MARKER);
      cv.line(cx - w * 0.04, bottom, cx - w * 0.05, h * 0.72, stroke, MARKER);
      cv.line(cx + w * 0.04, bottom, cx + w * 0.05, h * 0.72, stroke, MARKER);
    };
    figure(w * 0.33, 'red', -1);
    figure(w * 0.62, 'blue', 1);
    // A car (yellow) and a flag (green).
    const car = { x0: w * 0.72, x1: w * 0.92, y0: h * 0.66, y1: h * 0.76 };
    const carSamples = hatch(
      cv,
      (x, y) => x > car.x0 && x < car.x1 && y > car.y0 && y < car.y1,
      [car.x0, car.y0, car.x1, car.y1],
      CRAYONS.yellow,
      rand,
      (x, y) => Math.min(x - car.x0, car.x1 - x, y - car.y0, car.y1 - y)
    );
    crayons.push({ name: 'yellow', color: CRAYONS.yellow, samples: carSamples });
    cv.polyline(
      [
        [car.x0, car.y0],
        [car.x1, car.y0],
        [car.x1, car.y1],
        [car.x0, car.y1],
        [car.x0, car.y0]
      ],
      stroke,
      MARKER
    );
    cv.arc(car.x0 + w * 0.04, car.y1 + 4, w * 0.025, 0, Math.PI * 2, stroke, MARKER);
    cv.arc(car.x1 - w * 0.04, car.y1 + 4, w * 0.025, 0, Math.PI * 2, stroke, MARKER);
    const flag = { x: w * 0.16, y0: h * 0.62, y1: h * 0.82 };
    const flagInside = (x: number, y: number) => x > flag.x && y > flag.y0 && y < flag.y0 + h * 0.08 && x < flag.x + w * 0.12 * (1 - (y - flag.y0) / (h * 0.08)) * 2;
    const flagSamples = hatch(cv, flagInside, [flag.x, flag.y0, flag.x + w * 0.24, flag.y0 + h * 0.08], CRAYONS.green, rand, (x, y) => (flagInside(x - 8, y) && flagInside(x + 8, y) && flagInside(x, y - 8) && flagInside(x, y + 8) ? 9 : 0));
    crayons.push({ name: 'green', color: CRAYONS.green, samples: flagSamples });
    cv.line(flag.x, flag.y0, flag.x, flag.y1, stroke, MARKER);
    // The by-line: small handwriting near the bottom.
    word(cv, w * 0.55, h * 0.9, w * 0.25, h * 0.016, w * 0.005, MARKER, rand);
  } else {
    // Handwriting on the rules; every third line runs off the right edge.
    for (let row = 1; row < 11; row += 1) {
      const base = first + row * pitch - pitch * 0.12;
      let x = w * 0.15;
      const end = row % 3 === 0 ? w + w * 0.05 : w * (0.78 + rand() * 0.14);
      while (x < end) {
        const len = w * (0.05 + rand() * 0.08);
        word(cv, x, base, len, pitch * 0.38, w * 0.0055, MARKER, rand);
        x += len + w * 0.03;
      }
    }
  }
  if (opts.showThrough) {
    // The other side's writing, mirrored and faint, where this side has none.
    const sub = new Canvas(w, h);
    sub.px.fill(255);
    const y0 = kind === 'cover' ? 0.81 : 0.62;
    const y1 = kind === 'cover' ? 0.86 : 0.86;
    for (let base = h * y0; base < h * y1; base += pitch) {
      let x = w * 0.18;
      while (x < w * 0.5) {
        const len = w * (0.04 + rand() * 0.06);
        word(sub, x, base, len, pitch * 0.34, w * 0.005, [0, 0, 0], rand);
        x += len + w * 0.03;
      }
    }
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const m = sub.px[(y * w + (w - 1 - x)) * 3] / 255; // mirrored
        if (m >= 0.999) continue;
        const f = 1 - (1 - m) * 0.12;
        cv.multiply(x, y, f);
        if (f < 0.985 && !cv.ink[y * w + x] && !cv.rules[y * w + x]) showThrough[y * w + x] = 1;
      }
    }
  }
  if (opts.crease) {
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const lineY = h * 0.55 - (x / w) * h * 0.06;
        const d = y + 0.5 - lineY;
        if (Math.abs(d) < 3) cv.multiply(x, y, 0.975);
        else if (d > 3 && d < 6) cv.multiply(x, y, 1.008);
      }
    }
  }
  const page = makeImage(w, h);
  for (let i = 0; i < w * h; i += 1) {
    page.data[i * 4] = cv.px[i * 3];
    page.data[i * 4 + 1] = cv.px[i * 3 + 1];
    page.data[i * 4 + 2] = cv.px[i * 3 + 2];
  }
  return { page, ink: cv.ink, rules: cv.rules, showThrough, crayons, rule: { pitch, first, width: ruleW } };
};

const DEFAULT_QUAD: Quad = [
  [0.15, 0.09],
  [0.85, 0.12],
  [0.89, 0.86],
  [0.11, 0.84]
];

/** A seeded synthetic photo of a notebook page and its ground truth. */
export function synthNotebook(opts: SynthOptions = {}): SynthNotebook {
  const rand = seededRandom(opts.seed ?? 1);
  const kind = opts.kind ?? 'cover';
  const PW = opts.photo?.w ?? 900;
  const PH = opts.photo?.h ?? 1200;
  const spread = !!opts.spread;
  const pageW = opts.page?.w ?? 600;
  const pageH = opts.page?.h ?? Math.round(600 / (8.5 / 11));
  const showThrough = opts.showThrough ?? true;
  const crease = opts.crease ?? true;
  const left = renderPage(pageW, pageH, kind, rand, { showThrough, crease });
  const right = spread ? renderPage(pageW, pageH, kind, rand, { showThrough, crease }) : null;
  const sheetW = spread ? pageW * 2 : pageW;
  let quad: Quad = opts.quad ?? (spread
    ? [
        [0.04, 0.24],
        [0.96, 0.26],
        [0.97, 0.76],
        [0.03, 0.74]
      ]
    : DEFAULT_QUAD);
  if (opts.cutRight) {
    quad = [
      [0.22, 0.1],
      [1.08, 0.12],
      [1.1, 0.86],
      [0.2, 0.84]
    ];
  }
  const toPhoto = homography(
    [
      [0, 0],
      [sheetW, 0],
      [sheetW, pageH],
      [0, pageH]
    ],
    quad.map(([x, y]) => [x * PW, y * PH] as Pt)
  )!;
  const toPage = invert(toPhoto)!;
  const crumple = (opts.crumple ?? 0.004) * pageH;
  const shadow = opts.shadow ?? 0.3;
  const photo = makeImage(PW, PH);
  const rgb = [0, 0, 0];
  const handOn = opts.hand ?? !spread;
  const facing = opts.facing ?? !spread;
  const handMask = new Uint8Array(pageW * pageH);
  const inHand = (u: number, v: number) => {
    const ex = (u - sheetW * 0.62) / (pageW * 0.09);
    const ey = (v - pageH * 1.03) / (pageH * 0.06);
    const thumb = Math.hypot((u - sheetW * 0.56) / (pageW * 0.03), (v - pageH * 0.985) / (pageH * 0.03)) < 1;
    let finger = false;
    if (opts.finger) {
      // A capsule from below the page's bottom edge to the fingertip.
      const fx = opts.finger[0] * sheetW;
      const fy = opts.finger[1] * pageH;
      const bx = fx;
      const by = pageH * 1.08;
      const t = clamp((v - fy) / (by - fy), 0, 1);
      finger = Math.hypot(u - (fx + (bx - fx) * t), v - (fy + (by - fy) * t)) < pageW * 0.035;
    }
    return (handOn && (ex * ex + ey * ey < 1 || thumb)) || finger;
  };
  for (let y = 0; y < PH; y += 1) {
    for (let x = 0; x < PW; x += 1) {
      let [u, v] = applyH(toPage, x + 0.5, y + 0.5);
      // Crumple: a smooth displacement that vanishes at the page's edges.
      if (u > 0 && u < sheetW && v > 0 && v < pageH) {
        const su = Math.sin((Math.PI * u) / sheetW);
        const sv = Math.sin((Math.PI * v) / pageH);
        u -= crumple * Math.sin((2 * Math.PI * v) / pageH * 1.3 + 0.7) * sv * su;
        v -= crumple * Math.sin((2 * Math.PI * u) / sheetW * 1.1 + 0.3) * su * sv;
      }
      let col: number[] | null = null;
      if (u >= 0 && u < sheetW && v >= 0 && v < pageH) {
        const src = spread && u >= pageW ? right!.page : left.page;
        const uu = spread && u >= pageW ? u - pageW : u;
        if (sampleBilinear(src, uu - 0.5, v - 0.5, rgb)) col = [rgb[0], rgb[1], rgb[2]];
        if (col && spread) {
          // A soft spine: the pages curve into the binding.
          const ds = Math.abs(u - pageW) / (pageW * 0.03);
          if (ds < 1) {
            const f = 0.74 + 0.26 * ds * ds;
            col = col.map((c) => c * f);
          }
        }
      } else if (facing && u < 0 && u > -pageW * 0.12 && v > -pageH * 0.01 && v < pageH * 1.005) {
        // The facing page, across a dark gutter.
        col = u > -pageW * 0.018 ? [70, 66, 62] : [PAPER[0] * 0.92, PAPER[1] * 0.92, PAPER[2] * 0.92];
      }
      if (!col) {
        // Wood floor.
        const s = Math.sin(0.045 * (x + 18 * Math.sin(0.011 * y))) * 0.6 + (rand() - 0.5) * 0.5;
        col = [150 + 24 * s, 104 + 17 * s, 66 + 11 * s];
      }
      if ((handOn || opts.finger) && inHand(u, v)) {
        const shade = 0.92 + 0.08 * Math.sin(u * 0.05);
        col = [226 * shade, 178 * shade, 150 * shade];
        if (u >= 0 && u < sheetW && v >= 0 && v < pageH) {
          const pu = Math.floor(spread && u >= pageW ? u - pageW : u);
          const pv = Math.floor(v);
          if (pu >= 0 && pu < pageW && pv >= 0 && pv < pageH) handMask[pv * pageW + pu] = 1;
        }
      }
      // The light falls off toward the bottom right.
      const f = 1 - shadow * ((x / PW) * 0.7 + (y / PH) * 0.3);
      const p = (y * PW + x) * 4;
      photo.data[p] = col[0] * f;
      photo.data[p + 1] = col[1] * f;
      photo.data[p + 2] = col[2] * f;
    }
  }
  const truth: SynthTruth = {
    page: left.page,
    quad,
    pageToPhoto: toPhoto,
    ink: left.ink,
    rules: left.rules,
    showThrough: left.showThrough,
    hand: handMask,
    crayons: left.crayons,
    rule: left.rule
  };
  if (spread) {
    const mid = (t: number): Pt => {
      const [px, py] = applyH(toPhoto, pageW, t * pageH);
      return [px / PW, py / PH];
    };
    truth.halves = [
      [quad[0], mid(0), mid(1), quad[3]],
      [mid(0), quad[1], quad[2], mid(1)]
    ];
  }
  return { photo, truth };
}
