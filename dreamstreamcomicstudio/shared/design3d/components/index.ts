// The component library, and how a design's components become parts.

import { normalizeAttach, normalizeColor, normalizeMaterial, normalizeParts, normalizeRepeat, normalizeText, normalizeTurn, normalizeVec3, slugId } from '../normalize.js';
import { DESIGN_FACES, DESIGN_LIMITS, type DesignComponent, type DesignFace, type DesignPart, type DesignTweak, type Vec3 } from '../spec.js';
import { Kit, mounted, type Built, type ComponentModule, type Port, type Sweep, type Values } from './kit.js';
import { AIRFRAME } from './airframe.js';
import { ELECTRONICS } from './electronics.js';
import { PROPULSION } from './propulsion.js';
import { ROBOTICS } from './robotics.js';
import { VEHICLE } from './vehicle.js';

const LIBRARY = new Map<string, ComponentModule>();
const NAMES = new Map<string, ComponentModule>();

const wordOf = (v: unknown): string => (typeof v === 'string' ? v.trim().toLowerCase().replace(/[\s-]+/g, '_') : '');

export const registerComponent = (m: ComponentModule): void => {
  LIBRARY.set(m.use, m);
  for (const name of [m.use, ...(m.also ?? [])]) NAMES.set(name, m);
};
for (const m of [...VEHICLE, ...PROPULSION, ...ELECTRONICS, ...AIRFRAME, ...ROBOTICS]) registerComponent(m);

