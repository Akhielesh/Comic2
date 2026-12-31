import { DESIGN_MATERIALS, type DesignAxis, type DesignMaterialId, type Vec3 } from '../../../../shared/design3d/spec';
import { tidyNumber, type SolvedDesign, type SolvedPart } from '../../../../shared/design3d/solve';
import { reportLevel, type CheckLevel, type EngineCheck, type EngineReport } from '../../../../shared/design3d/engines';
import type { StageBuild, StageMeasure, StageSection, StageView, Verdict, ViewMode } from './engine';

// The logic behind the 3D design interface, with no React and no three.js: which parts a filter keeps, the
// order of the part list, what a check colours, what Isolate keeps, the scale bar and the axis triad of the
// heads-up layer, and the keyboard shortcuts. Every figure the
// interface shows is worked out here from the solved design, so it can be tested without a browser.

// ---- what the stage is asked and what it reports --------------------------------------------------------

// The stage's own words for what this interface asks of it and reads from it (types only: nothing of the 3D
// engine is loaded by naming them): a check's verdict as a colour, the cut-away, a measured distance, how the
// view is turned, and the progress of the assembly.
export type { StageBuild, StageMeasure, StageSection, StageView, Verdict };

// ---- checks ----------------------------------------------------------------------------------------------

const LEVEL_RANK: Record<CheckLevel, number> = { ok: 0, note: 1, warn: 2, fail: 3 };

export const worseLevel = (a: CheckLevel, b: CheckLevel): CheckLevel => (LEVEL_RANK[b] > LEVEL_RANK[a] ? b : a);

/** Reports with the worst finding first; reports on the same level keep the engines' order. */
export const leadingReports = (reports: readonly EngineReport[]): EngineReport[] =>
  reports
    .map((report, index) => ({ report, index, rank: LEVEL_RANK[reportLevel(report)] }))
    .sort((a, b) => b.rank - a.rank || a.index - b.index)
    .map((r) => r.report);

/** A report's checks with what needs a look first. */
export const leadingChecks = (checks: readonly EngineCheck[]): EngineCheck[] =>
  checks
    .map((check, index) => ({ check, index }))
    .sort((a, b) => LEVEL_RANK[b.check.level] - LEVEL_RANK[a.check.level] || a.index - b.index)
    .map((c) => c.check);

const levelsOf = (checks: readonly EngineCheck[], into = new Map<string, CheckLevel>()): Map<string, CheckLevel> => {
  for (const c of checks) {
    for (const id of c.parts ?? []) into.set(id, worseLevel(into.get(id) ?? 'ok', c.level));
  }
  return into;
};

/** Every part a check names, with the worst level any check gave it. */
export const partLevels = (reports: readonly EngineReport[]): Map<string, CheckLevel> => {
  const out = new Map<string, CheckLevel>();
  for (const r of reports) levelsOf(r.checks, out);
  return out;
};

/** The stage has three colours: a note is not a fault, so its parts are drawn as fine. */
const VERDICT: Record<CheckLevel, Verdict> = { ok: 'ok', note: 'ok', warn: 'warn', fail: 'fail' };

/** How the stage colours the parts some checks name: each part by its worst verdict. */
export const tintsOf = (checks: readonly EngineCheck[]): Map<string, Verdict> => new Map([...levelsOf(checks)].map(([id, level]) => [id, VERDICT[level]]));

/** The parts of a design that still exist, from a list of ids a check or a version gave. */
export const knownParts = (solved: SolvedDesign, ids: readonly string[]): string[] => ids.filter((id) => solved.parts.some((p) => p.part.id === id));

// ---- filters ---------------------------------------------------------------------------------------------

export interface PartFilter {
  /** Any of these groups; empty means every group. */
  groups: readonly string[];
  /** Any of these materials; empty means every material. */
  materials: readonly string[];
  /** Only parts a check names. */
  named: boolean;
  /** Only parts this version added or changed. */
  changed: boolean;
  /** Words in the part's name. */
  query: string;
}

