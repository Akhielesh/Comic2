// One chat answer's work on a 3D design. A model may call `build_3d_design` several times in one answer (build,
// read the checks, fix), so the calls share one session: each call changes the result of the one before, while
// the version, the "what changed" marks and the removed parts are all counted against the design the answer
// started from. The person sees one new version per answer, with everything that answer changed marked.

import { DESIGN_LIMITS, DESIGN_MATERIAL_IDS, DESIGN_PART_KINDS, type Design3DData, type DesignScene, type DesignUpdateInput } from './spec.js';
import { applyDesignUpdate, rebuildScene, type DesignUpdateResult } from './compose.js';
import { designBases, findBase } from './bases/index.js';
import { designComponents } from './components/index.js';
import { describeUpdate } from './describe.js';
import { KNOWLEDGE } from './knowledge.js';
import { loosen } from './loosen.js';
import { repairDesign } from './repair.js';
import { reviewDesign, type Finding } from './review.js';
import type { SolvedDesign } from './solve.js';
import { runDesignEngines, type EngineReport } from './engines.js';
import './engines/index.js';

export interface DesignCallResult {
  /** The card's data, or null when the call left nothing to draw. */
  data: Design3DData | null;
  /** What the model reads back. */
  content: string;
  solved?: SolvedDesign;
  reports?: EngineReport[];
  findings?: Finding[];
}

export interface DesignSession {
  /** The design as it stands after the calls so far. */
  current: () => DesignScene | null;
  apply: (input: DesignUpdateInput) => DesignCallResult;
}

/** What a call asked for that the library does not have, said back so that the next call can do better. */
const missing = (input: DesignUpdateInput): string => {
  const base = input.base as { use?: unknown; type?: unknown } | string | undefined;
  const asked = typeof base === 'string' ? base : (base?.use ?? base?.type);
  return typeof asked === 'string' && !findBase(asked) ? ` (there is no base "${asked.replace(/[^\w -]/g, '').slice(0, 40)}")` : '';
};

/** `ask` is what the person wrote: it says what kind of thing the design is when the call does not. */
export const createDesignSession = (base: DesignScene | null, ask?: string): DesignSession => {
  let current = base;
  let started = !base;
  let calls = 0;
  const changed = new Set<string>();
  const removed = new Set<string>();

  return {
    current: () => current,
    apply: (written) => {
      const input = loosen(written);
      const update = applyDesignUpdate(current, input, ask);
      if (!update) {
        return {
          data: null,
          content: current
            ? 'Nothing was changed: that call would leave the design with no parts. Send what is new or different, or ids to remove.'
            : `Nothing to draw yet${missing(input)}: send a "base" (${designBases().map((b) => b.use).join(', ')}), "components" or "parts". A part needs an id, a name, a kind and its sizes in millimetres.`
        };
      }
      calls += 1;
      if (update.started) {
        started = true;
        changed.clear();
        removed.clear();
      } else {
        for (const id of update.changed) changed.add(id);
        for (const name of update.removed) removed.add(name);
      }
      const fixed = repairDesign(update.scene);
      // One version per answer, however many calls it took.
      const scene: DesignScene = { ...fixed.scene, version: started ? 1 : (base as DesignScene).version + 1 };
      current = scene;
      const { solved, solids, clusters } = fixed;
      const reports = runDesignEngines(scene, solved);
      const findings = reviewDesign({ scene, solved, solids, clusters, sweeps: update.built.sweeps, reports });
      // A component that changed is marked on every part it is made of.
      const marks = started ? [] : scene.parts.filter((p) => changed.has(p.id) || (p.of !== undefined && changed.has(p.of))).map((p) => p.id);
      const told: DesignUpdateResult = { ...update, scene, started };
      const loose = findings.filter((f) => f.level === 'must' && !reports.some((r) => f.text.startsWith(`${r.label}: `)));
      return {
        data: {
          ...scene,
          ...(marks.length ? { changed: marks } : {}),
          ...(!started && removed.size ? { removed: [...removed].slice(0, 24) } : {}),
          ...(update.focus.length ? { focus: update.focus } : {}),
          ...(update.callouts.length ? { callouts: update.callouts } : {}),
          ...(loose.length ? { warnings: loose.map((f) => f.text.slice(0, 200)).slice(0, 6) } : {})
        },
        content: describeUpdate(told, solved, reports, { findings, repairs: fixed.notes, call: calls }),
        solved,
        reports,
        findings
      };
    }
  };
};

