// Reads a 3D design someone else wrote (a model's tool arguments, or the design a page sends back) and
// returns one this code can trust: known shapes only, finite sizes inside the limits, unique ids, bounded
// lists and bounded text. Nothing is thrown: what cannot be kept is dropped and named in `dropped`.

import {
  DESIGN_FACES,
  DESIGN_LIMITS,
  DESIGN_MATERIALS,
  DESIGN_PART_KINDS,
  type Design3DData,
  type DesignAttach,
  type DesignAxis,
  type DesignCallout,
  type DesignComponent,
  type DesignEnvironment,
  type DesignFace,
  type DesignHole,
  type DesignLoftSection,
  type DesignMaterialId,
  type DesignPart,
  type DesignPartKind,
  type DesignPartSpecs,
  type DesignRepeat,
  type DesignScene,
  type DesignTweak,
  type DesignWingStation,
  type Vec3
} from './spec.js';

const L = DESIGN_LIMITS;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const num = (v: unknown): number | undefined => {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
};

/** A length: positive, inside the limits. */
const len = (v: unknown): number | undefined => {
  const n = num(v);
  return n === undefined || n <= 0 ? undefined : Math.min(L.maxMm, Math.max(L.minMm, n));
};

/** A coordinate: any sign, inside the limits. */
const coord = (v: unknown): number => {
  const n = num(v);
  return n === undefined ? 0 : Math.min(L.maxMm, Math.max(-L.maxMm, n));
};

export const normalizeVec3 = (v: unknown): Vec3 | undefined => {
  if (Array.isArray(v) && v.length >= 3) return [coord(v[0]), coord(v[1]), coord(v[2])];
  if (isRecord(v) && ('x' in v || 'y' in v || 'z' in v)) return [coord(v.x), coord(v.y), coord(v.z)];
  return undefined;
};

export const normalizeTurn = (v: unknown): Vec3 | undefined => {
  const a = normalizeVec3(v);
  if (!a) return undefined;
  const wrap = (d: number) => (Math.round((((d % 360) + 360) % 360) * 1000) / 1000) % 360;
  const out: Vec3 = [wrap(a[0]), wrap(a[1]), wrap(a[2])];
  return out[0] || out[1] || out[2] ? out : undefined;
};

/** Control characters and the two angle brackets never reach a prompt or the page from a design's text. */
export const normalizeText = (v: unknown, max: number): string =>
  typeof v === 'string'
    ? v
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u001f\u007f<>]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max)
    : '';

export const slugId = (v: unknown): string =>
  normalizeText(typeof v === 'number' ? String(v) : v, 200)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, L.id);

export const normalizeColor = (v: unknown): string | undefined => {
  if (typeof v !== 'string') return undefined;
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v.trim());
  if (!m) return undefined;
  const hex = m[1].length === 3 ? m[1].replace(/./g, (c) => c + c) : m[1];
  return `#${hex.toLowerCase()}`;
};

const MATERIAL_ALIASES: Record<string, DesignMaterialId> = {
  aluminium: 'aluminum',
  alu: 'aluminum',
  metal: 'steel',
  'stainless-steel': 'stainless',
  carbon: 'carbon_fiber',
  'carbon-fibre': 'carbon_fiber',
  'carbon-fiber': 'carbon_fiber',
  cfrp: 'carbon_fiber',
  plastic: 'abs',
  pc: 'polycarbonate',
  plexiglass: 'acrylic',
  pmma: 'acrylic',
  tpu: 'rubber',
  timber: 'wood',
  fr4: 'pcb',
  electronics: 'pcb',
  lipo: 'battery',
  'li-ion': 'battery',
  cloth: 'fabric',
  textile: 'fabric'
};

export const normalizeMaterial = (v: unknown): DesignMaterialId | undefined => {
  if (typeof v !== 'string') return undefined;
  const key = v.trim().toLowerCase().replace(/\s+/g, '_');
  if (key in DESIGN_MATERIALS) return key as DesignMaterialId;
  return MATERIAL_ALIASES[key.replace(/_/g, '-')];
};