export const NO_FILTER: PartFilter = { groups: [], materials: [], named: false, changed: false, query: '' };

export const filterOn = (f: PartFilter): boolean => f.groups.length > 0 || f.materials.length > 0 || f.named || f.changed || f.query.trim() !== '';

/** The heading a part with no group is listed under. */
export const UNGROUPED = 'Parts';

export const groupOf = (sp: SolvedPart): string => sp.part.group || UNGROUPED;

export const materialIdOf = (sp: SolvedPart): DesignMaterialId => (sp.part.material && sp.part.material in DESIGN_MATERIALS ? sp.part.material : 'generic');

export interface Facet {
  value: string;
  label: string;
  /** Parts, not copies. */
  count: number;
}

const facets = (solved: SolvedDesign, key: (sp: SolvedPart) => string, label: (value: string) => string): Facet[] => {
  const out: Facet[] = [];
  for (const sp of solved.parts) {
    const value = key(sp);
    const found = out.find((f) => f.value === value);
    if (found) found.count += 1;
    else out.push({ value, label: label(value), count: 1 });
  }
  return out;
};

/** The groups of a design in the order they first appear. */
export const groupFacets = (solved: SolvedDesign): Facet[] => facets(solved, groupOf, (v) => v);

/** The materials a design uses, most used first. */
export const materialFacets = (solved: SolvedDesign): Facet[] =>
  facets(solved, materialIdOf, (v) => DESIGN_MATERIALS[v as DesignMaterialId].label).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

export interface FilterContext {
  /** Parts a check names. */
  named: ReadonlySet<string> | ReadonlyMap<string, unknown>;
  /** Parts this version added or changed. */
  changed: ReadonlySet<string>;
}

/** The ids of the parts a filter keeps. Kinds of filter narrow each other; choices inside one kind widen it. */
export const matchingParts = (solved: SolvedDesign, f: PartFilter, ctx: FilterContext): Set<string> => {
  const words = f.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const out = new Set<string>();
  for (const sp of solved.parts) {
    const id = sp.part.id;
    if (f.groups.length && !f.groups.includes(groupOf(sp))) continue;
    if (f.materials.length && !f.materials.includes(materialIdOf(sp))) continue;
    if (f.named && !ctx.named.has(id)) continue;
    if (f.changed && !ctx.changed.has(id)) continue;
    const name = sp.part.name.toLowerCase();
    if (words.some((w) => !name.includes(w))) continue;
    out.add(id);
  }
  return out;
};

/** The parts a filter leaves out: the stage draws them faint. Empty when no filter is on. */
export const ghostedParts = (solved: SolvedDesign, f: PartFilter, ctx: FilterContext): Set<string> => {
  if (!filterOn(f)) return new Set();
  const kept = matchingParts(solved, f, ctx);
  return new Set(solved.parts.map((p) => p.part.id).filter((id) => !kept.has(id)));
};

export const toggled = <T,>(list: readonly T[], value: T): T[] => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

// ---- components ------------------------------------------------------------------------------------------

/** A component of the design (a wheel, a battery pack) as people know it: one thing, made of several parts. */
export interface Assembly {
  id: string;
  name: string;
  parts: SolvedPart[];
  /** Grams, every copy counted. */
  mass: number;
}

/** The design's components, by id. */
export const assembliesOf = (solved: SolvedDesign): Map<string, Assembly> => {
  const out = new Map<string, Assembly>();
  for (const f of solved.frames) out.set(f.component.id, { id: f.component.id, name: f.component.name, parts: [], mass: 0 });
  for (const sp of solved.parts) {
    const whole = sp.part.of ? out.get(sp.part.of) : undefined;
    if (!whole) continue;
    whole.parts.push(sp);
    whole.mass += massOfAll(sp);
  }
  return out;
};

