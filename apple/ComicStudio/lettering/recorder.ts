// A canvas that writes down what is drawn on it.
//
// The web draws a comic's letters, frames, overlays and page designs through its canvas renderers
// (components/comicstudio/export/canvasDraw.ts and plateDraw.ts, compose/composeCanvas.ts, shared/comic/composition/
// plate.ts) on a CanvasRenderingContext2D. This is one, as far as those go: it keeps the canvas's state (matrix, alpha,
// styles, clips) and turns every fill, stroke, text and picture into one finished command that needs no state to be
// drawn. The app's painter (ComicStudio/Lettering/LetterPainter.swift) draws the commands;
// ComicStudio/Kit/Lettering/LetterDrawing.swift reads them and says what each field is.
//
// Anything it does not know (another method, a style, a paint, a path command) makes the whole drawing fail: a page that
// cannot be drawn exactly is not drawn.

export type Matrix = [number, number, number, number, number, number];
/** Path numbers: 0 x y (move), 1 x y (line), 2 x1 y1 x y (quadratic), 3 x1 y1 x2 y2 x y (cubic), 4 (close). */
export type PathNumbers = number[];
type Colour = [number, number, number, number];
interface Gradient {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stops: [number, ...Colour][];
}
export interface Clip {
  m?: Matrix;
  p: PathNumbers;
}
interface Placed {
  /** Matrix from the command's own space to the page's (absent: none). */
  m?: Matrix;
  /** Everything outside any of these is left alone. */
  clip?: Clip[];
}
/** How a command is mixed with what is under it (absent: laid over it). */
export type Blend = 'multiply' | 'screen' | 'overlay';
interface Painted extends Placed {
  b?: Blend;
  /** One of the two: a colour (red, green, blue 0…255 and opacity 0…1), or a gradient with its opacity. */
  c?: Colour;
  g?: Gradient;
  a?: number;
}
export type Command =
  | (Painted & { k: 'fill'; p: PathNumbers; even?: true })
  /** The part `s` (x, y, w, h as fractions) of the picture named `n`, onto a rectangle. */
  | (Placed & { k: 'picture'; n: string; s: [number, number, number, number]; x: number; y: number; w: number; h: number; a?: number; b?: Blend })
  | (Painted & { k: 'stroke'; p: PathNumbers; w: number; join: string; cap: string; dash?: number[] })
  | (Painted & TextPart & { k: 'text' })
  | (Painted & TextPart & { k: 'outline'; w: number; join: string })
  /** Cuts the path out of the layer it is in. */
  | (Placed & { k: 'cut'; p: PathNumbers })
  /** `list` drawn on a clear sheet of its own, then laid down once with opacity `a`, as far as the rectangle goes. */
  | (Omit<Placed, 'm'> & { k: 'layer'; x: number; y: number; w: number; h: number; a: number; b?: Blend; list: Command[] });
interface TextPart {
  t: string;
  font: string;
  size: number;
  weight: number;
  italic?: true;
  x: number;
  y: number;
  /** Which part of the text's width lies before `x`: 0, 0.5 or 1. */
  at: number;
  rtl?: true;
  /** Room added after every letter. */
  gap?: number;
}

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
/** Three decimals of a unit is less than a hundredth of a pixel on the sharpest page. */
const r3 = (n: number) => Math.round(n * 1000) / 1000 || 0;
/** Matrices keep more: their numbers are multiplied. */
export const r6 = (n: number) => Math.round(n * 1e6) / 1e6 || 0;

export const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5]
];

// ── Paths ─────────────────────────────────────────────────────────────────────

const COUNTS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

/** How many numbers each path command takes, itself included. */
const STEP = [3, 3, 5, 7, 1];
/** A path as it is written down: placed by `m`, three decimals unless `round` says otherwise. */
const written = (p: PathNumbers, m?: Matrix, round = r3): PathNumbers => {
  const out: PathNumbers = [];
  for (let i = 0; i < p.length; i += STEP[p[i]]) {
    out.push(p[i]);
    for (let k = i + 1; k < i + STEP[p[i]]; k += 2) {
      const [x, y] = m ? [m[0] * p[k] + m[2] * p[k + 1] + m[4], m[1] * p[k] + m[3] * p[k + 1] + m[5]] : [p[k], p[k + 1]];
      out.push(round(x), round(y));
    }
  }
  return out;
};