const KIND_ALIASES: Record<string, DesignPartKind> = {
  cube: 'box',
  block: 'box',
  cuboid: 'box',
  plate: 'box',
  rod: 'cylinder',
  disc: 'cylinder',
  disk: 'cylinder',
  ball: 'sphere',
  ring: 'torus',
  pill: 'capsule',
  hollow_cylinder: 'tube',
  extrusion: 'extrude',
  prism: 'extrude',
  revolve: 'lathe',
  airfoil: 'wing',
  fin: 'wing',
  tail: 'wing',
  canard: 'wing',
  stabilizer: 'wing',
  winglet: 'wing',
  hull: 'loft',
  body: 'loft',
  fuselage: 'loft',
  sweep: 'pipe',
  wire: 'pipe',
  hose: 'pipe'
};

const kind = (v: unknown): DesignPartKind | undefined => {
  if (typeof v !== 'string') return undefined;
  const key = v.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if ((DESIGN_PART_KINDS as readonly string[]).includes(key)) return key as DesignPartKind;
  return KIND_ALIASES[key];
};

const axis = (v: unknown, fallback: DesignAxis): DesignAxis => (v === 'x' || v === 'y' || v === 'z' ? v : fallback);

const points2 = (v: unknown, max: number): [number, number][] => {
  if (!Array.isArray(v)) return [];
  const out: [number, number][] = [];
  for (const p of v) {
    if (out.length >= max) break;
    if (Array.isArray(p) && p.length >= 2) out.push([coord(p[0]), coord(p[1])]);
    else if (isRecord(p)) out.push([coord(p.x ?? p.r ?? p.radius), coord(p.y ?? p.z)]);
  }
  return out;
};

const holes = (v: unknown): DesignHole[] => {
  if (!Array.isArray(v)) return [];
  const out: DesignHole[] = [];
  for (const h of v) {
    if (out.length >= L.holes || !isRecord(h)) continue;
    const d = len(h.d ?? h.diameter) ?? (len(h.r ?? h.radius) !== undefined ? (len(h.r ?? h.radius) as number) * 2 : undefined);
    const w = len(h.w ?? h.width);
    const hh = len(h.h ?? h.height ?? h.depth);
    if (d !== undefined) out.push({ x: coord(h.x), y: coord(h.y), d });
    else if (w !== undefined && hh !== undefined) out.push({ x: coord(h.x), y: coord(h.y), w, h: hh });
  }
  return out;
};

const sections = (v: unknown): DesignLoftSection[] => {
  if (!Array.isArray(v)) return [];
  const out: DesignLoftSection[] = [];
  for (const s of v) {
    if (out.length >= L.sections || !isRecord(s)) continue;
    const size = Array.isArray(s.size) && s.size.length >= 2 ? s.size : [s.width ?? s.w, s.depth ?? s.d];
    const w = Math.min(L.maxMm, Math.max(0, num(size[0]) ?? -1));
    const d = Math.min(L.maxMm, Math.max(0, num(size[1]) ?? -1));
    if (w < 0 || d < 0 || num(s.z ?? s.at) === undefined) continue;
    const power = num(s.power ?? s.square);
    const off = Array.isArray(s.offset) && s.offset.length >= 2 ? ([coord(s.offset[0]), coord(s.offset[1])] as [number, number]) : undefined;
    out.push({
      z: coord(s.z ?? s.at),
      size: [w, d],
      ...(power !== undefined && power !== 2 ? { power: Math.min(20, Math.max(1, power)) } : {}),
      ...(off && (off[0] || off[1]) ? { offset: off } : {})
    });
  }
  return out.sort((a, b) => a.z - b.z);
};

