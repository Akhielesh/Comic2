// The DreamStream 3D design language: a small, typed description of a physical object as named parts.
//
// A model (or a person) describes WHAT the thing is made of: boxes, cylinders, tubes, extruded outlines and
// revolved profiles, each with real sizes in millimetres, a material and a note on what it does. Parts are
// placed by attaching them to a face of another part, and symmetric parts are written once and repeated.
// The solver (solve.ts) turns that description into placed instances, bounds, mass and checks; the viewer
// (components/chat/artifacts/design3d) draws them. Nothing here imports React, three.js or Node, so the
// chat server and the browser read the same description the same way.
//
// Axes: X is width (left to right), Y is depth (front to back), Z is height (up). Units are millimetres.

export const DESIGN3D_ARTIFACT_TYPE = 'design_3d';
export const DESIGN3D_TOOL_NAME = 'build_3d_design';

export type Vec3 = [number, number, number];

export const DESIGN_PART_KINDS = ['box', 'cylinder', 'cone', 'sphere', 'capsule', 'torus', 'tube', 'extrude', 'lathe', 'loft', 'wing', 'pipe'] as const;
export type DesignPartKind = (typeof DESIGN_PART_KINDS)[number];

export const DESIGN_FACES = ['top', 'bottom', 'left', 'right', 'front', 'back'] as const;
export type DesignFace = (typeof DESIGN_FACES)[number];

export type DesignAxis = 'x' | 'y' | 'z';

/** A hole through an extruded outline: a circle (`d` is its diameter) or a rectangle (`w` by `h`), centred at x, y. */
export interface DesignHole {
  x: number;
  y: number;
  d?: number;
  w?: number;
  h?: number;
}

/** One cross-section of a lofted body, at a height. `power` 2 is an ellipse; 4 a rounded rectangle; 10 nearly a box. */
export interface DesignLoftSection {
  z: number;
  /** [width along X, depth along Y]. [0, 0] closes the body to a point. */
  size: [number, number];
  power?: number;
  /** A shift of this section's centre, for a body that leans or sweeps. */
  offset?: [number, number];
}

/**
 * What is known about a real part, for the engines (engines.ts) to reason with. Every field is optional: an engine
 * uses what is there and says what it had to assume. Values are per copy of the part.
 */
export interface DesignPartSpecs {
  /** Its real mass in grams, when known (a bought motor, a battery): used instead of the estimate from its shape. */
  massG?: number;
  /** What a regulator or converter puts out, in volts: loads at this voltage are served by it. */
  outputVoltage?: number;
  /** Volts: what a source supplies, or what a load needs. */
  voltage?: number;
  /** A source's stored energy. */
  capacityWh?: number;
  capacityMah?: number;
  /** The most current a source can give, in amps. */
  maxCurrentA?: number;
  /** A load at full use, in watts (or `currentA` amps at its voltage). */
  powerW?: number;
  currentA?: number;
  /** The share of full use in normal running, 0 to 1. */
  duty?: number;
  /** The most thrust or lift it makes, in grams-force. */
  thrustG?: number;
  /** The heat it gives off in watts. */
  heatW?: number;
  /** The hottest it may run, in °C. */
  maxTempC?: number;
  /** How the heat leaves: still air (absent), air driven over it, or liquid through it. */
  cooling?: 'air' | 'liquid';
  /** Keeps water out, so its whole outer shape pushes water aside. */
  sealed?: boolean;
}

/** Where the design is used, for the engines. */
export interface DesignEnvironment {
  /** Set to check whether the design floats, and how. */
  fluid?: 'fresh_water' | 'sea_water';
  /** The surrounding air, in °C (25 when absent). */
  ambientC?: number;
  /** How fast it normally moves through the air, in km/h: moving air cools what sits in it. */
  speedKmh?: number;
  /** The height it flies at, in metres above the sea: thinner air lifts and cools less. */
  altitudeM?: number;
}

export interface DesignAttach {
  /** The part this one sits on. The part becomes its child and moves with it. */
  to: string;
  face: DesignFace;
  /** A shift from the centre of that face, in the target's own axes. */
  offset?: Vec3;
  /** Space left between the two parts; negative sinks this part into the target. */
  gap?: number;
}