/** An SVG arc as cubics of at most an eighth of a turn (off by less than 1/200 000 of the radius). */
function arc(out: PathNumbers, x0: number, y0: number, rxIn: number, ryIn: number, turn: number, large: boolean, sweep: boolean, x: number, y: number) {
  if (x0 === x && y0 === y) return;
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (!rx || !ry) {
    out.push(1, x, y);
    return;
  }
  const phi = (turn * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (x0 - x) / 2;
  const dy = (y0 - y) / 2;
  const px = cos * dx + sin * dy;
  const py = -sin * dx + cos * dy;
  const over = (px * px) / (rx * rx) + (py * py) / (ry * ry);
  if (over > 1) {
    rx *= Math.sqrt(over);
    ry *= Math.sqrt(over);
  }
  const rest = rx * rx * py * py + ry * ry * px * px;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - rest) / rest));
  const cxp = (k * rx * py) / ry;
  const cyp = (-k * ry * px) / rx;
  const cx = cos * cxp - sin * cyp + (x0 + x) / 2;
  const cy = sin * cxp + cos * cyp + (y0 + y) / 2;
  const start = Math.atan2((py - cyp) / ry, (px - cxp) / rx);
  let sweepBy = Math.atan2((-py - cyp) / ry, (-px - cxp) / rx) - start;
  if (sweep && sweepBy < 0) sweepBy += 2 * Math.PI;
  if (!sweep && sweepBy > 0) sweepBy -= 2 * Math.PI;
  const parts = Math.max(1, Math.ceil(Math.abs(sweepBy) / (Math.PI / 4) - 1e-9));
  const step = sweepBy / parts;
  const t = (4 / 3) * Math.tan(step / 4);
  const at = (ux: number, uy: number) => [cx + cos * rx * ux - sin * ry * uy, cy + sin * rx * ux + cos * ry * uy];
  for (let i = 0; i < parts; i += 1) {
    const a = start + i * step;
    const b = a + step;
    out.push(3, ...at(Math.cos(a) - t * Math.sin(a), Math.sin(a) + t * Math.cos(a)), ...at(Math.cos(b) + t * Math.sin(b), Math.sin(b) - t * Math.cos(b)));
    if (i === parts - 1) out.push(x, y);
    else out.push(...at(Math.cos(b), Math.sin(b)));
  }
}

/** SVG path data as absolute moves, lines, curves and closes. */
export function pathNumbers(d: string): PathNumbers {
  const out: PathNumbers = [];
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? [];
  let i = 0;
  let command = '';
  let [x, y, sx, sy] = [0, 0, 0, 0];
  /** The last control point, for the smooth commands. */
  let [lx, ly] = [0, 0];
  let last = '';
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) {
      command = tokens[i];
      i += 1;
    } else if (!command || /[zZ]/.test(command)) throw new Error('path');
    const kind = command.toUpperCase();
    const count = COUNTS[kind];
    if (count === undefined || i + count > tokens.length) throw new Error('path');
    const n = tokens.slice(i, i + count).map(Number);
    if (n.some((v) => !Number.isFinite(v))) throw new Error('path');
    i += count;
    const relative = command !== kind;
    const ox = relative ? x : 0;
    const oy = relative ? y : 0;
    const cubic = (x1: number, y1: number, x2: number, y2: number, ex: number, ey: number) => {
      out.push(3, x1, y1, x2, y2, ex, ey);
      [x, y] = [ex, ey];
    };
    const quadratic = (qx: number, qy: number, ex: number, ey: number) => {
      out.push(2, qx, qy, ex, ey);
      [lx, ly, x, y] = [qx, qy, ex, ey];
    };
    switch (kind) {
      case 'M':
        [x, y] = [n[0] + ox, n[1] + oy];
        [sx, sy] = [x, y];
        out.push(0, x, y);
        // More pairs after a move are lines.
        command = relative ? 'l' : 'L';
        break;
      case 'L':
      case 'H':
      case 'V':
        if (kind !== 'V') x = n[0] + ox;
        if (kind !== 'H') y = n[kind === 'L' ? 1 : 0] + oy;
        out.push(1, x, y);
        break;
      case 'C':
        [lx, ly] = [n[2] + ox, n[3] + oy];
        cubic(n[0] + ox, n[1] + oy, lx, ly, n[4] + ox, n[5] + oy);
        break;
      case 'S': {
        const [fx, fy] = /[CS]/.test(last) ? [2 * x - lx, 2 * y - ly] : [x, y];
        [lx, ly] = [n[0] + ox, n[1] + oy];
        cubic(fx, fy, lx, ly, n[2] + ox, n[3] + oy);
        break;
      }
      case 'Q':
        quadratic(n[0] + ox, n[1] + oy, n[2] + ox, n[3] + oy);
        break;
      case 'T': {
        const [fx, fy] = /[QT]/.test(last) ? [2 * x - lx, 2 * y - ly] : [x, y];
        quadratic(fx, fy, n[0] + ox, n[1] + oy);
        break;
      }
      case 'A':
        arc(out, x, y, n[0], n[1], n[2], !!n[3], !!n[4], n[5] + ox, n[6] + oy);
        [x, y] = [n[5] + ox, n[6] + oy];
        break;
      case 'Z':
        [x, y] = [sx, sy];
        out.push(4);
        break;
    }
    last = kind;
  }
  if (out.length && out[0] !== 0) throw new Error('path');
  return out;
}