const stations = (v: unknown): DesignWingStation[] => {
  if (!Array.isArray(v)) return [];
  const out: DesignWingStation[] = [];
  for (const s of v) {
    if (out.length >= L.stations || !isRecord(s)) continue;
    const at = num(s.at);
    const chord = num(s.chord);
    if (at === undefined || chord === undefined || at < 0 || at > 1 || chord < 0) continue;
    const thickness = num(s.thickness);
    const one: DesignWingStation = { at, chord: Math.min(L.maxMm, chord) };
    if (num(s.back)) one.back = coord(s.back);
    if (num(s.up)) one.up = coord(s.up);
    if (num(s.twist)) one.twist = Math.max(-80, Math.min(80, num(s.twist) as number));
    if (thickness !== undefined && thickness > 0) one.thickness = Math.min(0.4, Math.max(0.02, thickness > 1 ? thickness / 100 : thickness));
    out.push(one);
  }
  return out.sort((a, b) => a.at - b.at);
};

const SPEC_NUMBERS = ['massG', 'voltage', 'outputVoltage', 'capacityWh', 'capacityMah', 'maxCurrentA', 'powerW', 'currentA', 'thrustG', 'heatW'] as const;

const specs = (v: unknown): DesignPartSpecs | undefined => {
  if (!isRecord(v)) return undefined;
  const out: DesignPartSpecs = {};
  for (const key of SPEC_NUMBERS) {
    const n = num(v[key]);
    if (n !== undefined && n > 0) out[key] = Math.min(1e9, n);
  }
  const duty = num(v.duty);
  if (duty !== undefined && duty > 0 && duty < 1) out.duty = duty;
  const maxTemp = num(v.maxTempC);
  if (maxTemp !== undefined && maxTemp > -273 && maxTemp < 5000) out.maxTempC = maxTemp;
  if (v.sealed === true || v.sealed === 'true') out.sealed = true;
  if (v.cooling === 'air' || v.cooling === 'liquid') out.cooling = v.cooling;
  return Object.keys(out).length ? out : undefined;
};

export const normalizeEnvironment = (v: unknown): DesignEnvironment | undefined => {
  if (!isRecord(v)) return undefined;
  const fluid = typeof v.fluid === 'string' ? v.fluid.trim().toLowerCase().replace(/[\s-]+/g, '_') : '';
  const ambient = num(v.ambientC);
  const speed = num(v.speedKmh);
  const height = num(v.altitudeM);
  const out: DesignEnvironment = {
    ...(fluid === 'sea_water' || fluid === 'salt_water' || fluid === 'sea' ? { fluid: 'sea_water' as const } : fluid === 'fresh_water' || fluid === 'water' ? { fluid: 'fresh_water' as const } : {}),
    ...(ambient !== undefined && ambient > -90 && ambient < 200 ? { ambientC: ambient } : {}),
    ...(speed !== undefined && speed > 0 ? { speedKmh: Math.min(30_000, speed) } : {}),
    ...(height !== undefined && height > 0 ? { altitudeM: Math.min(100_000, height) } : {})
  };
  return Object.keys(out).length ? out : undefined;
};

export const normalizeAttach = (v: unknown): DesignAttach | undefined => {
  if (!isRecord(v)) return undefined;
  const to = slugId(v.to ?? v.part ?? v.target);
  const face = typeof v.face === 'string' ? (v.face.trim().toLowerCase() as DesignFace) : undefined;
  if (!to || !face || !(DESIGN_FACES as readonly string[]).includes(face)) return undefined;
  const offset = normalizeVec3(v.offset);
  const gap = num(v.gap);
  return {
    to,
    face,
    ...(offset && (offset[0] || offset[1] || offset[2]) ? { offset } : {}),
    ...(gap ? { gap: Math.min(1000, Math.max(-1000, gap)) } : {})
  };
};