/** What a part is called inside its component: "tyre", not "Front wheel: tyre", under the heading "Front wheel". */
export const nameWithin = (sp: SolvedPart, whole: Assembly | undefined): string => {
  const start = whole ? `${whole.name}: ` : '';
  const name = start && sp.part.name.startsWith(start) ? sp.part.name.slice(start.length) : sp.part.name;
  return start && name ? name.charAt(0).toUpperCase() + name.slice(1) : sp.part.name;
};

/** Parts said the way people would say them: a component once, by its name, however many of its parts are meant. */
export const namesOf = (solved: SolvedDesign, ids: Iterable<string>): string[] => {
  const whole = assembliesOf(solved);
  const out = new Set<string>();
  for (const id of ids) {
    const sp = solved.parts.find((p) => p.part.id === id);
    if (sp) out.add((sp.part.of && whole.get(sp.part.of)?.name) || sp.part.name);
  }
  return [...out];
};

/** What holds a part or a component up: the id of another part or component. */
const heldBy = (item: { attach?: { to: string }; parent?: string }): string | undefined => item.attach?.to ?? item.parent;

/** Each thing of the design that is placed by itself (a component, or a part of its own) and the id of what it is on. */
const standing = (solved: SolvedDesign): { id: string; name: string; on?: string; first?: string }[] => {
  const whole = assembliesOf(solved);
  return [
    ...solved.frames.map((f) => ({ id: f.component.id, name: f.component.name, on: heldBy(f.component), first: whole.get(f.component.id)?.parts[0]?.part.id })),
    ...solved.parts.filter((p) => !(p.part.of && whole.has(p.part.of))).map((p) => ({ id: p.part.id, name: p.part.name, on: p.holder ?? heldBy(p.part), first: p.part.id }))
  ];
};

export interface PartLink {
  /** The part to pick to see it. */
  part: string;
  name: string;
}

/** Where a part belongs: its component, what that sits on, and what sits on it in turn. */
export const placeOf = (solved: SolvedDesign, sp: SolvedPart): { whole?: Assembly; on?: PartLink; carries: PartLink[] } => {
  const whole = sp.part.of ? assembliesOf(solved).get(sp.part.of) : undefined;
  const things = standing(solved);
  const link = (t: (typeof things)[number] | undefined): PartLink | undefined => (t?.first ? { part: t.first, name: t.name } : undefined);
  /** A thing, or the component whose part it names. */
  const thing = (id: string | undefined) => things.find((t) => t.id === id) ?? things.find((t) => t.id === solved.parts.find((p) => p.part.id === id)?.part.of);
  const self = whole?.id ?? sp.part.id;
  const on = thing(self)?.on;
  return {
    ...(whole ? { whole } : {}),
    ...(on && thing(on)?.id !== self ? { on: link(thing(on)) } : {}),
    carries: things.filter((t) => t.id !== self && t.on && thing(t.on)?.id === self && (whole !== undefined || t.on === sp.part.id)).flatMap((t) => link(t) ?? [])
  };
};

// ---- the part list ---------------------------------------------------------------------------------------

export type PartOrder = 'design' | 'mass' | 'name';

/** Grams for every copy of a part. */
export const massOfAll = (sp: SolvedPart): number => sp.mass * sp.instances.length;

/** A part's share of the design's mass, 0 to 1 (0 when nothing has mass). */
export const massShare = (solved: SolvedDesign, sp: SolvedPart): number => (solved.mass > 0 ? Math.min(1, massOfAll(sp) / solved.mass) : 0);

/** "24.8%", "under 1%". */
export const shareWords = (share: number): string => (share <= 0 ? '0%' : share < 0.01 ? 'under 1%' : `${tidyNumber(share * 100)}%`);

export interface PartSection {
  /** The group's name, or null for a list with no headings. */
  name: string | null;
  parts: SolvedPart[];
  /** Grams, every copy counted. */
  mass: number;
}