/** The same commands, their sheet laid down by `by` (which only moves and scales). */
const placedBy = (list: Command[], by: Matrix): Command[] => {
  const shift = <T extends { m?: Matrix }>(one: T): T => ({ ...one, m: multiply(by, one.m ?? IDENTITY).map(r6) as Matrix });
  return list.map((one) => {
    const clip = one.clip ? { clip: one.clip.map(shift) } : {};
    return one.k === 'layer' ? { ...one, ...clip, ...rectBy(one, by), list: placedBy(one.list, by) } : { ...shift(one), ...clip };
  });
};
const rectBy = (r: { x: number; y: number; w: number; h: number }, by: Matrix) => ({ x: r3(by[0] * r.x + by[4]), y: r3(by[3] * r.y + by[5]), w: r3(by[0] * r.w), h: r3(by[3] * r.h) });

/** What `makePath` gives the web's renderer in place of a Path2D. */
export class RecordedPath {
  constructor(readonly numbers: PathNumbers) {}
}

/** A picture by its name in the document. It is 1 by 1, so the part of it that is drawn comes as fractions. */
export class NamedPicture {
  constructor(readonly name: string) {}
}

// ── Paints ────────────────────────────────────────────────────────────────────

class RecordedGradient {
  readonly stops: [number, ...Colour][] = [];
  constructor(readonly line: [number, number, number, number]) {}
  addColorStop(offset: number, colour: string) {
    this.stops.push([r3(offset), ...parseColour(colour)]);
  }
}

function parseColour(value: string): Colour {
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(value.trim())?.[1];
  if (hex) {
    const full = hex.length < 6 ? [...hex].map((c) => c + c).join('') : hex;
    const at = (i: number) => parseInt(full.slice(i, i + 2), 16);
    return [at(0), at(2), at(4), full.length === 8 ? r3(at(6) / 255) : 1];
  }
  const parts = /^rgba?\(([^)]*)\)$/i.exec(value.trim())?.[1].split(',').map(Number);
  if (!parts || parts.length < 3 || parts.length > 4 || parts.some((n) => !Number.isFinite(n))) throw new Error('colour');
  return [parts[0], parts[1], parts[2], parts[3] ?? 1];
}

const FONT = /^(italic )?(\d{3}) (\d+(?:\.\d+)?)px (?:"([^"]+)"|([^",]+))/;

// ── The canvas ────────────────────────────────────────────────────────────────

interface State {
  m: Matrix;
  clip: Clip[];
  globalAlpha: number;
  globalCompositeOperation: string;
  fillStyle: string | RecordedGradient;
  strokeStyle: string | RecordedGradient;
  lineWidth: number;
  lineJoin: string;
  lineCap: string;
  dash: number[];
  font: string;
  textAlign: string;
  textBaseline: string;
  direction: string;
  letterSpacing: string;
}

const START: State = {
  m: IDENTITY,
  clip: [],
  globalAlpha: 1,
  globalCompositeOperation: 'source-over',
  fillStyle: '#000000',
  strokeStyle: '#000000',
  lineWidth: 1,
  lineJoin: 'miter',
  lineCap: 'butt',
  dash: [],
  font: '400 10px sans-serif',
  textAlign: 'start',
  textBaseline: 'alphabetic',
  direction: 'ltr',
  letterSpacing: '0px'
};

/** Whether something on the page could not be written down. The web's renderer skips what throws, so it is kept here. */
export interface Trouble {
  reason?: string;
}