/** The design a page sent back with a chat turn, or null when it is not one or is too long to carry. */
export const readRequestDesign = (value: unknown): DesignScene | null => {
  if (!value || typeof value !== 'object') return null;
  let chars = 0;
  try {
    chars = JSON.stringify(value).length;
  } catch {
    return null;
  }
  return chars > DESIGN_LIMITS.requestChars ? null : rebuildScene(value);
};

export { requestDesignOf } from './request.js';

const vec3 = { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 } as const;

/** The JSON schema of `build_3d_design`'s arguments. Kept loose on purpose: normalizeParts is the real gate. */
export const DESIGN_TOOL_PARAMETERS = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'A short name for the object.' },
    summary: { type: 'string', description: 'One line on what it is.' },
    object: { type: 'string', enum: KNOWLEDGE.map((k) => k.id), description: 'What kind of thing it is, when it is one of these.' },
    base: {
      type: 'object',
      description: 'An engineered starting point: a whole machine laid out by calculation from a few figures. Use it first whenever one fits, then change it with components and parts in the same or the next call.',
      properties: { use: { type: 'string', enum: designBases().map((b) => b.use) }, params: { type: 'object', additionalProperties: true } },
      required: ['use']
    },
    components: {
      type: 'array',
      description: 'Real, detailed things from the library, by a few figures. To change one in the design, send its id and only what changes.',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Short, lowercase, unique: "front-wheel".' },
          name: { type: 'string' },
          use: { type: 'string', enum: designComponents().map((c) => c.use) },
          params: { type: 'object', additionalProperties: true, description: 'Its figures, as the guide lists them.' },
          on: { type: 'string', description: 'Mount it on another component\'s port, exactly lined up: "fork.axle", "motor.shaft". Best way to place one.' },
          turn: { type: 'number', description: 'Degrees about that port.' },
          position: vec3,
          rotation: vec3,
          parent: { type: 'string' },
          attach: { type: 'object', properties: { to: { type: 'string' }, face: { type: 'string', enum: ['top', 'bottom', 'left', 'right', 'front', 'back'] }, offset: vec3, gap: { type: 'number' } }, required: ['to', 'face'] },
          repeat: { type: 'object', properties: { type: { type: 'string', enum: ['radial', 'linear', 'mirror'] }, count: { type: 'integer' }, axis: { type: 'string', enum: ['x', 'y', 'z'] }, start: { type: 'number' }, step: vec3 }, required: ['type'] },
          tweak: { type: 'object', additionalProperties: true, description: 'Changes to its own parts by short name: {"rim": {"color": "#c0c0c0"}, "band": {"hide": true}}.' }
        },
        required: ['id']
      }
    },
    parts: {
      type: 'array',
      description: 'Hand-written parts: bodywork, frames, anything the library does not have. To change one in the design, send its id and only what changes.',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Short, lowercase, unique: "arm", "motor-mount".' },
          name: { type: 'string' },
          kind: { type: 'string', enum: [...DESIGN_PART_KINDS], description: 'Needed for a new part.' },
          size: { ...vec3, description: 'box: [x, y, z] in mm.' },
          radius: { type: 'number' },
          radiusTop: { type: 'number' },
          innerRadius: { type: 'number' },
          tubeRadius: { type: 'number' },
          height: { type: 'number' },
          sides: { type: 'integer' },
          round: { type: 'number' },
          profile: { type: 'array', items: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 } },
          smooth: { type: 'boolean' },
          sections: {
            type: 'array',
            description: 'loft: cross-sections, bottom to top.',
            items: {
              type: 'object',
              properties: { z: { type: 'number' }, size: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 }, power: { type: 'number' }, offset: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 } },
              required: ['z', 'size']
            }
          },
          holes: {
            type: 'array',
            items: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, d: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' } }, required: ['x', 'y'] }
          },
          path: { type: 'array', items: vec3 },
          section: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: 'pipe: [width, height] of a flat or square bar instead of radius.' },
          power: { type: 'number', description: 'pipe section squareness: 2 oval, 5 rounded square.' },
          scale: { type: 'array', items: { type: 'number' }, description: 'pipe: size at each path point, as a share: tapers it.' },
          span: { type: 'number', description: 'wing: tip to tip, or one panel when side is right or left.' },
          rootChord: { type: 'number' },
          tipChord: { type: 'number' },
          sweep: { type: 'number', description: 'wing: degrees the leading edge sweeps back.' },
          dihedral: { type: 'number' },
          twist: { type: 'number' },
          thickness: { type: 'number', description: 'wing: thickness as a share of the chord, 0.03 to 0.3.' },
          camber: { type: 'number' },
          side: { type: 'string', enum: ['both', 'right', 'left'] },
          stations: {
            type: 'array',
            description: 'wing: sections from root to tip, for a curved outline or a twisted blade.',
            items: { type: 'object', properties: { at: { type: 'number' }, chord: { type: 'number' }, back: { type: 'number' }, up: { type: 'number' }, twist: { type: 'number' }, thickness: { type: 'number' } }, required: ['at', 'chord'] }
          },
          glow: { type: 'number', description: '0 to 1: the part gives off light.' },
          cut: { type: 'string', description: 'The id of the part this shape is cut out of. The shape is not drawn.' },
          position: vec3,
          rotation: { ...vec3, description: 'Degrees about X, then Y, then Z.' },
          parent: { type: 'string' },
          attach: {
            type: 'object',
            properties: {
              to: { type: 'string' },
              face: { type: 'string', enum: ['top', 'bottom', 'left', 'right', 'front', 'back'] },
              offset: vec3,
              gap: { type: 'number' }
            },
            required: ['to', 'face']
          },
          repeat: {
            type: 'object',
            properties: {
              type: { type: 'string', enum: ['radial', 'linear', 'mirror'] },
              count: { type: 'integer' },
              axis: { type: 'string', enum: ['x', 'y', 'z'] },
              start: { type: 'number' },
              sweep: { type: 'number' },
              step: vec3,
              about: { description: 'radial: "self" turns the copies about this part\'s own centre (spokes, bolts written at a hub); [x,y,z] about a point.' }
            },
            required: ['type']
          },
          material: { type: 'string', enum: DESIGN_MATERIAL_IDS.filter((m) => m !== 'generic') },
          color: { type: 'string', description: '#rrggbb' },
          opacity: { type: 'number' },
          fill: { type: 'number' },
          note: { type: 'string', description: 'What the part does, in one sentence.' },
          group: { type: 'string' },
          specs: {
            type: 'object',
            description: 'What is known about the real part, per copy, for the engines.',
            properties: {
              massG: { type: 'number', description: 'Real mass in grams, when known.' },
              voltage: { type: 'number' },
              capacityMah: { type: 'number' },
              capacityWh: { type: 'number' },
              maxCurrentA: { type: 'number' },
              powerW: { type: 'number', description: 'Watts at full use.' },
              currentA: { type: 'number' },
              duty: { type: 'number', description: 'Share of full use in normal running, 0 to 1.' },
              thrustG: { type: 'number', description: 'Most thrust in grams-force.' },
              heatW: { type: 'number' },
              maxTempC: { type: 'number' },
              cooling: { type: 'string', enum: ['air', 'liquid'], description: 'Air is driven over it, or liquid through it.' },
              outputVoltage: { type: 'number', description: 'What a regulator or converter puts out.' },
              sealed: { type: 'boolean', description: 'Keeps water out.' }
            }
          }
        },
        required: ['id']
      }
    },
    remove: { type: 'array', items: { type: 'string' }, description: 'Ids of components or parts to take out. What stood on them goes too.' },
    fresh: { type: 'boolean', description: 'True only to start a different object instead of changing the design in the chat.' },
    focus: { type: 'array', items: { type: 'string' }, description: 'Ids of parts to point at.' },
    callouts: {
      type: 'array',
      items: { type: 'object', properties: { part: { type: 'string' }, text: { type: 'string' } }, required: ['part', 'text'] },
      description: 'Short labels pinned to parts.'
    },
    environment: {
      type: 'object',
      description: 'Where the design is used, for the engines.',
      properties: { fluid: { type: 'string', enum: ['fresh_water', 'sea_water'] }, ambientC: { type: 'number' }, altitudeM: { type: 'number', description: 'Metres above the sea it works at.' }, speedKmh: { type: 'number', description: 'Its normal speed through the air.' } }
    }
  }
} as const;