export const designComponents = (): ComponentModule[] => [...LIBRARY.values()];
export const findComponent = (use: unknown): ComponentModule | undefined => {
  const word = wordOf(use);
  return NAMES.get(word) ?? NAMES.get(word.replace(/s$/, ''));
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A component's figures from what was written: known names only, in range, with what was not understood named. */
export const readValues = (m: Pick<ComponentModule, 'params'>, raw: Record<string, unknown>): { values: Values; params: DesignComponent['params']; unknown: string[] } => {
  const values = { n: {}, s: {}, b: {} } as { n: Record<string, number>; s: Record<string, string>; b: Record<string, boolean> };
  const params: DesignComponent['params'] = {};
  const given = new Set<string>();
  const unknown: string[] = [];
  const byWord = new Map(Object.keys(raw).map((k) => [k.toLowerCase().replace(/[^a-z0-9]/g, ''), k]));
  for (const [name, spec] of Object.entries(m.params)) {
    const written = raw[name] ?? raw[byWord.get(name.toLowerCase()) ?? ''];
    if (spec.type === 'number') {
      const n = typeof written === 'string' && written.trim() ? Number(written) : written;
      const ok = typeof n === 'number' && Number.isFinite(n);
      values.n[name] = ok ? Math.min(spec.max, Math.max(spec.min, n)) : spec.initial;
      if (ok) params[name] = values.n[name];
      else if (written !== undefined && written !== null) unknown.push(`${name} needs a number`);
      if (ok) given.add(name);
    } else if (spec.type === 'choice') {
      const word = wordOf(written);
      const ok = spec.choices.includes(word);
      values.s[name] = ok ? word : spec.initial;
      if (ok) {
        params[name] = word;
        given.add(name);
      } else if (written !== undefined && written !== null && written !== '') unknown.push(`${name} is one of ${spec.choices.join(', ')}`);
    } else if (spec.type === 'flag') {
      const ok = typeof written === 'boolean' || written === 'true' || written === 'false';
      values.b[name] = ok ? written === true || written === 'true' : spec.initial;
      if (ok) {
        params[name] = values.b[name];
        given.add(name);
      }
    } else {
      const hex = normalizeColor(written);
      values.s[name] = hex ?? spec.initial;
      if (hex) {
        params[name] = hex;
        given.add(name);
      }
    }
  }
  return { values: { ...values, given }, params, unknown };
};

/** A component's parts, ports and size, in its own axes. */
export const buildComponent = (c: Pick<DesignComponent, 'id' | 'name' | 'use' | 'params' | 'tweak'>): Built | null => {
  const m = findComponent(c.use);
  if (!m) return null;
  const kit = new Kit(c.id, c.name, c.tweak);
  m.build(readValues(m, c.params).values, kit);
  return kit.finish();
};

const RESERVED = new Set(['id', 'name', 'use', 'kind', 'type', 'component', 'params', 'position', 'rotation', 'parent', 'attach', 'on', 'turn', 'offset', 'repeat', 'tweak', 'note', 'group', 'at', 'mount']);

const readTweak = (v: unknown): Record<string, DesignTweak> | undefined => {
  if (!isRecord(v)) return undefined;
  const out: Record<string, DesignTweak> = {};
  for (const [key, change] of Object.entries(v).slice(0, 40)) {
    if (!isRecord(change)) continue;
    const color = normalizeColor(change.color);
    const material = normalizeMaterial(change.material);
    const glow = typeof change.glow === 'number' && change.glow >= 0 ? Math.min(1, change.glow) : undefined;
    const one: DesignTweak = { ...(color ? { color } : {}), ...(material ? { material } : {}), ...(glow !== undefined ? { glow } : {}), ...(change.hide === true ? { hide: true } : {}) };
    if (Object.keys(one).length) out[slugId(key)] = one;
  }
  return Object.keys(out).length ? out : undefined;
};

export interface MountRequest {
  on: string;
  turn: number;
  offset?: Vec3;
}

/** A component as someone wrote it, read safely. Where it is mounted is worked out by placeComponents. */
export const readComponent = (v: unknown, index: number): { component?: DesignComponent; mount?: MountRequest; why?: string; notes: string[] } => {
  if (!isRecord(v)) return { why: `component ${index + 1} is not an object`, notes: [] };
  const use = v.use ?? v.component ?? v.kind ?? v.type;
  const m = findComponent(use);
  const id = slugId(v.id ?? v.name) || slugId(use) || `component-${index + 1}`;
  if (!m) return { why: `"${normalizeText(use, 40) || id}" is not in the library`, notes: [] };
  const flat = Object.fromEntries(Object.entries(v).filter(([key]) => !RESERVED.has(key)));
  const { params, unknown } = readValues(m, { ...flat, ...(isRecord(v.params) ? v.params : {}) });
  const name = normalizeText(v.name, DESIGN_LIMITS.name) || m.label;
  const tweak = readTweak(v.tweak);
  const out: DesignComponent = { id, name, use: m.use, params, extent: [[0, 0, 0], [0, 0, 0]], ...(tweak ? { tweak } : {}) };
  const attach = normalizeAttach(v.attach);
  const on = normalizeText(v.on ?? v.mount, 140).toLowerCase();
  const turn = typeof v.turn === 'number' && Number.isFinite(v.turn) ? v.turn : 0;
  const offset = normalizeVec3(v.offset);
  if (attach) out.attach = attach;
  else {
    const position = normalizeVec3(v.position ?? v.at);
    if (position && position.some((n) => n !== 0)) out.position = position;
    const parent = slugId(v.parent);
    if (parent) out.parent = parent;
  }
  const rotation = normalizeTurn(v.rotation);
  if (rotation) out.rotation = rotation;
  const repeat = normalizeRepeat(v.repeat);
  if (repeat) out.repeat = repeat;
  const notes = unknown.map((u) => `${name}: ${u}`);
  return { component: out, ...(on.includes('.') && !attach ? { mount: { on, turn, ...(offset ? { offset } : {}) } } : {}), notes };
};

export interface PlacedComponents {
  components: DesignComponent[];
  parts: DesignPart[];
  /** Everything that turns and needs room, with the component whose axes it is in. */
  sweeps: { component: string; sweep: Sweep }[];
  ports: Map<string, Record<string, Port>>;
  notes: string[];
}

/** Builds every component's parts and lines up the ones mounted on another's port. */
export const placeComponents = (list: { component: DesignComponent; mount?: MountRequest }[], ownParts: readonly DesignPart[]): PlacedComponents => {
  const notes: string[] = [];
  const built = new Map<string, Built>();
  for (const { component } of list) {
    const b = buildComponent(component);
    if (b) built.set(component.id, b);
  }
  const partIds = new Set(ownParts.map((p) => p.id));
  const components: DesignComponent[] = [];
  const parts: DesignPart[] = [];
  const sweeps: PlacedComponents['sweeps'] = [];
  for (const { component, mount } of list) {
    const b = built.get(component.id);
    if (!b) continue;
    let placed: DesignComponent = { ...component, extent: b.extent };
    if (mount) {
      const [target, portName = ''] = mount.on.split('.').map((w) => slugId(w));
      const port = built.get(target)?.ports[portName];
      const axis = findComponent(component.use)?.mount ?? 'z';
      if (target !== component.id && port) {
        const { attach: _a, position: _p, rotation: _r, ...rest } = placed;
        placed = { ...rest, ...mounted(port, axis, mount.turn, mount.offset), parent: target, on: mount.on, ...(mount.turn ? { turn: mount.turn } : {}), ...(mount.offset ? { offset: mount.offset } : {}) };
      } else if (partIds.has(target) && (DESIGN_FACES as readonly string[]).includes(portName)) {
        placed = { ...placed, attach: { to: target, face: portName as DesignFace, ...(mount.offset ? { offset: mount.offset } : {}) } };
      } else {
        const has = built.get(target)?.ports;
        notes.push(has ? `${component.name}: "${target}" has no port "${portName}"; it has ${Object.keys(has).join(', ') || 'none'}` : `${component.name}: there is no component "${target}" to mount on`);
      }
    }
    components.push(placed);
    parts.push(...b.parts);
    for (const sweep of b.sweeps) sweeps.push({ component: component.id, sweep });
  }
  // Read back through the same gate as anything else, so a page shows exactly what was measured here.
  const read = normalizeParts(parts, Number.MAX_SAFE_INTEGER);
  return { components, parts: read.parts, sweeps, ports: new Map([...built].map(([id, b]) => [id, b.ports])), notes };
};

export * from './kit.js';

export interface Assembled extends PlacedComponents {
  ownParts: DesignPart[];
}

/** Components and parts as written, read, built and placed: what a design is made from. */
export const assemble = (rawComponents: unknown, rawParts: unknown): Assembled => {
  const own = normalizeParts(rawParts);
  const read = (Array.isArray(rawComponents) ? rawComponents : []).slice(0, DESIGN_LIMITS.components).map(readComponent);
  const placed = placeComponents(
    read.flatMap((r) => (r.component ? [{ component: r.component, mount: r.mount }] : [])),
    own.parts
  );
  return { ...placed, ownParts: own.parts, parts: [...own.parts, ...placed.parts], notes: [...read.flatMap((r) => [...(r.why ? [r.why] : []), ...r.notes]), ...own.dropped, ...placed.notes] };
};