/** The part list: as designed it keeps the groups; by mass or by name it is one list. */
export const orderedParts = (solved: SolvedDesign, order: PartOrder): PartSection[] => {
  if (order === 'design') {
    const out: PartSection[] = [];
    for (const sp of solved.parts) {
      const name = groupOf(sp);
      const section = out.find((s) => s.name === name);
      if (section) {
        section.parts.push(sp);
        section.mass += massOfAll(sp);
      } else out.push({ name, parts: [sp], mass: massOfAll(sp) });
    }
    return out;
  }
  const parts = [...solved.parts].sort((a, b) => (order === 'mass' ? massOfAll(b) - massOfAll(a) : 0) || a.part.name.localeCompare(b.part.name));
  return [{ name: null, parts, mass: solved.mass }];
};

// ---- what a part sits on ---------------------------------------------------------------------------------

/** A part with everything attached to it, down the whole chain: what Isolate keeps. */
export const withAttached = (solved: SolvedDesign, id: string): Set<string> => {
  const out = new Set<string>([id]);
  // A component is one thing: with any part of it comes the whole of it, and what is mounted on it.
  const whole = new Set<string>();
  const of = solved.parts.find((p) => p.part.id === id)?.part.of;
  if (of) whole.add(of);
  const has = (on: string | undefined): boolean => on !== undefined && (out.has(on) || whole.has(on));
  // A part is placed after its holder, so one pass in the design's solved order is not enough when the list is
  // written out of order: repeat until nothing is added.
  for (let grew = true; grew; ) {
    grew = false;
    for (const f of solved.frames) {
      if (!whole.has(f.component.id) && has(heldBy(f.component))) {
        whole.add(f.component.id);
        grew = true;
      }
    }
    for (const p of solved.parts) {
      if (!out.has(p.part.id) && (p.part.of && whole.has(p.part.of) ? true : !p.part.of && has(p.holder ?? heldBy(p.part)))) {
        out.add(p.part.id);
        grew = true;
      }
    }
  }
  return out;
};

/** The parts to hide: the ones the person hid, and with a part isolated every part that is not attached to it. */
export const hiddenParts = (solved: SolvedDesign, hidden: ReadonlySet<string>, isolated: string | null): ReadonlySet<string> => {
  if (!isolated || !solved.parts.some((p) => p.part.id === isolated)) return hidden;
  const keep = withAttached(solved, isolated);
  const out = new Set(hidden);
  for (const p of solved.parts) if (!keep.has(p.part.id)) out.add(p.part.id);
  return out;
};

// ---- lengths, the scale bar, the cut ---------------------------------------------------------------------

/** "50 mm", "1.2 m". */
export const lengthWords = (mm: number): string => (Math.abs(mm) >= 1000 ? `${tidyNumber(mm / 1000)} m` : `${tidyNumber(mm)} mm`);

export interface ScaleBar {
  /** The round length the bar stands for. */
  mm: number;
  /** How long the bar is on screen. */
  px: number;
  label: string;
}

/**
 * The longest round length (1, 2 or 5 times a power of ten) whose bar fits in `maxPx` at this zoom, or null
 * when the stage has not said how big a pixel is.
 */
export const scaleBar = (mmPerPx: number, maxPx = 96): ScaleBar | null => {
  if (!Number.isFinite(mmPerPx) || mmPerPx <= 0 || maxPx <= 0) return null;
  const room = mmPerPx * maxPx;
  const power = 10 ** Math.floor(Math.log10(room));
  const step = [5, 2, 1].find((s) => s * power <= room) ?? 1;
  // Float noise (0.1 × 3 and the like) would show as "0.30000000000000004 mm".
  const mm = Number((step * power).toPrecision(6));
  return { mm, px: mm / mmPerPx, label: lengthWords(mm) };
};

const AXIS_INDEX: Record<DesignAxis, 0 | 1 | 2> = { x: 0, y: 1, z: 2 };

/** Where each axis starts, in words: the design's X runs left to right, Y front to back, Z bottom to top. */
export const AXIS_WORDS: Record<DesignAxis, { across: string; from: string }> = {
  x: { across: 'width', from: 'the left' },
  y: { across: 'depth', from: 'the front' },
  z: { across: 'height', from: 'the bottom' }
};