export const normalizeRepeat = (v: unknown): DesignRepeat | undefined => {
  if (!isRecord(v)) return undefined;
  const type = typeof v.type === 'string' ? v.type.trim().toLowerCase() : '';
  const count = Math.round(num(v.count) ?? 0);
  if (type === 'mirror') return { type: 'mirror', axis: axis(v.axis, 'x') };
  if (count < 2) return undefined;
  const n = Math.min(L.repeat, count);
  if (type === 'radial' || type === 'circular' || type === 'polar') {
    const start = num(v.start);
    const sweep = num(v.sweep ?? v.angle);
    const about = v.about === 'self' || v.about === 'center' || v.about === 'own' ? ('self' as const) : normalizeVec3(v.about);
    return {
      type: 'radial',
      count: n,
      axis: axis(v.axis, 'z'),
      ...(start ? { start } : {}),
      ...(sweep && Math.abs(sweep) < 360 ? { sweep } : {}),
      ...(about ? { about } : {})
    };
  }
  if (type === 'linear' || type === 'grid' || type === 'row') {
    const step = normalizeVec3(v.step ?? v.spacing);
    return step && (step[0] || step[1] || step[2]) ? { type: 'linear', count: n, step } : undefined;
  }
  return undefined;
};

/** One part, or the reason it cannot be kept. */
const part = (v: unknown, index: number): { part?: DesignPart; why?: string } => {
  if (!isRecord(v)) return { why: `part ${index + 1} is not an object` };
  const k = kind(v.kind ?? v.type ?? v.shape);
  const name = normalizeText(v.name ?? v.label ?? v.id, L.name);
  const id = slugId(v.id ?? v.name) || `part-${index + 1}`;
  if (!k) return { why: `"${name || id}" has no known shape` };
  const out: DesignPart = { id, name: name || id, kind: k };

  const radius = len(v.radius ?? v.r) ?? (len(v.diameter ?? v.d) !== undefined ? (len(v.diameter ?? v.d) as number) / 2 : undefined);
  const height = len(v.height ?? v.h ?? v.length ?? v.thickness);
  const size = Array.isArray(v.size) && v.size.length >= 3 ? ([len(v.size[0]), len(v.size[1]), len(v.size[2])] as (number | undefined)[]) : undefined;

  if (k === 'box') {
    const s: Vec3 | undefined =
      size && size.every((n) => n !== undefined)
        ? (size as Vec3)
        : len(v.width) !== undefined && len(v.depth) !== undefined && height !== undefined
          ? [len(v.width) as number, len(v.depth) as number, height]
          : undefined;
    if (!s) return { why: `"${out.name}" needs size [x, y, z]` };
    out.size = s;
    const round = len(v.round ?? v.fillet);
    if (round) out.round = Math.min(round, Math.min(s[0], s[1], s[2]) / 2);
  } else if (k === 'sphere') {
    if (!radius) return { why: `"${out.name}" needs a radius` };
    out.radius = radius;
  } else if (k === 'cylinder' || k === 'cone' || k === 'capsule' || k === 'tube') {
    if (!radius || !height) return { why: `"${out.name}" needs a radius and a height` };
    out.radius = radius;
    out.height = k === 'capsule' ? Math.max(height, radius * 2) : height;
    if (k === 'cylinder') {
      const top = len(v.radiusTop ?? v.topRadius);
      if (top !== undefined && top !== radius) out.radiusTop = top;
    }
    const edge = len(v.round ?? v.fillet);
    if (edge && k !== 'cone' && k !== 'capsule') out.round = Math.min(edge, radius, height / 2);
    if (k === 'tube') {
      const inner = len(v.innerRadius ?? v.bore) ?? (len(v.wall) !== undefined ? radius - (len(v.wall) as number) : undefined);
      out.innerRadius = inner !== undefined && inner > 0 && inner < radius ? inner : radius * 0.8;
    }
    if (k !== 'capsule') {
      const sides = Math.round(num(v.sides) ?? 0);
      if (sides >= 3 && sides <= 64) out.sides = sides;
    }
  } else if (k === 'torus') {
    const tube = len(v.tubeRadius ?? v.thickness ?? v.minorRadius);
    if (!radius || !tube) return { why: `"${out.name}" needs a radius and a tubeRadius` };
    out.radius = radius;
    out.tubeRadius = Math.min(tube, radius);
  } else if (k === 'extrude') {
    const profile = points2(v.profile ?? v.outline ?? v.points, L.profilePoints);
    if (profile.length < 3 || !height) return { why: `"${out.name}" needs a profile of 3 or more [x, y] points and a height` };
    out.profile = profile;
    out.height = height;
    if (v.smooth === true) out.smooth = true;
    const edge = len(v.round ?? v.bevel);
    if (edge) out.round = Math.min(edge, height / 2);
    const hs = holes(v.holes);
    if (hs.length) out.holes = hs;
  } else if (k === 'lathe') {
    const profile = points2(v.profile ?? v.points, L.profilePoints).map(([r, z]) => [Math.abs(r), z] as [number, number]);
    if (profile.length < 2 || !profile.some(([r]) => r > 0)) return { why: `"${out.name}" needs a profile of [radius, z] points` };
    out.profile = profile;
    if (v.smooth === true) out.smooth = true;
  } else if (k === 'loft') {
    const secs = sections(v.sections ?? v.rings);
    if (secs.length < 2 || secs[secs.length - 1].z - secs[0].z <= 0 || !secs.some((s) => s.size[0] > 0 && s.size[1] > 0)) {
      return { why: `"${out.name}" needs two or more sections, each {z, size:[width, depth]}, at different heights` };
    }
    out.sections = secs;
    if (v.smooth === false) out.smooth = false;
  } else if (k === 'wing') {
    const span = len(v.span ?? v.length);
    const root = len(v.rootChord ?? v.chord ?? v.root);
    if (!span || !root) return { why: `"${out.name}" needs a span and a rootChord` };
    out.span = span;
    out.rootChord = root;
    const tip = num(v.tipChord ?? v.tip);
    if (tip !== undefined && tip >= 0 && tip !== root) out.tipChord = Math.min(L.maxMm, tip);
    const angle = (value: unknown, lo: number, hi: number): number | undefined => {
      const n = num(value);
      return n ? Math.min(hi, Math.max(lo, n)) : undefined;
    };
    const sweep = angle(v.sweep, -70, 80);
    if (sweep) out.sweep = sweep;
    const dihedral = angle(v.dihedral, -60, 60);
    if (dihedral) out.dihedral = dihedral;
    const twist = angle(v.twist, -15, 15);
    if (twist) out.twist = twist;
    const thickness = num(v.thickness);
    if (thickness !== undefined && thickness > 0) out.thickness = Math.min(0.3, Math.max(0.03, thickness > 1 ? thickness / 100 : thickness));
    const camber = num(v.camber);
    if (camber !== undefined && camber >= 0) out.camber = Math.min(0.1, camber > 1 ? camber / 100 : camber);
    if (v.side === 'right' || v.side === 'left') out.side = v.side;
    const cross = stations(v.stations);
    if (cross.length > 1) {
      out.stations = cross;
      out.rootChord = cross[0].chord || root;
      if (v.smooth === false) out.smooth = false;
    }
  } else if (k === 'pipe') {
    const path = Array.isArray(v.path ?? v.points)
      ? ((v.path ?? v.points) as unknown[]).slice(0, L.pathPoints).map(normalizeVec3).filter((p): p is Vec3 => Boolean(p))
      : [];
    const cross = Array.isArray(v.section) && len(v.section[0]) && len(v.section[1]) ? ([len(v.section[0]), len(v.section[1])] as [number, number]) : undefined;
    if (path.length < 2 || !(radius || cross)) return { why: `"${out.name}" needs a path of 2 or more [x, y, z] points and a radius or a section [width, height]` };
    out.path = path;
    if (cross) {
      out.section = cross;
      const power = num(v.power);
      if (power !== undefined) out.power = Math.min(20, Math.max(1, power));
    } else out.radius = radius;
    if (v.smooth === true) out.smooth = true;
    const scale = Array.isArray(v.scale) ? v.scale.slice(0, path.length).map((n) => Math.min(20, Math.max(0.01, num(n) ?? 1))) : [];
    if (scale.length) out.scale = scale;
  }

  const at = normalizeAttach(v.attach ?? v.on);
  if (at) out.attach = at;
  else {
    const position = normalizeVec3(v.position ?? v.at ?? v.center);
    if (position && (position[0] || position[1] || position[2])) out.position = position;
    const parent = slugId(v.parent);
    if (parent) out.parent = parent;
  }
  const rotation = normalizeTurn(v.rotation ?? v.rotate);
  if (rotation) out.rotation = rotation;
  const rep = normalizeRepeat(v.repeat ?? v.pattern);
  if (rep) out.repeat = rep;
  const mat = normalizeMaterial(v.material);
  if (mat) out.material = mat;
  const col = normalizeColor(v.color ?? v.colour);
  if (col) out.color = col;
  const opacity = num(v.opacity);
  // Said to be solid counts too, on a material that is see-through by itself: a dark lens, a lit screen.
  if (opacity !== undefined && (opacity < 1 || (mat && 'opacity' in DESIGN_MATERIALS[mat]))) out.opacity = Math.min(1, Math.max(0.1, opacity));
  const fill = num(v.fill ?? v.infill);
  if (fill !== undefined && fill > 0) out.fill = Math.min(1, Math.max(0.03, fill));
  const note = normalizeText(v.note ?? v.description ?? v.purpose, L.note);
  if (note) out.note = note;
  const group = normalizeText(v.group ?? v.assembly, L.group);
  if (group) out.group = group;
  const glow = num(v.glow ?? v.emissive);
  if (glow !== undefined && glow > 0) out.glow = Math.min(1, glow);
  const cutOf = slugId(v.cut ?? v.cutFrom ?? v.subtract);
  if (cutOf && cutOf !== id) out.cut = cutOf;
  const known = specs(v.specs ?? v.spec);
  if (known) out.specs = known;
  const of = slugId(v.of);
  if (of) out.of = of;
  return { part: out };
};