/** Nothing the web draws comes near these; a page over them is not drawn. */
const MOST_COMMANDS = 20_000;
const DEEPEST_LAYER = 4;

export class RecordingCanvas {
  list: Command[] = [];
  readonly context: CanvasRenderingContext2D;
  private state: State = { ...START };
  private kept: State[] = [];
  private current: PathNumbers = [];

  constructor(
    readonly width: number,
    readonly height: number,
    private readonly trouble: Trouble,
    private readonly depth = 0
  ) {
    const methods = this.methods();
    const canvas = this;
    // Only what is listed here exists; anything else is trouble, not silence.
    this.context = new Proxy({} as CanvasRenderingContext2D, {
      has: (_t, key) => key in methods || key in START,
      get: (_t, key) => {
        if (key === 'canvas') return canvas;
        if (typeof key === 'string' && key in methods) return methods[key];
        if (typeof key === 'string' && key in START && key !== 'm' && key !== 'clip' && key !== 'dash') return canvas.state[key as keyof State];
        return canvas.fail(`read ${String(key)}`);
      },
      set: (_t, key, value) => {
        if (typeof key !== 'string' || !(key in START) || key === 'm' || key === 'clip' || key === 'dash') canvas.fail(`set ${String(key)}`);
        canvas.state = { ...canvas.state, [key as string]: value };
        return true;
      }
    });
  }

  private fail(reason: string): never {
    this.trouble.reason ??= reason;
    throw new Error(reason);
  }

  makePath = (d: string): Path2D => {
    try {
      return new RecordedPath(pathNumbers(d)) as unknown as Path2D;
    } catch {
      return this.fail('path');
    }
  };

  createLayer = (width: number, height: number) => {
    if (this.depth >= DEEPEST_LAYER) this.fail('layers');
    const layer = new RecordingCanvas(width, height, this.trouble, this.depth + 1);
    return { canvas: layer as unknown as HTMLCanvasElement, ctx: layer.context };
  };

  private placed(m = this.state.m): Placed {
    const isPlain = m.every((n, i) => Math.abs(n - IDENTITY[i]) < 1e-9);
    return { ...(isPlain ? {} : { m: m.map(r6) as Matrix }), ...(this.state.clip.length ? { clip: this.state.clip } : {}) };
  }

  private paint(style: string | RecordedGradient): Pick<Painted, 'c' | 'g' | 'a'> | null {
    const alpha = this.state.globalAlpha;
    if (typeof style === 'string') {
      let colour: Colour;
      try {
        colour = parseColour(style);
      } catch {
        return this.fail('colour');
      }
      colour[3] = r3(colour[3] * alpha);
      return colour[3] > 0 ? { c: colour } : null;
    }
    const [x1, y1, x2, y2] = style.line.map(r3);
    // A canvas paints nothing with a gradient that goes nowhere.
    if (!style.stops.length || (x1 === x2 && y1 === y2) || alpha <= 0) return null;
    return { g: { x1, y1, x2, y2, stops: style.stops }, ...(alpha < 1 ? { a: r3(alpha) } : {}) };
  }

  private add(command: Command) {
    if (this.list.length >= MOST_COMMANDS) this.fail('too much');
    this.list.push(command);
  }

  private blend(): { b?: Blend } {
    const mode = this.state.globalCompositeOperation;
    return mode === 'multiply' || mode === 'screen' || mode === 'overlay' ? { b: mode } : {};
  }

  private mode(): 'draw' | 'cut' {
    const mode = this.state.globalCompositeOperation;
    if (mode === 'source-over' || this.blend().b) return 'draw';
    return mode === 'destination-out' && this.depth > 0 ? 'cut' : this.fail(mode);
  }

  /** The state's space is a small one laid over much of the page (a unit square, most often). */
  private enlarges(): boolean {
    const { m } = this.state;
    return Math.abs(m[0] * m[3] - m[1] * m[2]) > 100;
  }

  private fillPath(whole: PathNumbers, rule?: unknown) {
    if (!whole.length) return;
    if (rule !== undefined && rule !== 'evenodd') this.fail('rule');
    // A shape drawn in a unit square and enlarged would lose its edges to rounding: it is written in the page's units.
    const { m, fillStyle } = this.state;
    const enlarged = this.enlarges();
    // A gradient's places are in the shape's space, and nothing draws one enlarged.
    if (enlarged && typeof fillStyle !== 'string') this.fail('gradient');
    const p = written(whole, enlarged ? m : undefined);
    const even = rule ? { even: true as const } : {};
    const placed = enlarged ? this.placed(IDENTITY) : this.placed();
    if (this.mode() === 'cut') {
      if (fillStyle !== '#000000' || this.state.globalAlpha !== 1 || rule) this.fail('cut');
      return this.add({ k: 'cut', p, ...placed });
    }
    const paint = this.paint(fillStyle);
    if (paint) this.add({ k: 'fill', p, ...even, ...paint, ...this.blend(), ...placed });
  }

