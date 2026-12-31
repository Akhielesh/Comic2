// From what a model wrote to a design: a base laid out, components and parts added, changed or taken out by id, and
// everything built and placed again. The design keeps what was written (a component with its figures, a part with its
// shape); what the components are made of is worked out from that each time, so a change always lands exactly.

import { findBase } from './bases/index.js';
import { assemble, findComponent, readValues, type Assembled } from './components/index.js';
import { knowledgeOf, recognise } from './knowledge.js';
import { standUp, type Held } from './upright.js';
import { normalizeCallouts, normalizeEnvironment, normalizeIds, normalizeScene, normalizeText, slugId } from './normalize.js';
import { DESIGN_LIMITS, type DesignCallout, type DesignComponent, type DesignPart, type DesignScene, type DesignUpdateInput } from './spec.js';

type Raw = Record<string, unknown>;
const isRecord = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const records = (v: unknown): Raw[] => (Array.isArray(v) ? v.filter(isRecord) : []);

/** A placed component as it would be written: what is worked out (its size, where a port put it) is left to be worked out again. */
const rawComponent = (c: DesignComponent): Raw => {
  const { extent: _e, params, on, turn, offset, position, rotation, parent, attach, ...rest } = c;
  return { ...rest, params, ...(on ? { on, ...(turn ? { turn } : {}), ...(offset ? { offset } : {}) } : { ...(attach ? { attach } : { ...(position ? { position } : {}), ...(parent ? { parent } : {}) }), ...(rotation ? { rotation } : {}) }) };
};

const PLACE = ['position', 'at', 'attach', 'on', 'mount', 'parent', 'turn', 'offset'] as const;

/** One item over another with the same id: what the new one does not say stays, except where it is, which goes as a whole. */
const merged = (old: Raw, next: Raw): Raw => {
  const moved = PLACE.some((k) => next[k] !== undefined);
  const base = moved ? Object.fromEntries(Object.entries(old).filter(([k]) => !(PLACE as readonly string[]).includes(k))) : old;
  const { params: a, tweak: ta, ...rest } = base;
  const { params: b, tweak: tb, ...over } = next;
  // A component's figures may be written flat or in `params`: the new flat ones must win over the old packed ones.
  const flat = isRecord(a) ? Object.fromEntries(Object.entries(over).filter(([k]) => k in a)) : {};
  return { ...rest, ...over, ...(isRecord(a) || isRecord(b) ? { params: { ...(isRecord(a) ? a : {}), ...flat, ...(isRecord(b) ? b : {}) } } : {}), ...(isRecord(ta) || isRecord(tb) ? { tweak: { ...(isRecord(ta) ? ta : {}), ...(isRecord(tb) ? tb : {}) } } : {}) };
};

export interface DesignUpdateResult {
  scene: DesignScene;
  built: Assembled;
  /** Ids added or replaced by this update, a component's own parts included. */
  changed: string[];
  added: string[];
  /** Names of what was taken out (what stood on it goes with it). */
  removed: string[];
  dropped: string[];
  focus: string[];
  callouts: DesignCallout[];
  /** True when this update began a new design instead of changing the one in the chat. */
  started: boolean;
}

const partsOf = (parts: readonly DesignPart[]): Map<string, string> => {
  const out = new Map<string, string>();
  for (const p of parts) {
    const key = p.of ?? p.id;
    out.set(key, (out.get(key) ?? '') + JSON.stringify(p));
  }
  return out;
};

/** The design with its components built again: what a page sent back, ready to be changed or measured. */
export const rebuildScene = (value: unknown): DesignScene | null => {
  const read = normalizeScene(value);
  if (!read) return null;
  const known = new Set((read.components ?? []).map((c) => c.id));
  const own = read.parts.filter((p) => !p.of || !known.has(p.of));
  const built = assemble((read.components ?? []).map(rawComponent), own);
  if (!built.parts.length) return null;
  const { components: _c, ...rest } = read;
  return { ...rest, parts: built.parts.slice(0, DESIGN_LIMITS.allParts), ...(built.components.length ? { components: built.components } : {}) };
};

/**
 * Apply one `build_3d_design` call. With no design in the chat, `fresh`, or a `base`, it begins one. Otherwise items
 * replace or change the ones with the same id, `remove` takes them out with whatever stood on them, and the version
 * counts up. `ask` is what the person said, used to know what kind of thing it is when nobody names it. Null when
 * there would be nothing to draw.
 */