/** One section of a wing or blade written section by section, for an outline a straight taper cannot make. */
export interface DesignWingStation {
  /** How far out along the panel, 0 (root) to 1 (tip). */
  at: number;
  chord: number;
  /** How far its leading edge sits behind the root's, and above it, in mm. */
  back?: number;
  up?: number;
  /** Degrees nose-up, about its own chord. */
  twist?: number;
  thickness?: number;
}

export type DesignRepeat =
  /** `about`: the point the copies turn around, in the parent's axes. 'self' is the part's own centre. Absent: the parent's origin. */
  | { type: 'radial'; count: number; axis?: DesignAxis; start?: number; sweep?: number; about?: 'self' | Vec3 }
  | { type: 'linear'; count: number; step: Vec3 }
  | { type: 'mirror'; axis: DesignAxis };

export interface DesignPart {
  /** Unique within the design: lowercase letters, digits and dashes. */
  id: string;
  name: string;
  kind: DesignPartKind;
  /** box: [x, y, z]. */
  size?: Vec3;
  /** cylinder, cone, sphere, capsule, tube (outer), pipe; the ring radius of a torus. */
  radius?: number;
  /** cylinder: the top radius when it tapers. */
  radiusTop?: number;
  /** tube: the bore. */
  innerRadius?: number;
  /** torus: the thickness radius of the ring. */
  tubeRadius?: number;
  /** cylinder, cone, capsule (overall), tube, extrude. */
  height?: number;
  /** cylinder, cone, tube: 3 to 64 flat sides (6 is a hex); absent is round. */
  sides?: number;
  /** box, cylinder, tube, extrude: the edge radius. */
  round?: number;
  /** extrude: the outline as [x, y] points. lathe: the closed cross-section as [radius, z] points. */
  profile?: [number, number][];
  /** extrude, lathe, pipe: round the outline into a curve through its points. loft, wing stations: false joins sections with straight sides. */
  smooth?: boolean;
  /** loft: two or more cross-sections, bottom to top. */
  sections?: DesignLoftSection[];
  /**
   * wing: a lifting surface with a real airfoil section. `span` is tip to tip (or one panel's length when `side`
   * is right or left), along X; the chord runs along Y with the leading edge at the front.
   */
  span?: number;
  rootChord?: number;
  /** Absent: the same as the root (a straight wing). Near zero: a delta. */
  tipChord?: number;
  /** Degrees the leading edge sweeps back. */
  sweep?: number;
  /** Degrees the tips rise. */
  dihedral?: number;
  /** Degrees the tip is turned nose-up against the root (negative washes the tip out). */
  twist?: number;
  /** The section's thickness as a share of its chord (0.1 when absent). */
  thickness?: number;
  /** The section's curve as a share of its chord (0.02 when absent; 0 is symmetric, for fins). */
  camber?: number;
  side?: 'both' | 'right' | 'left';
  /** wing: sections from root to tip, for a curved outline or a twisted blade. Used instead of tipChord, sweep, dihedral and twist. */
  stations?: DesignWingStation[];
  /** extrude only. */
  holes?: DesignHole[];
  /** pipe: the centre line as [x, y, z] points. Corners are bent; `smooth: true` runs one curve through them all. */
  path?: Vec3[];
  /** pipe: a cross-section [width, height] instead of a round bar: a fender, a frame spar, a strap, a trim line. */
  section?: [number, number];
  /** pipe with a section: its squareness, as a loft's. */
  power?: number;
  /** pipe: how large the cross-section is at each path point, as a share (1 is as written). Tapers an arm or a tail. */
  scale?: number[];
  /** The part's centre in its parent's axes (the design's axes when it has no parent). Ignored with `attach`. */
  position?: Vec3;
  /** Degrees about X, then Y, then Z. */
  rotation?: Vec3;
  parent?: string;
  attach?: DesignAttach;
  repeat?: DesignRepeat;
  material?: DesignMaterialId;
  /** #rrggbb; absent takes the material's colour. */
  color?: string;
  opacity?: number;
  /** The solid share of the shape, 0.05 to 1, for hollow shells and printed infill. Used for mass only. */
  fill?: number;
  /** 0 to 1: the part gives off light in its own colour (light strips, engine glow, screens). */
  glow?: number;
  /**
   * The id of the part this shape is cut out of: an opening, a pocket, a window, an intake. The shape itself is
   * not drawn. It must sit on the part it cuts (`attach.to` or `parent` names the same part).
   */
  cut?: string;
  /** What the part does, in a sentence. Shown when the part is picked. */
  note?: string;
  /** A sub-assembly label for the part list. */
  group?: string;
  /** What is known about the real part (mass, electrical, thrust, heat, sealing), for the engines. */
  specs?: DesignPartSpecs;
  /** The component this part was made by (DesignComponent.id). Absent on a part written by hand. */
  of?: string;
}