export interface NormalizedParts {
  parts: DesignPart[];
  /** What was left out and why, in plain words. */
  dropped: string[];
}

export const normalizeParts = (v: unknown, most: number = L.parts): NormalizedParts => {
  const dropped: string[] = [];
  const parts: DesignPart[] = [];
  const seen = new Set<string>();
  const list = Array.isArray(v) ? v : [];
  for (let i = 0; i < list.length; i += 1) {
    if (parts.length >= most) {
      dropped.push(`only the first ${most} parts are kept`);
      break;
    }
    const r = part(list[i], i);
    if (!r.part) {
      if (r.why) dropped.push(r.why);
      continue;
    }
    let id = r.part.id;
    for (let n = 2; seen.has(id); n += 1) id = `${r.part.id.slice(0, L.id - 4)}-${n}`;
    seen.add(id);
    parts.push({ ...r.part, id });
  }
  return { parts, dropped };
};

export const normalizeIds = (v: unknown, max: number): string[] => (Array.isArray(v) ? v.map(slugId).filter(Boolean).slice(0, max) : []);

export const normalizeCallouts = (v: unknown, known: ReadonlySet<string>): DesignCallout[] => {
  if (!Array.isArray(v)) return [];
  const out: DesignCallout[] = [];
  for (const c of v) {
    if (out.length >= L.callouts || !isRecord(c)) continue;
    const id = slugId(c.part ?? c.id);
    const label = normalizeText(c.text ?? c.label, L.calloutText);
    if (id && label && known.has(id)) out.push({ part: id, text: label });
  }
  return out;
};