/** How far along its axis a cut sits, in millimetres from that axis's start. */
export const sectionOffset = (solved: SolvedDesign, section: StageSection): number => Math.max(0, Math.min(1, section.at)) * solved.size[AXIS_INDEX[section.axis]];

/** "171 mm from the left". */
export const sectionWords = (solved: SolvedDesign, section: StageSection): string => `${lengthWords(sectionOffset(solved, section))} from ${AXIS_WORDS[section.axis].from}`;

/** A measured distance split along the design's axes. */
export const measureSpans = (m: StageMeasure): Vec3 => [Math.abs(m.to[0] - m.from[0]), Math.abs(m.to[1] - m.from[1]), Math.abs(m.to[2] - m.from[2])];

// ---- the view --------------------------------------------------------------------------------------------

const RAD = Math.PI / 180;

/** A turn as people read it, 0 to 359. */
export const turnDegrees = (degrees: number): number => ((Math.round(degrees) % 360) + 360) % 360;

export interface TriadAxis {
  axis: DesignAxis;
  /** Where the tip of a unit axis lands on screen: right is +x, up is +y. */
  x: number;
  y: number;
  /** How much the axis points at the eye, -1 to 1: an axis pointing away is drawn fainter. */
  toward: number;
}

/**
 * The design's three axes as the eye sees them. Azimuth 0 looks from the front (the eye on the -Y side) and
 * grows as the eye goes round to the right (90 is the view from the right); elevation is the eye's height
 * above the ground plane (90 looks straight down). Farthest axis first, so the nearest is drawn on top.
 */
export const triadAxes = (azimuth: number, elevation: number): TriadAxis[] => {
  const a = azimuth * RAD;
  const e = elevation * RAD;
  const axes: TriadAxis[] = [
    { axis: 'x', x: Math.cos(a), y: -Math.sin(a) * Math.sin(e), toward: Math.cos(e) * Math.sin(a) },
    { axis: 'y', x: Math.sin(a), y: Math.cos(a) * Math.sin(e), toward: -Math.cos(e) * Math.cos(a) },
    { axis: 'z', x: 0, y: Math.cos(e), toward: Math.sin(e) }
  ];
  return axes.sort((p, q) => p.toward - q.toward);
};

// ---- the keyboard ----------------------------------------------------------------------------------------

export const LOOK_KEYS: readonly ViewMode[] = ['hologram', 'solid', 'xray', 'blueprint'];

export type StageKeyAction =
  | { type: 'look'; look: ViewMode }
  | { type: 'fit' }
  | { type: 'measure' }
  | { type: 'section' }
  | { type: 'labels' }
  | { type: 'nudge'; by: number }
  | { type: 'clear' };

/** What a key does while the 3D view has the keyboard, or null when it is not a shortcut. */
export const stageKeyAction = (key: string): StageKeyAction | null => {
  if (key >= '1' && key <= '4' && key.length === 1) return { type: 'look', look: LOOK_KEYS[Number(key) - 1] };
  switch (key.length === 1 ? key.toLowerCase() : key) {
    case 'f':
      return { type: 'fit' };
    case 'm':
      return { type: 'measure' };
    case 'x':
      return { type: 'section' };
    case 'l':
      return { type: 'labels' };
    case '[':
      return { type: 'nudge', by: -0.02 };
    case ']':
      return { type: 'nudge', by: 0.02 };
    case 'Escape':
      return { type: 'clear' };
    default:
      return null;
  }
};

/** The shortcuts as the help lists them. */
export const SHORTCUTS: readonly { keys: readonly string[]; does: string }[] = [
  { keys: ['1', '2', '3', '4'], does: 'Hologram, solid, X-ray, blueprint' },
  { keys: ['F'], does: 'Fit the whole design' },
  { keys: ['M'], does: 'Measure between two points' },
  { keys: ['X'], does: 'Cut the design open' },
  { keys: ['[', ']'], does: 'Move the cut' },
  { keys: ['L'], does: 'Labels on or off' },
  { keys: ['Esc'], does: 'Clear the pick' }
];