/**
 * A component from the library (components/), as placed in a design: a real thing made of many parts (a wheel, a
 * motor, a fork), written by a few parameters. The library makes its parts, which hang on its frame; `extent` is the
 * box around them in the frame's axes, so other parts can sit on its faces as they would on a part's.
 */
export interface DesignComponent {
  id: string;
  name: string;
  /** The library's name for it. */
  use: string;
  params: Record<string, number | string | boolean>;
  extent: [Vec3, Vec3];
  position?: Vec3;
  rotation?: Vec3;
  parent?: string;
  attach?: DesignAttach;
  repeat?: DesignRepeat;
  /** Changes to its own parts, by the part's short name inside the component. */
  tweak?: Record<string, DesignTweak>;
  /** Where it was mounted, as written: "motor.shaft", with its turn about that port and its shift. Kept so that a change to what it sits on carries it along. */
  on?: string;
  turn?: number;
  offset?: Vec3;
}

export interface DesignTweak {
  color?: string;
  material?: DesignMaterialId;
  glow?: number;
  hide?: boolean;
}

export interface DesignCallout {
  part: string;
  text: string;
}

export interface DesignScene {
  title: string;
  /** One line on what this is. */
  summary?: string;
  units: 'mm';
  parts: DesignPart[];
  /** The components the design uses. Their parts are in `parts`, marked with `of`. */
  components?: DesignComponent[];
  /** What sort of thing it is (knowledge.ts), when known: the proportions and the engines judge it as one. */
  object?: string;
  /** Counts up with every change the AI makes in a chat. */
  version: number;
  environment?: DesignEnvironment;
}

/** What the chat card receives (ChatArtifact.data for `design_3d`). */
export interface Design3DData extends DesignScene {
  /** Part ids added or changed in this version: the viewer marks them. */
  changed?: string[];
  /** Names of parts taken out in this version. */
  removed?: string[];
  /** Parts to show first, picked and framed. */
  focus?: string[];
  /** Short labels pinned to parts. */
  callouts?: DesignCallout[];
  /** What the checks found, in plain words. */
  warnings?: string[];
  density?: 'compact' | 'detailed';
}

/** What `build_3d_design` takes. With a design already in the chat, `parts` are added or replaced by id. */
export interface DesignUpdateInput {
  title?: string;
  summary?: string;
  parts?: unknown;
  /** Library components to add, or to change by id. */
  components?: unknown;
  /** An engineered starting point (bases/): a whole vehicle or craft laid out from a few figures. */
  base?: unknown;
  /** What sort of thing it is, by the knowledge table's name. */
  object?: unknown;
  remove?: unknown;
  /** Start again instead of changing the design already in the chat. */
  fresh?: unknown;
  focus?: unknown;
  callouts?: unknown;
  environment?: unknown;
}

export const DESIGN_LIMITS = {
  /** Parts written by hand. */
  parts: 200,
  /** Parts in all, those the components make included. */
  allParts: 520,
  components: 60,
  instances: 1600,
  profilePoints: 260,
  stations: 40,
  sections: 24,
  holes: 32,
  pathPoints: 96,
  callouts: 8,
  focus: 12,
  repeat: 64,
  depth: 12,
  /** Largest and smallest size, in millimetres, the solver keeps. */
  maxMm: 100_000,
  minMm: 0.01,
  id: 64,
  name: 80,
  note: 400,
  group: 48,
  title: 120,
  summary: 240,
  calloutText: 120,
  /** A design sent back by the page (ChatRequest.design3d) is ignored above this many characters of JSON. */
  requestChars: 160_000
} as const;

export interface DesignMaterial {
  label: string;
  /** g/cm³. */
  density: number;
  color: string;
  metalness: number;
  roughness: number;
  opacity?: number;
}