/** The frames of a design's components, read safely and without the library: where each stands and what it was made from. */
export const normalizeFrames = (v: unknown): DesignComponent[] => {
  if (!Array.isArray(v)) return [];
  const out: DesignComponent[] = [];
  const seen = new Set<string>();
  for (const c of v) {
    if (out.length >= L.components || !isRecord(c)) continue;
    const id = slugId(c.id);
    const use = normalizeText(c.use, 40);
    if (!id || !use || seen.has(id)) continue;
    seen.add(id);
    const params: DesignComponent['params'] = {};
    for (const [key, value] of Object.entries(isRecord(c.params) ? c.params : {}).slice(0, 40)) {
      if (typeof value === 'number' ? Number.isFinite(value) : typeof value === 'boolean') params[key.slice(0, 40)] = value as number | boolean;
      else if (typeof value === 'string') params[key.slice(0, 40)] = normalizeText(value, 60);
    }
    const box = Array.isArray(c.extent) ? c.extent.map(normalizeVec3) : [];
    const position = normalizeVec3(c.position);
    const rotation = normalizeTurn(c.rotation);
    const on = normalizeText(c.on, 140);
    const at = normalizeAttach(c.attach);
    const parent = slugId(c.parent);
    const rep = normalizeRepeat(c.repeat);
    const tweak: Record<string, DesignTweak> = {};
    for (const [key, change] of Object.entries(isRecord(c.tweak) ? c.tweak : {}).slice(0, 40)) {
      if (!isRecord(change)) continue;
      const hex = normalizeColor(change.color);
      const mat = normalizeMaterial(change.material);
      const glow = num(change.glow);
      tweak[slugId(key)] = { ...(hex ? { color: hex } : {}), ...(mat ? { material: mat } : {}), ...(glow !== undefined ? { glow: Math.max(0, Math.min(1, glow)) } : {}), ...(change.hide === true ? { hide: true } : {}) };
    }
    out.push({
      id,
      name: normalizeText(c.name, L.name) || id,
      use,
      params,
      extent: [box[0] ?? [0, 0, 0], box[1] ?? [0, 0, 0]],
      ...(at ? { attach: at } : { ...(position ? { position } : {}), ...(parent ? { parent } : {}) }),
      ...(rotation ? { rotation } : {}),
      ...(rep ? { repeat: rep } : {}),
      ...(Object.keys(tweak).length ? { tweak } : {}),
      ...(on ? { on } : {}),
      ...(num(c.turn) ? { turn: num(c.turn) } : {}),
      ...(normalizeVec3(c.offset) ? { offset: normalizeVec3(c.offset) } : {})
    });
  }
  return out;
};

