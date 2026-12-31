// The component library's workbench. A component is a real thing made of many parts (a wheel, a motor, a fork) that
// a design asks for by a few figures. Its module says what those figures are, and builds the parts in the
// component's own axes with a Kit; everything the design language can do is available to it.
//
// PORTS are what make placement exact. A component names the points other things mount to (a motor's shaft, a fork's
// axle), each with a position and a direction, and a component mounted on a port is lined up with it by calculation,
// never by eye. By default a component grows along its own +Z from its mounting face at the origin; one that turns on
// an axle (a wheel) mounts along X.
//
// This library is only used where designs are made (the server's tool). The parts it makes are ordinary parts, so the
// browser draws a design without it.

import type { DesignComponent, DesignMaterialId, DesignPart, DesignTweak, Vec3 } from '../spec.js';
import { multiply, rotation, solveDesign, transformPoint, translation, type Mat4 } from '../solve.js';

export type ParamSpec =
  | { type: 'number'; initial: number; min: number; max: number; about: string }
  | { type: 'choice'; initial: string; choices: readonly string[]; about: string }
  | { type: 'flag'; initial: boolean; about: string }
  | { type: 'color'; initial: string; about: string };

export const N = (initial: number, min: number, max: number, about = ''): ParamSpec => ({ type: 'number', initial, min, max, about });
export const C = (choices: readonly string[], about = ''): ParamSpec => ({ type: 'choice', initial: choices[0], choices, about });
export const B = (initial: boolean, about = ''): ParamSpec => ({ type: 'flag', initial, about });
export const K = (initial: string, about = ''): ParamSpec => ({ type: 'color', initial, about });

/** A component's figures, read and in range. */
export interface Values {
  n: Record<string, number>;
  s: Record<string, string>;
  b: Record<string, boolean>;
  /** The names that were given rather than taken from the defaults. */
  given: ReadonlySet<string>;
}

export interface Port {
  at: Vec3;
  /** The way out of the port: what is mounted there grows this way. */
  dir: Vec3;
  /** Which way is up for what is mounted there, when it matters. */
  up?: Vec3;
}

/** Room a moving part needs: a disc of this radius and half-thickness about a port-like axis. */
export interface Sweep {
  at: Vec3;
  dir: Vec3;
  radius: number;
  half: number;
  what: string;
}

export interface Built {
  parts: DesignPart[];
  ports: Record<string, Port>;
  sweeps: Sweep[];
  extent: [Vec3, Vec3];
}

export interface ComponentModule {
  use: string;
  /** Other words for it. */
  also?: readonly string[];
  label: string;
  /** One line for the model: what it is and when to use it. */
  about: string;
  params: Record<string, ParamSpec>;
  /** Which of its own axes lines up with a port. */
  mount?: 'x' | 'z';
  build: (v: Values, k: Kit) => void;
}

export const defineComponent = (m: ComponentModule): ComponentModule => m;

type Shape = Omit<DesignPart, 'id' | 'name' | 'of'>;

const unit = (v: Vec3): Vec3 => {
  const n = Math.hypot(...v) || 1;
  return [v[0] / n, v[1] / n, v[2] / n];
};
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const round = (n: number): number => Math.round(n * 1000) / 1000 || 0;

/** The three turns (about X, then Y, then Z) that lay the axes along `x`, `y` and `z`. */
export const turnsOf = (x: Vec3, y: Vec3, z: Vec3): Vec3 => {
  const deg = 180 / Math.PI;
  const s = Math.max(-1, Math.min(1, -x[2]));
  if (Math.abs(s) > 0.999999) return [round(Math.atan2(s * y[0], y[1]) * deg), round(Math.asin(s) * deg), 0];
  return [round(Math.atan2(y[2], z[2]) * deg), round(Math.asin(s) * deg), round(Math.atan2(x[1], x[0]) * deg)];
};

/** The turns that point a shape's own axis (Z, or X) along `dir`, with its other axis as near `up` as it can lie. */
export const aim = (dir: Vec3, up: Vec3 = [0, 0, 1], axis: 'x' | 'z' = 'z'): Vec3 => {
  const main = unit(dir);
  const guide: Vec3 = Math.abs(main[0] * up[0] + main[1] * up[1] + main[2] * up[2]) > 0.999 ? (Math.abs(main[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1]) : up;
  const side = unit(cross(guide, main));
  const top = cross(main, side);
  // A shape along Z keeps its own Y towards the guide; one along X keeps its own Z there.
  return axis === 'z' ? turnsOf(side, top, main) : turnsOf(main, cross(top, main), top);
};

/** Lay a shape's own Z along an axis of the component. */
export const ALONG: Record<'x' | 'y' | '-y' | '-x' | '-z', Vec3> = { x: [0, 90, 0], '-x': [0, 270, 0], y: [270, 0, 0], '-y': [90, 0, 0], '-z': [180, 0, 0] };

/** Lengths to a hundredth of a millimetre, small shares and tiny parts to finer: a design is stored and sent many times. */
export const tidied = (v: unknown): unknown => {
  if (typeof v === 'number') return Math.abs(v) >= 10 ? Math.round(v * 100) / 100 : Math.round(v * 10000) / 10000 || 0;
  if (Array.isArray(v)) return v.map(tidied);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, tidied(x)]));
  return v;
};