export const DESIGN_MATERIALS = {
  aluminum: { label: 'Aluminium', density: 2.7, color: '#b8bcc2', metalness: 0.85, roughness: 0.35 },
  steel: { label: 'Steel', density: 7.85, color: '#8d9299', metalness: 0.9, roughness: 0.4 },
  stainless: { label: 'Stainless steel', density: 8.0, color: '#c3c7cc', metalness: 0.95, roughness: 0.25 },
  titanium: { label: 'Titanium', density: 4.5, color: '#9a9ea3', metalness: 0.85, roughness: 0.4 },
  brass: { label: 'Brass', density: 8.5, color: '#c9a44c', metalness: 0.9, roughness: 0.3 },
  copper: { label: 'Copper', density: 8.96, color: '#c77b4a', metalness: 0.9, roughness: 0.3 },
  carbon_fiber: { label: 'Carbon fibre', density: 1.6, color: '#2b2d31', metalness: 0.3, roughness: 0.45 },
  abs: { label: 'ABS plastic', density: 1.05, color: '#e6e3dc', metalness: 0, roughness: 0.6 },
  pla: { label: 'PLA plastic', density: 1.24, color: '#e9e4d8', metalness: 0, roughness: 0.65 },
  petg: { label: 'PETG plastic', density: 1.27, color: '#dfe6ea', metalness: 0, roughness: 0.5 },
  nylon: { label: 'Nylon', density: 1.14, color: '#d9d6cf', metalness: 0, roughness: 0.7 },
  polycarbonate: { label: 'Polycarbonate', density: 1.2, color: '#dfe8ee', metalness: 0, roughness: 0.2, opacity: 0.55 },
  acrylic: { label: 'Acrylic', density: 1.18, color: '#e4eef2', metalness: 0, roughness: 0.1, opacity: 0.45 },
  rubber: { label: 'Rubber', density: 1.2, color: '#26272a', metalness: 0, roughness: 0.95 },
  silicone: { label: 'Silicone', density: 1.1, color: '#cfd3d6', metalness: 0, roughness: 0.85 },
  foam: { label: 'Foam', density: 0.05, color: '#3a3c40', metalness: 0, roughness: 1 },
  wood: { label: 'Wood', density: 0.65, color: '#b98b5e', metalness: 0, roughness: 0.8 },
  plywood: { label: 'Plywood', density: 0.6, color: '#cfae7d', metalness: 0, roughness: 0.8 },
  glass: { label: 'Glass', density: 2.5, color: '#dcebf0', metalness: 0, roughness: 0.05, opacity: 0.35 },
  pcb: { label: 'Circuit board', density: 1.85, color: '#1f6b46', metalness: 0.1, roughness: 0.6 },
  battery: { label: 'Battery cells', density: 2.3, color: '#3d4f6b', metalness: 0.2, roughness: 0.6 },
  magnet: { label: 'Magnet', density: 7.5, color: '#6b6e73', metalness: 0.8, roughness: 0.35 },
  ceramic: { label: 'Ceramic', density: 2.4, color: '#efece6', metalness: 0, roughness: 0.35 },
  fabric: { label: 'Fabric', density: 0.4, color: '#6f7480', metalness: 0, roughness: 1 },
  generic: { label: 'Material not chosen', density: 1.2, color: '#b9bcc0', metalness: 0.1, roughness: 0.6 }
} as const satisfies Record<string, DesignMaterial>;

export type DesignMaterialId = keyof typeof DESIGN_MATERIALS;
export const DESIGN_MATERIAL_IDS = Object.keys(DESIGN_MATERIALS) as DesignMaterialId[];

export const materialOf = (part: Pick<DesignPart, 'material'>): DesignMaterial =>
  DESIGN_MATERIALS[part.material && part.material in DESIGN_MATERIALS ? part.material : 'generic'];

/** The colour a part is drawn in: its own, else its material's. */
export const partColor = (part: Pick<DesignPart, 'material' | 'color'>): string => part.color || materialOf(part).color;

const KIND_WORDS: Record<DesignPartKind, string> = {
  box: 'Block',
  cylinder: 'Cylinder',
  cone: 'Cone',
  sphere: 'Sphere',
  capsule: 'Capsule',
  torus: 'Ring',
  tube: 'Tube',
  extrude: 'Cut plate',
  lathe: 'Turned shape',
  loft: 'Shaped body',
  wing: 'Wing',
  pipe: 'Bent pipe'
};

export const kindWords = (kind: DesignPartKind): string => KIND_WORDS[kind] || 'Part';