export const applyDesignUpdate = (base: DesignScene | null, input: DesignUpdateInput, ask?: string): DesignUpdateResult | null => {
  const notes: string[] = [];
  const wanted = isRecord(input.base) ? input.base : typeof input.base === 'string' ? { use: input.base } : null;
  const plan = wanted ? findBase(wanted.use ?? wanted.type ?? wanted.id) : undefined;
  if (wanted && !plan) notes.push(`there is no base "${normalizeText(wanted.use ?? wanted.type, 40)}"`);
  const startOver = !base || input.fresh === true || input.fresh === 'true' || Boolean(plan);

  const comps = new Map<string, Raw>();
  const parts = new Map<string, Raw>();
  const names = new Map<string, string>();
  const before = startOver ? new Map<string, string>() : partsOf((base as DesignScene).parts);
  let environment = normalizeEnvironment(input.environment);
  let title = normalizeText(input.title, DESIGN_LIMITS.title);
  let object = knowledgeOf(slugId(input.object).replace(/-/g, '_'))?.id ?? knowledgeOf(slugId(input.object))?.id;

  if (plan && wanted) {
    const { values, unknown } = readValues(plan, { ...wanted, ...(isRecord(wanted.params) ? wanted.params : {}) });
    notes.push(...unknown);
    const made = plan.make(values);
    for (const c of made.components) comps.set(String(c.id), c);
    for (const p of made.parts) parts.set(String(p.id), p);
    environment = { ...made.environment, ...environment };
    title ||= made.title;
    object ??= plan.object;
  } else if (!startOver && base) {
    for (const c of base.components ?? []) comps.set(c.id, rawComponent(c));
    const made = new Set((base.components ?? []).map((c) => c.id));
    for (const p of base.parts) if (!p.of || !made.has(p.of)) parts.set(p.id, p as unknown as Raw);
    environment = environment || base.environment ? { ...base.environment, ...environment } : undefined;
    title ||= base.title;
    object ??= base.object;
  }

  // What this call places: its placement is in the design's own sense, to be turned into its holder's axes below.
  const placedNow = new Set<string>();
  const places = (r: Raw): boolean => r.attach !== undefined || (r.parent !== undefined && (r.position !== undefined || r.at !== undefined || r.rotation !== undefined));

  /** A part made by a component, by the id it is drawn with: which component, and its short name there. */
  const madeBy = (id: string): [string, string] | null => {
    let best: string | null = null;
    for (const key of comps.keys()) if (id.startsWith(`${key}-`) && (!best || key.length > best.length)) best = key;
    return best ? [best, id.slice(best.length + 1)] : null;
  };
  const put = (item: Raw, i: number): void => {
    const id = slugId(item.id ?? item.name) || `part-${i + 1}`;
    const shape = item.kind ?? item.type ?? item.shape ?? item.use;
    if (places(item)) placedNow.add(id);
    // Something written among the parts that is a component, or a change to one.
    if (item.use !== undefined || (item.kind !== undefined && findComponent(item.kind) && !parts.has(id) && ['component', 'part'].includes(String(item.type ?? 'component')) && !DESIGN_KINDS.has(String(item.kind)))) {
      comps.set(id, comps.has(id) ? merged(comps.get(id) as Raw, { ...item, id }) : { ...item, id });
      return;
    }
    if (shape === undefined && comps.has(id)) {
      comps.set(id, merged(comps.get(id) as Raw, { ...item, id }));
      return;
    }
    const inside = parts.has(id) ? null : madeBy(id);
    if (inside && shape === undefined) {
      const { id: _i, name: _n, ...change } = item;
      comps.set(inside[0], merged(comps.get(inside[0]) as Raw, { tweak: { [inside[1]]: change } }));
      return;
    }
    if (shape === undefined && !parts.has(id)) {
      notes.push(`"${normalizeText(item.name ?? id, 60)}" is not in the design and says no shape`);
      return;
    }
    parts.set(id, shape === undefined ? merged(parts.get(id) as Raw, { ...item, id }) : { ...item, id });
  };
  records(input.components).forEach((c, i) => {
    const id = slugId(c.id ?? c.name) || slugId(c.use) || `component-${i + 1}`;
    let own = id;
    // Two written in one call under one id are two things; one written over an earlier one is a change to it.
    for (let n = 2; names.has(own); n += 1) own = `${id}-${n}`;
    names.set(own, own);
    if (places(c)) placedNow.add(own);
    comps.set(own, comps.has(own) ? merged(comps.get(own) as Raw, { ...c, id: own }) : { ...c, id: own });
  });
  records(input.parts).forEach(put);

  // Taking out, with whatever stood on it.
  const removed: string[] = [];
  const gone = new Set<string>();
  for (const id of normalizeIds(input.remove, DESIGN_LIMITS.allParts)) {
    if (comps.has(id) || parts.has(id)) gone.add(id);
    else {
      const inside = madeBy(id);
      if (inside) {
        comps.set(inside[0], merged(comps.get(inside[0]) as Raw, { tweak: { [inside[1]]: { hide: true } } }));
        removed.push(id);
      }
    }
  }
  const holderOf = (r: Raw): string => slugId((isRecord(r.attach) ? r.attach.to : undefined) ?? r.parent ?? String(r.on ?? r.mount ?? '').split('.')[0]);
  for (let grew = gone.size > 0; grew; ) {
    grew = false;
    for (const [id, r] of [...comps, ...parts]) {
      if (gone.has(id)) continue;
      const holder = holderOf(r);
      if (holder && (gone.has(holder) || (!comps.has(holder) && gone.has(madeBy(holder)?.[0] ?? '')))) {
        gone.add(id);
        grew = true;
      }
    }
  }
  for (const id of gone) {
    removed.push(normalizeText((comps.get(id) ?? parts.get(id))?.name, DESIGN_LIMITS.name) || id);
    comps.delete(id);
    parts.delete(id);
  }

  let built = assemble([...comps.values()], [...parts.values()]);
  if (!built.parts.length) return null;
  if (placedNow.size) {
    const known = new Map<string, Held>([...built.components, ...built.parts].map((p) => [p.id, { holder: p.attach?.to ?? p.parent, rotation: p.rotation }]));
    // Copied first: what the model sent is not ours to change.
    for (const id of placedNow) for (const map of [comps, parts]) if (map.has(id)) map.set(id, { ...(map.get(id) as Raw) });
    standUp(new Map([...comps, ...parts]), placedNow, known);
    built = assemble([...comps.values()], [...parts.values()]);
  }
  const all = built.parts.slice(0, DESIGN_LIMITS.allParts);
  if (built.parts.length > all.length) notes.push(`only the first ${DESIGN_LIMITS.allParts} parts are kept`);
  const summary = normalizeText(input.summary, DESIGN_LIMITS.summary) || (startOver ? '' : base?.summary ?? '');
  title ||= '3D design';
  object ??= (recognise(startOver ? ask : undefined) ?? recognise(title))?.id;
  const scene: DesignScene = {
    title,
    ...(summary ? { summary } : {}),
    units: 'mm',
    parts: all,
    ...(built.components.length ? { components: built.components } : {}),
    ...(object ? { object } : {}),
    version: startOver ? 1 : (base as DesignScene).version + 1,
    ...(environment && Object.keys(environment).length ? { environment } : {})
  };
  const after = partsOf(all);
  const added: string[] = [];
  const changed: string[] = [];
  for (const [key, text] of after) if (!before.has(key)) added.push(key);
    else if (before.get(key) !== text) changed.push(key);
  const known = new Set([...all.map((p) => p.id), ...built.components.map((c) => c.id)]);
  // A component is pointed at through its first part.
  const shown = (id: string): string => (all.some((p) => p.id === id) ? id : (all.find((p) => p.of === id)?.id ?? id));
  return {
    scene,
    built,
    changed: [...added, ...changed],
    added,
    removed,
    dropped: [...notes, ...built.notes],
    focus: normalizeIds(input.focus, DESIGN_LIMITS.focus).filter((id) => known.has(id)).map(shown),
    callouts: normalizeCallouts(input.callouts, known).map((c) => ({ ...c, part: shown(c.part) })),
    started: startOver
  };
};

const DESIGN_KINDS: ReadonlySet<string> = new Set(['box', 'cylinder', 'cone', 'sphere', 'capsule', 'torus', 'tube', 'extrude', 'lathe', 'loft', 'wing', 'pipe']);