/** A stored or sent-back design, read safely. Null when there is nothing in it to draw. */
export const normalizeScene = (v: unknown): DesignScene | null => {
  if (!isRecord(v)) return null;
  const { parts } = normalizeParts(v.parts, L.allParts);
  const components = normalizeFrames(v.components);
  if (!parts.length && !components.length) return null;
  const object = slugId(v.object);
  const version = Math.round(num(v.version) ?? 1);
  const summary = normalizeText(v.summary, L.summary);
  const environment = normalizeEnvironment(v.environment);
  return {
    title: normalizeText(v.title, L.title) || '3D design',
    ...(summary ? { summary } : {}),
    units: 'mm',
    parts,
    ...(components.length ? { components } : {}),
    ...(object ? { object } : {}),
    version: version >= 1 && version < 100_000 ? version : 1,
    ...(environment ? { environment } : {})
  };
};

/** What a card is given, read safely: the scene plus the marks for this version. */
export const normalizeDesignData = (v: unknown): Design3DData | null => {
  const scene = normalizeScene(v);
  if (!scene?.parts.length || !isRecord(v)) return null;
  const known = new Set(scene.parts.map((p) => p.id));
  const changed = normalizeIds(v.changed, L.allParts).filter((id) => known.has(id));
  const focus = normalizeIds(v.focus, L.focus).filter((id) => known.has(id));
  const notes = normalizeCallouts(v.callouts, known);
  const removed = Array.isArray(v.removed) ? v.removed.map((r) => normalizeText(r, L.name)).filter(Boolean).slice(0, 24) : [];
  const warnings = Array.isArray(v.warnings) ? v.warnings.map((w) => normalizeText(w, 200)).filter(Boolean).slice(0, 12) : [];
  return {
    ...scene,
    ...(changed.length ? { changed } : {}),
    ...(removed.length ? { removed } : {}),
    ...(focus.length ? { focus } : {}),
    ...(notes.length ? { callouts: notes } : {}),
    ...(warnings.length ? { warnings } : {}),
    ...(v.density === 'compact' || v.density === 'detailed' ? { density: v.density } : {})
  };
};