  private strokePath(whole: PathNumbers) {
    if (!whole.length) return;
    if (this.mode() === 'cut') this.fail('cut');
    // A line is as wide as its space makes it, so an enlarged one stays there and keeps more decimals.
    const round = this.enlarges() ? r6 : r3;
    const p = written(whole, undefined, round);
    const { strokeStyle, lineWidth, lineJoin, lineCap, dash } = this.state;
    if (typeof strokeStyle !== 'string') this.fail('stroke');
    const paint = this.paint(strokeStyle);
    if (!paint) return;
    // An odd list repeats itself, and one without any length is no dash at all.
    const lengths = (dash.length % 2 ? [...dash, ...dash] : dash).map(round);
    this.add({
      k: 'stroke', p, ...paint, ...this.blend(), w: round(lineWidth), join: lineJoin, cap: lineCap,
      ...(lengths.some((n) => n > 0) ? { dash: lengths } : {}), ...this.placed()
    });
  }

  private text(kind: 'text' | 'outline', raw: string, x: number, y: number) {
    if (this.mode() === 'cut' || this.blend().b || this.state.textBaseline !== 'alphabetic') this.fail('text');
    const font = FONT.exec(this.state.font);
    if (!font) return this.fail('font');
    const t = String(raw).replace(/[\t\n\f\r]/g, ' ');
    if (!t.trim()) return;
    const style = kind === 'text' ? this.state.fillStyle : this.state.strokeStyle;
    if (kind === 'outline' && typeof style !== 'string') this.fail('stroke');
    const paint = this.paint(style);
    if (!paint) return;
    const rtl = this.state.direction === 'rtl';
    const align = this.state.textAlign;
    const at = align === 'center' ? 0.5 : align === 'left' ? 0 : align === 'right' ? 1 : (align === 'end') !== rtl ? 1 : 0;
    if (!['start', 'center', 'end', 'left', 'right'].includes(align)) this.fail('align');
    const gap = parseFloat(this.state.letterSpacing);
    if (!Number.isFinite(gap)) this.fail('spacing');
    const part: TextPart = {
      t, font: font[4] ?? font[5], size: Number(font[3]), weight: Number(font[2]), ...(font[1] ? { italic: true as const } : {}),
      x: r3(x), y: r3(y), at, ...(rtl ? { rtl: true as const } : {}), ...(gap ? { gap: r3(gap) } : {})
    };
    if (kind === 'text') this.add({ k: 'text', ...part, ...paint, ...this.placed() });
    else {
      if (this.state.dash.some((n) => n > 0)) this.fail('dash');
      this.add({ k: 'outline', ...part, ...paint, w: r3(this.state.lineWidth), join: this.state.lineJoin, ...this.placed() });
    }
  }

