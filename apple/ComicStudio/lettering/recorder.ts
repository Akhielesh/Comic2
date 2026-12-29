// A canvas that writes down what is drawn on it.
//
// The web draws lettering through `drawLetterPlan` and `drawSvgNodes` (components/comicstudio/export/canvasDraw.ts) on a
// CanvasRenderingContext2D. This is one, as far as those two go: it keeps the canvas's state (matrix, alpha, styles,
// clips) and turns every fill, stroke and text into one finished command that needs no state to be drawn. The app's
// painter (ComicStudio/Lettering/LetterPainter.swift) draws the commands; ComicStudio/Kit/Lettering/LetterDrawing.swift
// reads them and says what each field is.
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
interface Painted extends Placed {
  /** One of the two: a colour (red, green, blue 0…255 and opacity 0…1), or a gradient with its opacity. */
  c?: Colour;
  g?: Gradient;
  a?: number;
}
export type Command =
  | (Painted & { k: 'fill'; p: PathNumbers })
  | (Painted & { k: 'stroke'; p: PathNumbers; w: number; join: string; cap: string; dash?: number[] })
  | (Painted & TextPart & { k: 'text' })
  | (Painted & TextPart & { k: 'outline'; w: number; join: string })
  /** Cuts the path out of the layer it is in. */
  | (Placed & { k: 'cut'; p: PathNumbers })
  /** `list` drawn on a clear sheet of its own, then laid down once with opacity `a`, as far as the rectangle goes. */
  | (Omit<Placed, 'm'> & { k: 'layer'; x: number; y: number; w: number; h: number; a: number; list: Command[] });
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
}

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
/** Three decimals of a unit is less than a hundredth of a pixel on the sharpest page. */
const r3 = (n: number) => Math.round(n * 1000) / 1000 || 0;
/** Matrices keep more: their numbers are multiplied. */
const r6 = (n: number) => Math.round(n * 1e6) / 1e6 || 0;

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

