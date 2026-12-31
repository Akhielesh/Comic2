// One chat answer's work on a 3D design. A model may call `build_3d_design` several times in one answer (build,
// read the checks, fix), so the calls share one session: each call changes the result of the one before, while
// the version, the "what changed" marks and the removed parts are all counted against the design the answer
// started from. The person sees one new version per answer, with everything that answer changed marked.

import { DESIGN_LIMITS, DESIGN_MATERIAL_IDS, DESIGN_PART_KINDS, type Design3DData, type DesignScene, type DesignUpdateInput } from './spec.js';
import { applyDesignUpdate, normalizeScene, type DesignUpdateResult } from './normalize.js';
import { describeUpdate } from './describe.js';
import { solveDesign, type SolvedDesign } from './solve.js';
import { runDesignEngines, type EngineReport } from './engines.js';
import './engines/index.js';

export interface DesignCallResult {
  /** The card's data, or null when the call left nothing to draw. */
  data: Design3DData | null;
  /** What the model reads back. */
  content: string;
  solved?: SolvedDesign;
  reports?: EngineReport[];
}

export interface DesignSession {
  /** The design as it stands after the calls so far. */
  current: () => DesignScene | null;
  apply: (input: DesignUpdateInput) => DesignCallResult;
}

export const createDesignSession = (base: DesignScene | null): DesignSession => {
  let current = base;
  let started = !base;
  const changed = new Set<string>();
  const removed = new Set<string>();

  return {
    current: () => current,
    apply: (input) => {
      const update = applyDesignUpdate(current, input);
      if (!update) {
        return {
          data: null,
          content: current
            ? 'Nothing was changed: that call would leave the design with no parts. Send the parts that are new or different, or ids to remove.'
            : 'Nothing to draw yet: send "parts" with at least one part that has an id, a name, a kind and its sizes in millimetres.'
        };
      }
      if (update.started) {
        started = true;
        changed.clear();
        removed.clear();
      } else {
        for (const id of update.changed) changed.add(id);
        for (const name of update.removed) removed.add(name);
      }
      // One version per answer, however many calls it took.
      const scene: DesignScene = { ...update.scene, version: started ? 1 : (base as DesignScene).version + 1 };
      current = scene;
      const known = new Set(scene.parts.map((p) => p.id));
      const marks = started ? [] : [...changed].filter((id) => known.has(id));
      const solved = solveDesign(scene);
      const reports = runDesignEngines(scene, solved);
      const told: DesignUpdateResult = { ...update, scene, started };
      return {
        data: {
          ...scene,
          ...(marks.length ? { changed: marks } : {}),
          ...(!started && removed.size ? { removed: [...removed].slice(0, 24) } : {}),
          ...(update.focus.length ? { focus: update.focus } : {}),
          ...(update.callouts.length ? { callouts: update.callouts } : {}),
          ...(solved.warnings.length ? { warnings: solved.warnings } : {})
        },
        content: describeUpdate(told, solved, reports),
        solved,
        reports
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
  return chars > DESIGN_LIMITS.requestChars ? null : normalizeScene(value);
};

/** What a page sends back: the scene alone, without the marks of the version it was shown with. */
export const requestDesignOf = (data: DesignScene): DesignScene => ({
  title: data.title,
  ...(data.summary ? { summary: data.summary } : {}),
  units: 'mm',
  parts: data.parts,
  version: data.version,
  ...(data.environment ? { environment: data.environment } : {})
});

const vec3 = { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 } as const;

/** The JSON schema of `build_3d_design`'s arguments. Kept loose on purpose: normalizeParts is the real gate. */
export const DESIGN_TOOL_PARAMETERS = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'A short name for the object.' },
    summary: { type: 'string', description: 'One line on what it is.' },
    parts: {
      type: 'array',
      description: 'The parts to add, or to replace by id when a design is already in the chat.',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Short, lowercase, unique: "arm", "motor-mount".' },
          name: { type: 'string' },
          kind: { type: 'string', enum: [...DESIGN_PART_KINDS] },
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
          span: { type: 'number', description: 'wing: tip to tip, or one panel when side is right or left.' },
          rootChord: { type: 'number' },
          tipChord: { type: 'number' },
          sweep: { type: 'number', description: 'wing: degrees the leading edge sweeps back.' },
          dihedral: { type: 'number' },
          twist: { type: 'number' },
          thickness: { type: 'number', description: 'wing: thickness as a share of the chord, 0.03 to 0.3.' },
          camber: { type: 'number' },
          side: { type: 'string', enum: ['both', 'right', 'left'] },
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
              step: vec3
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
              sealed: { type: 'boolean', description: 'Keeps water out.' }
            }
          }
        },
        required: ['id', 'name', 'kind']
      }
    },
    remove: { type: 'array', items: { type: 'string' }, description: 'Ids of parts to take out of the design in the chat.' },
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
      properties: { fluid: { type: 'string', enum: ['fresh_water', 'sea_water'] }, ambientC: { type: 'number' } }
    }
  }
} as const;