  private methods(): Record<string, unknown> {
    const by = (n: Matrix) => {
      this.state = { ...this.state, m: multiply(this.state.m, n) };
    };
    const of = (path?: unknown): PathNumbers => (path instanceof RecordedPath ? path.numbers : path === undefined ? this.current : this.fail('path'));
    return {
      save: () => {
        this.kept.push(this.state);
      },
      restore: () => {
        this.state = this.kept.pop() ?? this.state;
      },
      getTransform: () => {
        const [a, b, c, d, e, f] = this.state.m;
        return { a, b, c, d, e, f };
      },
      setTransform: (...n: number[]) => {
        if (n.length !== 6) this.fail('matrix');
        this.state = { ...this.state, m: n as Matrix };
      },
      transform: (...n: number[]) => by(n as Matrix),
      translate: (x: number, y: number) => by([1, 0, 0, 1, x, y]),
      scale: (x: number, y: number) => by([x, 0, 0, y, 0, 0]),
      rotate: (a: number) => by([Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]),
      clip: (path?: unknown) => {
        const p = of(path);
        const { m } = this.placed();
        this.state = { ...this.state, clip: [...this.state.clip, { ...(m ? { m } : {}), p: written(p) }] };
      },
      setLineDash: (dash: number[]) => {
        this.state = { ...this.state, dash: [...dash] };
      },
      createLinearGradient: (x1: number, y1: number, x2: number, y2: number) => new RecordedGradient([x1, y1, x2, y2]),
      beginPath: () => {
        this.current = [];
      },
      rect: (x: number, y: number, w: number, h: number) => {
        this.current = [...this.current, 0, x, y, 1, x + w, y, 1, x + w, y + h, 1, x, y + h, 4];
      },
      arc: (x: number, y: number, r: number, from: number, to: number) => {
        // The web only draws whole circles.
        if (this.current.length || Math.abs(to - from - 2 * Math.PI) > 1e-9) this.fail('arc');
        this.current = pathNumbers(`M${x + r} ${y}A${r} ${r} 0 0 1 ${x - r} ${y}A${r} ${r} 0 0 1 ${x + r} ${y}Z`);
      },
      moveTo: (x: number, y: number) => {
        this.current = [...this.current, 0, x, y];
      },
      lineTo: (x: number, y: number) => {
        this.current = [...this.current, 1, x, y];
      },
      quadraticCurveTo: (x1: number, y1: number, x: number, y: number) => {
        this.current = [...this.current, 2, x1, y1, x, y];
      },
      closePath: () => {
        this.current = [...this.current, 4];
      },
      fillRect: (x: number, y: number, w: number, h: number) => this.fillPath([0, x, y, 1, x + w, y, 1, x + w, y + h, 1, x, y + h, 4]),
      fill: (path?: unknown, rule?: unknown) => (typeof path === 'string' ? this.fillPath(this.current, path) : this.fillPath(of(path), rule)),
      stroke: (path?: unknown) => this.strokePath(of(path)),
      fillText: (t: string, x: number, y: number) => this.text('text', t, x, y),
      strokeText: (t: string, x: number, y: number) => this.text('outline', t, x, y),
      clearRect: (x: number, y: number) => {
        // How the web's renderers start a layer they used before.
        if (this.depth === 0 || x !== 0 || y !== 0 || this.state.clip.length || this.placed().m) this.fail('clear');
        this.list = [];
      },
      drawImage: (source: unknown, ...n: number[]) => {
        if (this.mode() === 'cut' || n.some((v) => !Number.isFinite(v))) return this.fail('image');
        const [dx, dy, dw, dh] = n.slice(-4);
        if (source instanceof NamedPicture) {
          if (n.length !== 4 && n.length !== 8) return this.fail('image');
          const [sx, sy, sw, sh] = n.length === 8 ? n : [0, 0, 1, 1];
          if (!(dw > 0 && dh > 0 && sw > 0 && sh > 0)) return this.fail('image');
          // A canvas leaves out what a part has beyond the picture, and the page's rounded parts can end a hair beyond it.
          const [left, top, right, bottom] = [Math.max(0, sx), Math.max(0, sy), Math.min(1, sx + sw), Math.min(1, sy + sh)];
          const [across, down] = [dw / sw, dh / sh];
          const part: [number, number, number, number] = [r6(left), r6(top), r6(right - left), r6(bottom - top)];
          const place = { x: r3(dx + (left - sx) * across), y: r3(dy + (top - sy) * down), w: r3((right - left) * across), h: r3((bottom - top) * down) };
          const a = r3(this.state.globalAlpha);
          if (a <= 0 || !(part[2] > 0 && part[3] > 0 && place.w > 0 && place.h > 0)) return;
          return this.add({ k: 'picture', n: source.name, s: part, ...place, ...(a < 1 ? { a } : {}), ...this.blend(), ...this.placed() });
        }
        const [sx, sy, sw, sh] = n;
        const { m } = this.state;
        if (!(source instanceof RecordingCanvas) || n.length !== 8 || sx || sy || !(sw > 0 && sh > 0) || m[1] || m[2] || !(m[0] > 0 && m[3] > 0)) return this.fail('image');
        if (this.state.globalAlpha <= 0 || !source.list.length) return;
        const by = multiply(m, [dw / sw, 0, 0, dh / sh, dx, dy]);
        const { clip } = this.placed();
        this.add({ k: 'layer', ...rectBy({ x: 0, y: 0, w: sw, h: sh }, by), a: r3(this.state.globalAlpha), ...this.blend(), list: placedBy(source.list, by), ...(clip ? { clip } : {}) });
      }
    };
  }
}