/** An SVG arc as cubics of at most an eighth of a turn (off by less than 1/200 000 of the radius). */
function arc(out: PathNumbers, x0: number, y0: number, rxIn: number, ryIn: number, turn: number, large: boolean, sweep: boolean, x: number, y: number) {
  if (x0 === x && y0 === y) return;
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (!rx || !ry) {
    out.push(1, r3(x), r3(y));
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
  const at = (ux: number, uy: number) => [r3(cx + cos * rx * ux - sin * ry * uy), r3(cy + sin * rx * ux + cos * ry * uy)];
  for (let i = 0; i < parts; i += 1) {
    const a = start + i * step;
    const b = a + step;
    out.push(3, ...at(Math.cos(a) - t * Math.sin(a), Math.sin(a) + t * Math.cos(a)), ...at(Math.cos(b) + t * Math.sin(b), Math.sin(b) - t * Math.cos(b)));
    if (i === parts - 1) out.push(r3(x), r3(y));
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
      out.push(3, r3(x1), r3(y1), r3(x2), r3(y2), r3(ex), r3(ey));
      [x, y] = [ex, ey];
    };
    const quadratic = (qx: number, qy: number, ex: number, ey: number) => {
      out.push(2, r3(qx), r3(qy), r3(ex), r3(ey));
      [lx, ly, x, y] = [qx, qy, ex, ey];
    };
    switch (kind) {
      case 'M':
        [x, y] = [n[0] + ox, n[1] + oy];
        [sx, sy] = [x, y];
        out.push(0, r3(x), r3(y));
        // More pairs after a move are lines.
        command = relative ? 'l' : 'L';
        break;
      case 'L':
      case 'H':
      case 'V':
        if (kind !== 'V') x = n[0] + ox;
        if (kind !== 'H') y = n[kind === 'L' ? 1 : 0] + oy;
        out.push(1, r3(x), r3(y));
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

/** The same commands, their sheet's corner at `x`, `y`. */
const moved = (list: Command[], x: number, y: number): Command[] => {
  const shift = <T extends { m?: Matrix }>(one: T): T => ({ ...one, m: multiply([1, 0, 0, 1, x, y], one.m ?? IDENTITY).map(r6) as Matrix });
  return list.map((one) => {
    const clip = one.clip ? { clip: one.clip.map(shift) } : {};
    return one.k === 'layer' ? { ...one, ...clip, x: one.x + x, y: one.y + y, list: moved(one.list, x, y) } : { ...shift(one), ...clip };
  });
};

/** What `makePath` gives the web's renderer in place of a Path2D. */
export class RecordedPath {
  constructor(readonly numbers: PathNumbers) {}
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
  direction: 'ltr'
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

  private mode(): 'draw' | 'cut' {
    const mode = this.state.globalCompositeOperation;
    if (mode === 'source-over') return 'draw';
    return mode === 'destination-out' && this.depth > 0 ? 'cut' : this.fail(mode);
  }

  private fillPath(p: PathNumbers) {
    if (!p.length) return;
    if (this.mode() === 'cut') {
      const colour = this.state.fillStyle;
      if (colour !== '#000000' || this.state.globalAlpha !== 1) this.fail('cut');
      return this.add({ k: 'cut', p, ...this.placed() });
    }
    const paint = this.paint(this.state.fillStyle);
    if (paint) this.add({ k: 'fill', p, ...paint, ...this.placed() });
  }

  private strokePath(p: PathNumbers) {
    if (!p.length) return;
    if (this.mode() === 'cut') this.fail('cut');
    const { strokeStyle, lineWidth, lineJoin, lineCap, dash } = this.state;
    if (typeof strokeStyle !== 'string') this.fail('stroke');
    const paint = this.paint(strokeStyle);
    if (!paint) return;
    // An odd list repeats itself, and one without any length is no dash at all.
    const lengths = (dash.length % 2 ? [...dash, ...dash] : dash).map(r3);
    this.add({
      k: 'stroke', p, ...paint, w: r3(lineWidth), join: lineJoin, cap: lineCap,
      ...(lengths.some((n) => n > 0) ? { dash: lengths } : {}), ...this.placed()
    });
  }

  private text(kind: 'text' | 'outline', raw: string, x: number, y: number) {
    if (this.mode() === 'cut' || this.state.textBaseline !== 'alphabetic') this.fail('text');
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
    const at = align === 'center' ? 0.5 : (align === 'end') !== rtl ? 1 : 0;
    if (!['start', 'center', 'end'].includes(align)) this.fail('align');
    const part: TextPart = {
      t, font: font[4] ?? font[5], size: Number(font[3]), weight: Number(font[2]), ...(font[1] ? { italic: true as const } : {}),
      x: r3(x), y: r3(y), at, ...(rtl ? { rtl: true as const } : {})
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
        this.state = { ...this.state, clip: [...this.state.clip, { ...(m ? { m } : {}), p }] };
      },
      setLineDash: (dash: number[]) => {
        this.state = { ...this.state, dash: [...dash] };
      },
      createLinearGradient: (x1: number, y1: number, x2: number, y2: number) => new RecordedGradient([x1, y1, x2, y2]),
      beginPath: () => {
        this.current = [];
      },
      rect: (x: number, y: number, w: number, h: number) => {
        this.current = [...this.current, 0, r3(x), r3(y), 1, r3(x + w), r3(y), 1, r3(x + w), r3(y + h), 1, r3(x), r3(y + h), 4];
      },
      arc: (x: number, y: number, r: number, from: number, to: number) => {
        // The web only draws whole circles.
        if (this.current.length || Math.abs(to - from - 2 * Math.PI) > 1e-9) this.fail('arc');
        this.current = pathNumbers(`M${x + r} ${y}A${r} ${r} 0 0 1 ${x - r} ${y}A${r} ${r} 0 0 1 ${x + r} ${y}Z`);
      },
      fill: (path?: unknown) => this.fillPath(of(path)),
      stroke: (path?: unknown) => this.strokePath(of(path)),
      fillText: (t: string, x: number, y: number) => this.text('text', t, x, y),
      strokeText: (t: string, x: number, y: number) => this.text('outline', t, x, y),
      clearRect: (x: number, y: number) => {
        // How the web's renderer starts a layer it used before.
        if (this.depth === 0 || x !== 0 || y !== 0 || this.state.clip.length || this.placed().m) this.fail('clear');
        this.list = [];
      },
      drawImage: (layer: unknown, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number) => {
        if (!(layer instanceof RecordingCanvas) || sx || sy || sw !== dw || sh !== dh || this.placed().m || this.mode() === 'cut') return this.fail('image');
        if (this.state.globalAlpha <= 0 || !layer.list.length) return;
        this.add({ k: 'layer', x: dx, y: dy, w: dw, h: dh, a: r3(this.state.globalAlpha), list: moved(layer.list, dx, dy), ...this.placed() });
      }
    };
  }
}