export class Kit {
  readonly parts: DesignPart[] = [];
  readonly ports: Record<string, Port> = {};
  readonly sweeps: Sweep[] = [];
  private readonly keys = new Set<string>();

  constructor(
    readonly id: string,
    readonly name: string,
    private readonly tweak: Record<string, DesignTweak> = {}
  ) {}

  /** Adds a part. `key` is its short name inside the component; `parent` and `attach.to` may name another key. */
  add(key: string, label: string, shape: Shape): string {
    const id = `${this.id}-${key}`;
    const change = this.tweak[key];
    this.keys.add(key);
    if (change?.hide) return key;
    const own = (k: string | undefined): string => (k && this.keys.has(k) ? `${this.id}-${k}` : this.id);
    const { parent, attach, cut, ...rest } = shape;
    this.parts.push({
      ...rest,
      id,
      name: `${this.name}: ${label}`,
      ...(attach ? { attach: { ...attach, to: own(attach.to) } } : { parent: own(parent) }),
      ...(cut ? { cut: own(cut) } : {}),
      ...(change?.color ? { color: change.color } : {}),
      ...(change?.material ? { material: change.material } : {}),
      ...(change?.glow !== undefined ? { glow: change.glow } : {}),
      group: this.name,
      of: this.id
    });
    return key;
  }

  port(name: string, at: Vec3, dir: Vec3, up?: Vec3): void {
    this.ports[name] = { at, dir: unit(dir), ...(up ? { up } : {}) };
  }

  sweep(s: Omit<Sweep, 'dir'> & { dir?: Vec3 }): void {
    this.sweeps.push({ ...s, dir: unit(s.dir ?? [0, 0, 1]) });
  }

  /** A straight round bar between two points. */
  bar(key: string, label: string, a: Vec3, b: Vec3, radius: number, rest: Partial<Shape> = {}): string {
    const d: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    return this.add(key, label, { kind: 'cylinder', radius, height: Math.hypot(...d), position: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], rotation: aim(d), ...rest });
  }

  /** A ring of screw heads: count, on a circle, at a height, facing out along Z of `parent`. */
  bolts(key: string, label: string, o: { circle: number; count: number; size: number; at: Vec3; axis?: 'x' | 'y' | 'z'; out?: 1 | -1; start?: number; parent?: string }): string {
    const axis = o.axis ?? 'z';
    const out = o.out ?? 1;
    const half = o.size * 0.28;
    const r = o.circle / 2;
    const at: Vec3 = axis === 'x' ? [o.at[0] + out * half, o.at[1], o.at[2] + r] : axis === 'y' ? [o.at[0], o.at[1] + out * half, o.at[2] + r] : [o.at[0] + r, o.at[1], o.at[2] + out * half];
    return this.add(key, label, {
      kind: 'cylinder',
      radius: o.size * 0.8,
      height: o.size * 0.7,
      sides: 6,
      material: 'stainless',
      parent: o.parent,
      position: at,
      ...(axis === 'x' ? { rotation: ALONG.x } : axis === 'y' ? { rotation: ALONG.y } : {}),
      repeat: { type: 'radial', count: o.count, axis, about: o.at, ...(o.start ? { start: o.start } : {}) }
    });
  }

  finish(): Built {
    const frame: DesignComponent = { id: this.id, name: this.name, use: '', params: {}, extent: [[0, 0, 0], [0, 0, 0]] };
    const { bounds } = solveDesign({ parts: this.parts, components: [frame] });
    return { parts: this.parts.map((p) => tidied(p) as DesignPart), ports: this.ports, sweeps: this.sweeps, extent: [bounds.min, bounds.max] };
  }
}

/** Where a component goes when it is mounted on a port of another: its frame in the other's axes. */
export const mounted = (port: Port, axis: 'x' | 'z' = 'z', turn = 0, offset?: Vec3): { position: Vec3; rotation: Vec3 } => {
  const lay = aim(port.dir, port.up, axis);
  if (!turn && !offset) return { position: port.at, rotation: lay };
  // A turn about the port's own axis, and a shift in the mounted component's axes.
  const spin: Mat4 = multiply(translation(port.at), multiply(rotation(lay), rotation(axis === 'z' ? [0, 0, turn] : [turn, 0, 0])));
  const at = transformPoint(spin, offset ?? [0, 0, 0]);
  const col = (k: number): Vec3 => [spin[k * 4], spin[k * 4 + 1], spin[k * 4 + 2]];
  return { position: at, rotation: turnsOf(col(0), col(1), col(2)) };
};

export type { DesignMaterialId, Shape, Vec3 };

/** Colours used across the library, so that components from different modules belong together. */
export const TONE = {
  ink: '#16181c',
  graphite: '#2a2e35',
  gunmetal: '#4a5059',
  silver: '#c4c9d0',
  white: '#eceff3',
  gold: '#c79a3b',
  red: '#d2203a',
  copper: '#b8703c',
  lamp: '#f4f8ff',
  cyan: '#4fd8ff',
  tail: '#ff2b3c'
} as const;
