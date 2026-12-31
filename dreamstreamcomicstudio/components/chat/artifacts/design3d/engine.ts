import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  Box3,
  BufferGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  FrontSide,
  Group,
  HemisphereLight,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  NeutralToneMapping,
  NoToneMapping,
  NormalBlending,
  OrthographicCamera,
  PCFShadowMap,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  PMREMGenerator,
  Ray,
  Raycaster,
  Scene,
  ShadowMaterial,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Camera,
  type IUniform,
  type Material,
  type ShaderMaterial
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { materialOf, partColor, type DesignPart, type Vec3 } from '../../../../shared/design3d/spec';
import type { SolvedDesign, SolvedPart } from '../../../../shared/design3d/solve';
import { buildShape, disposeShape, shapeBvh, shapeKey, type Shape } from './engineShapes';
import { PostFx, type Bloom, type Quality } from './fxPost';
import {
  backdropMaterial,
  capMaterial,
  depthMaterial,
  faceMaterial,
  floorMaterial,
  hullMaterial,
  lineMaterial,
  partUniforms,
  stageUniforms,
  stencilMaterial,
  type PartUniforms
} from './fxShaders';

// The 3D view of a solved design (shared/design3d). It draws what the solver placed and nothing else: one
// shape per part (engineShapes.ts), drawn once for all its copies, each under the solver's own matrix, inside
// a root turned from the design's Z-up axes to the screen's Y-up. Four looks share the scene:
//   hologram  a projected, luminous object on a dark stage: lit faces, glowing lines, a scan beam, bloom
//   solid     each part in its material under studio light, with shadows, for judging the real object
//   xray      see-through shells and every line, to read what is inside
//   blueprint a flat technical drawing on ruled paper: hidden lines removed, outlines, the overall sizes
// On top of the looks: a cut-away plane with hatched cut faces, a two-click measure, parts filtered out or
// coloured by a check's verdict, and the assembly played part by part. It draws only when something changed
// or an animation is running, and stops when told it is off screen.

export type ViewMode = 'hologram' | 'solid' | 'xray' | 'blueprint';
export type ViewPreset = 'iso' | 'front' | 'top' | 'right' | 'back' | 'left' | 'bottom';
export type StageTool = 'pick' | 'measure';
export type Verdict = 'ok' | 'warn' | 'fail';

export interface StageSection {
  axis: 'x' | 'y' | 'z';
  /** 0 to 1 across the design along the axis. */
  at: number;
  /** Hide the other side. Unflipped, the side towards the usual eye point (right, front, top) is hidden. */
  flip?: boolean;
}

export interface StageMeasure {
  /** Millimetres. */
  distance: number;
  from: Vec3;
  to: Vec3;
}

export interface StageView {
  /** Degrees around the design: 0 from the front, 90 from the right, 180 from behind. */
  azimuth: number;
  /** Degrees above the ground: 90 looks straight down. */
  elevation: number;
  /** Millimetres per screen pixel at the centre of view. */
  scale: number;
}

export interface StageBuild {
  /** 0 to 1. */
  share: number;
  /** The part being placed. */
  part: string | null;
  playing: boolean;
}

export interface StageColors {
  /** The hologram's light. */
  glow: string;
  /** The picked part, and a measurement. */
  mark: string;
  /** Lines on a light stage. */
  ink: string;
  /** The floor grid. */
  line: string;
  /** The hologram's stage. */
  stage: string;
  /** The page behind the drawing, and the studio's backdrop. */
  paper: string;
  /** A check's verdicts. */
  ok: string;
  warn: string;
  fail: string;
}

export interface EngineEvents {
  onSelect: (id: string | null) => void;
  onHover: (id: string | null) => void;
  /** After every drawn frame: labels follow from here. */
  onFrame: () => void;
  /** The person turned, zoomed or picked: they are using the view. */
  onUse: () => void;
  onMeasure?: (m: StageMeasure | null) => void;
  onView?: (v: StageView) => void;
  onBuild?: (b: StageBuild) => void;
  /** The view broke and cannot draw any more. */
  onError?: () => void;
}

interface Copy {
  base: Matrix4;
  /** The copy's centre in the design's axes. */
  center: Vector3;
  /** Which way, and how far per unit, it moves when the design is pulled apart. */
  apart: Vector3;
  /** Where it is drawn now (pulled apart, arriving), and the way back from there, for picking. */
  now: Matrix4;
  inverse: Matrix4;
  fresh: boolean;
}

/** The copies of one part that share a handedness, drawn together. */
interface Batch {
  mirrored: boolean;
  copies: Copy[];
  matrices: InstancedBufferAttribute;
  holder: Group;
  face: InstancedMesh;
  lineGeometry: InstancedBufferGeometry;
  lines: LineSegments;
  guideGeometry: InstancedBufferGeometry | null;
  guides: LineSegments | null;
  /** Hologram and x-ray: depth laid down first. */
  pre: InstancedMesh | null;
  /** Hologram: hidden lines. */
  under: LineSegments | null;
  /** Blueprint and x-ray: the outline. */
  hull: InstancedMesh | null;
  /** Cut-away: marks where the plane is inside the part. */
  stencil: InstancedMesh | null;
}

type MatKey = 'solid' | 'holo' | 'xray' | 'paper' | 'hullInk' | 'hullSoft' | 'lineLight' | 'lineInk' | 'lineThrough' | 'lineUnder' | 'guideLight' | 'guideThrough' | 'capPlain' | 'capLit' | 'capSee';

interface PartView {
  id: string;
  part: DesignPart;
  shape: Shape;
  /** Its place in the design's part order: the order of assembly. */
  order: number;
  color: Color;
  /** Its colour as light: lifted so a dark material still shows on the dark stage. */
  lit: Color;
  glow: number;
  /** See-through in the solid look (glass, a clear cover). */
  clear: boolean;
  /** 0 to 1: how much of the design's size the part spans. Big shells are drawn fainter in the x-ray. */
  bulk: number;
  u: PartUniforms;
  mats: Partial<Record<MatKey, Material>>;
  batches: Batch[];
  copies: Copy[];
  cap: Mesh | null;
  changed: boolean;
  /** 0 not yet placed, 1 in place: only below 1 while the assembly plays. */
  arrive: number;
}

const PRESET: Record<ViewPreset, Vec3> = {
  // Towards the eye, in the design's axes (X right, Y back, Z up): front right and above.
  iso: [0.55, -0.72, 0.42],
  front: [0, -1, 0],
  back: [0, 1, 0],
  right: [1, 0, 0],
  left: [-1, 0, 0],
  top: [0, -0.0001, 1],
  bottom: [0, -0.0001, -1]
};

const FOV = 32;
const UP = new Vector3(0, 1, 0);
/** Room left around a design that is fitted to the view. */
const MARGIN = 1.15;
const PULSE_MS = 2600;
const FLY_MS = 560;
const INTRO_MS = 1150;
/** The hologram's beam: one sweep, then a rest, every this many seconds. */
const SCAN_S = 5.6;
/** The hologram's own slow life is drawn at about this many frames a second; anything else at the screen's rate. */
const IDLE_MS = 30;
const VIEW_MS = 100;
/** Materials whose surface is painted, lacquered or polished smooth. */
const COATED: ReadonlySet<string> = new Set(['abs', 'carbon_fiber', 'glass', 'acrylic', 'polycarbonate', 'battery']);
const MIRROR = new Matrix4().makeScale(-1, 1, 1);

/** The design's axes to the screen's. */
const toScreen = (v: Vector3): Vector3 => v.set(v.x, v.z, -v.y);

const easeInOut = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeOut = (t: number): number => 1 - (1 - t) ** 3;

export class DesignEngine {
  private renderer: WebGLRenderer;
  private post: PostFx;
  private scene = new Scene();
  private root = new Group();
  private rootInverse = new Matrix4();
  private persp = new PerspectiveCamera(FOV, 1, 0.1, 10_000);
  private ortho = new OrthographicCamera(-1, 1, 1, -1, 0.1, 10_000);
  private camera: Camera = this.persp;
  private controls: OrbitControls;
  private lights = new Group();
  private sun = new DirectionalLight(undefined, 2.4);
  private sky = new HemisphereLight(undefined, undefined, 0.42);
  private pmrem: PMREMGenerator;
  private uniforms = stageUniforms();
  private hullInk: IUniform<number> = { value: 1.15 };
  private hullSoft: IUniform<number> = { value: 1.1 };
  private depthMat = depthMaterial(this.uniforms);
  private stencilMat = stencilMaterial(this.uniforms);
  private blank = new MeshStandardMaterial();
  private backdrop: Mesh;
  private floor: Mesh;
  private shadowFloor: Mesh;
  private capGeometry = new PlaneGeometry(1, 1);
  private dims: LineSegments | null = null;
  private sectionFrame: LineSegments | null = null;
  private measureLine: LineSegments;
  private raycaster = new Raycaster();
  private parts = new Map<string, PartView>();
  private order: PartView[] = [];
  private shapes = new Map<string, Shape>();
  private solved: SolvedDesign | null = null;
  private radius = 100;
  private center = new Vector3();
  private floorY = 0;
  private topY = 1;
  private mode: ViewMode = 'hologram';
  private colors: Record<keyof StageColors, Color>;
  /** The page is dark: light lines on dark paper. */
  private dark = false;
  private selected: string | null = null;
  private hovered: string | null = null;
  private hidden = new Set<string>();
  private ghost = new Set<string>();
  private tints: ReadonlyMap<string, Verdict> | null = null;
  private section: StageSection | null = null;
  private clipPlane = new Plane(new Vector3(0, 1, 0), 0);
  private tool: StageTool = 'pick';
  private measure: { a: Vector3; b: Vector3 | null; live: Vector3 | null } | null = null;
  private explode = 0;
  private motion = true;
  private running = false;
  private raf = 0;
  private dirty = true;
  private shadowDirty = true;
  private last = 0;
  private lastDraw = 0;
  private drawn = false;
  private errors = 0;
  private pulseUntil = 0;
  private pulse = 0;
  private intro = 0;
  private build: { start: number; step: number; each: number; share: number; part: string | null } | null = null;
  private fly: { from: Vector3; to: Vector3; fromTarget: Vector3; toTarget: Vector3; fromHalf: number; toHalf: number; start: number } | null = null;
  private down: { x: number; y: number } | null = null;
  private hoverAt: { x: number; y: number } | null = null;
  private width = 1;
  private height = 1;
  /** 0.45 to 1: how small the stage is. Lines stay one pixel wide, so on a small stage they are drawn fainter. */
  private small = 1;
  private orthoHalf = 100;
  /** True while the view is one this file chose (a fit, a preset): it then keeps the design in view by itself. */
  private framed = true;
  private viewAt = 0;
  private viewKey = '';
  private disposed = false;

  constructor(
    private canvas: HTMLCanvasElement,
    colors: StageColors,
    private events: EngineEvents
  ) {
    // Throws when the browser has no WebGL: the caller shows the flat picture instead.
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false, stencil: true, powerPreference: 'high-performance' });
    this.renderer.localClippingEnabled = true;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    // The light does not move with the eye, so shadows are redrawn only when a part does.
    this.renderer.shadowMap.autoUpdate = false;
    this.post = new PostFx(this.renderer);
    this.colors = this.readColors(colors);

    this.root.rotation.x = -Math.PI / 2;
    this.root.updateMatrixWorld(true);
    this.rootInverse.copy(this.root.matrixWorld).invert();
    this.scene.add(this.root);

    const fill = new DirectionalLight(undefined, 0.4);
    fill.position.set(-1.6, 0.9, -1.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.radius = 5;
    this.lights.add(this.sky, this.sun, this.sun.target, fill);
    this.scene.add(this.lights);
    this.pmrem = new PMREMGenerator(this.renderer);
    this.scene.environment = this.pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.62;

    this.backdrop = new Mesh(new PlaneGeometry(2, 2), backdropMaterial(this.uniforms));
    this.backdrop.frustumCulled = false;
    this.backdrop.renderOrder = -100;
    this.floor = new Mesh(new PlaneGeometry(1, 1), floorMaterial(this.uniforms));
    this.floor.rotation.x = -Math.PI / 2;
    this.shadowFloor = new Mesh(new PlaneGeometry(1, 1), new ShadowMaterial({ opacity: 0.2 }));
    this.shadowFloor.rotation.x = -Math.PI / 2;
    this.shadowFloor.receiveShadow = true;
    this.scene.add(this.backdrop, this.floor, this.shadowFloor);

    const line = new BufferGeometry();
    line.setAttribute('position', new Float32BufferAttribute(new Float32Array(6), 3));
    this.measureLine = new LineSegments(line, new LineBasicMaterial({ transparent: true, depthTest: false, depthWrite: false }));
    this.measureLine.frustumCulled = false;
    this.measureLine.renderOrder = 900;
    this.measureLine.visible = false;
    this.root.add(this.measureLine);

    this.controls = new OrbitControls(this.persp, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.09;
    this.controls.zoomToCursor = true;
    this.controls.addEventListener('start', () => {
      this.fly = null;
      this.framed = false;
      this.controls.autoRotate = false;
      this.events.onUse();
    });
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerleave', this.onPointerLeave);
    canvas.addEventListener('webglcontextlost', this.onLost);
  }

  private readColors(c: StageColors): Record<keyof StageColors, Color> {
    const out = {} as Record<keyof StageColors, Color>;
    for (const key of Object.keys(c) as (keyof StageColors)[]) out[key] = new Color().setStyle(c[key]);
    return out;
  }

  // ---- the design -------------------------------------------------------------------------------------------

  /** Show a solved design. The view stays where the person left it unless the design's size changed a lot. */
  setDesign(solved: SolvedDesign, changed: readonly string[] = []): void {
    const first = !this.solved;
    const before = this.radius;
    // An assembly or a measurement belongs to the design it was made on.
    this.endBuild(true);
    this.clearParts();
    this.solved = solved;
    const size = new Vector3(...solved.size);
    this.radius = Math.max(1, size.length() / 2);
    this.center.set(...solved.center);
    const marks = new Set(changed);

    // Shapes the last version already built are kept; the rest are built now and the unused ones let go.
    const kept = new Map<string, Shape>();
    solved.parts.forEach((sp, order) => {
      if (!sp.instances.length) return;
      const key = shapeKey(sp);
      let shape = kept.get(key) ?? this.shapes.get(key);
      if (!shape) shape = buildShape(sp, key);
      kept.set(key, shape);
      const view = this.addPart(sp, shape, order, marks.has(sp.part.id));
      this.parts.set(view.id, view);
      this.order.push(view);
    });
    for (const [key, shape] of this.shapes) if (!kept.has(key)) disposeShape(shape);
    this.shapes = kept;

    if (this.selected && !this.parts.has(this.selected)) this.selected = null;
    this.hovered = null;
    this.dropMeasure();
    this.placeStage();
    this.placeSection();
    this.applyMode();
    this.controls.minDistance = this.radius * 0.08;
    this.controls.maxDistance = this.radius * 14;
    this.persp.near = this.radius / 200;
    this.persp.far = this.radius * 120;
    this.persp.updateProjectionMatrix();
    if (first) {
      this.setView('iso', false);
      // The hologram builds up from the floor the first time it appears.
      if (this.motion && this.mode === 'hologram') this.intro = performance.now();
    } else if (Math.abs(this.radius - before) / before > 0.35) this.frame(undefined, true);
    if (marks.size && this.motion) this.pulseUntil = performance.now() + PULSE_MS;
    this.shadowDirty = true;
    this.dirty = true;
  }

  private addPart(sp: SolvedPart, shape: Shape, order: number, changed: boolean): PartView {
    const part = sp.part;
    const mat = materialOf(part);
    const color = new Color().setStyle(partColor(part));
    const peak = Math.max(color.r, color.g, color.b);
    const lit = peak > 1e-4 ? color.clone().multiplyScalar(Math.max(1, 0.7 / peak)) : new Color(0.7, 0.7, 0.7);
    const opacity = part.opacity ?? mat.opacity ?? 1;
    const view: PartView = {
      id: part.id,
      part,
      shape,
      order,
      color,
      lit,
      glow: Math.min(1, Math.max(0, part.glow ?? 0)),
      clear: opacity < 1,
      bulk: Math.min(1, shape.box.getSize(new Vector3()).length() / (2 * this.radius)),
      u: partUniforms(),
      mats: {},
      batches: [],
      copies: [],
      cap: null,
      changed,
      arrive: 1
    };
    // Painted and moulded skins have a clear, glossy top coat over the colour: it is what makes bodywork read as bodywork.
    const coated = COATED.has(part.material ?? '') && !(part.glow && part.glow > 0);
    view.mats.solid = new (coated ? MeshPhysicalMaterial : MeshStandardMaterial)({
      ...(coated ? { clearcoat: 0.65, clearcoatRoughness: 0.18 } : {}),
      color,
      metalness: mat.metalness,
      roughness: mat.roughness,
      transparent: opacity < 1,
      opacity,
      depthWrite: opacity >= 1,
      side: opacity < 1 ? DoubleSide : FrontSide,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1
    });
    const sides: [Copy[], Copy[]] = [[], []];
    for (const inst of sp.instances) {
      const base = new Matrix4().fromArray(inst.matrix);
      const center = new Vector3(...inst.center);
      const out = center.clone().sub(this.center);
      const far = out.length();
      const apart = far > 1e-3 ? out.normalize() : new Vector3(0, 0, 1);
      apart.multiplyScalar(this.radius * 0.35 + far * 0.9);
      const copy: Copy = { base, center, apart, now: base.clone(), inverse: new Matrix4(), fresh: false };
      // A mirrored copy is inside out for the graphics card, so the two kinds are drawn apart.
      sides[base.determinant() < 0 ? 1 : 0].push(copy);
      view.copies.push(copy);
    }
    sides.forEach((copies, i) => {
      if (copies.length) view.batches.push(this.makeBatch(view, copies, i === 1));
    });
    return view;
  }

  private instanced(view: PartView, batch: Pick<Batch, 'matrices' | 'copies'>, material: Material): InstancedMesh {
    const mesh = new InstancedMesh(view.shape.geometry, material, batch.copies.length);
    mesh.instanceMatrix = batch.matrices;
    // Copies are spread over the design; the card is small, so nothing is gained by testing each against the view.
    mesh.frustumCulled = false;
    mesh.userData.part = view.id;
    return mesh;
  }

  private lineSet(positions: BufferGeometry, batch: Pick<Batch, 'matrices' | 'copies'>): InstancedBufferGeometry {
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', positions.getAttribute('position'));
    g.setAttribute('aInstance', batch.matrices);
    g.instanceCount = batch.copies.length;
    return g;
  }

  private makeBatch(view: PartView, copies: Copy[], mirrored: boolean): Batch {
    const matrices = new InstancedBufferAttribute(new Float32Array(copies.length * 16), 16);
    matrices.setUsage(DynamicDrawUsage);
    const holder = new Group();
    holder.matrixAutoUpdate = false;
    // The holder mirrors, and each copy's matrix is mirrored back, so the card is told the faces are turned.
    if (mirrored) holder.matrix.copy(MIRROR);
    const seed = { matrices, copies };
    const face = this.instanced(view, seed, this.blank);
    face.receiveShadow = true;
    const lineGeometry = this.lineSet(view.shape.edges, seed);
    const lines = new LineSegments(lineGeometry, this.blank);
    lines.frustumCulled = false;
    holder.add(face, lines);
    this.root.add(holder);
    const batch: Batch = { mirrored, copies, matrices, holder, face, lineGeometry, lines, guideGeometry: null, guides: null, pre: null, under: null, hull: null, stencil: null };
    this.writeBatch(batch, view);
    return batch;
  }

  /** Put every copy of a batch where it is now: pulled apart by the slider, and on its way in while the assembly plays. */
  private writeBatch(batch: Batch, view: PartView): void {
    const array = batch.matrices.array as Float32Array;
    const travel = view.arrive < 1 && this.motion ? 1 - easeOut(view.arrive) : 0;
    const m = new Matrix4();
    batch.copies.forEach((c, i) => {
      c.now.copy(c.base);
      const e = c.now.elements;
      // Arriving: from further out along its own way apart, and from above.
      const out = this.explode + travel * 0.55;
      e[12] += c.apart.x * out;
      e[13] += c.apart.y * out;
      e[14] += c.apart.z * out + travel * this.radius * 0.3;
      c.fresh = false;
      (batch.mirrored ? m.multiplyMatrices(MIRROR, c.now) : m.copy(c.now)).toArray(array, i * 16);
    });
    batch.matrices.needsUpdate = true;
  }

  private clearParts(): void {
    for (const v of this.parts.values()) {
      for (const b of v.batches) {
        this.root.remove(b.holder);
        for (const mesh of [b.face, b.pre, b.hull, b.stencil]) mesh?.dispose();
        b.lineGeometry.dispose();
        b.guideGeometry?.dispose();
      }
      if (v.cap) this.scene.remove(v.cap);
      for (const m of Object.values(v.mats)) m?.dispose();
    }
    this.parts.clear();
    this.order = [];
  }

  /** The floor, the light and the measure lines, sized to the design. */
  private placeStage(): void {
    if (!this.solved) return;
    const { bounds, size } = this.solved;
    const r = this.radius;
    const floorY = bounds.min[2];
    const at = new Vector3(this.center.x, floorY, -this.center.y);
    this.floor.position.copy(at);
    this.floor.scale.setScalar(r * 30);
    this.shadowFloor.position.copy(at);
    this.shadowFloor.scale.setScalar(r * 30);
    const fu = (this.floor.material as ShaderMaterial).uniforms;
    // A grid cell is a round number of millimetres: 1, 10, 100.
    fu.uCell.value = 10 ** Math.round(Math.log10(Math.max(1e-3, r / 6)));
    fu.uRadius.value = Math.max(size[0], size[1], 1) / 2;
    (fu.uCenter.value as Vector2).set(at.x, at.z);
    // The beam sweeps the design's longest side, so it crosses a long, flat thing from end to end.
    const long = size[0] >= size[1] && size[0] >= size[2] ? 0 : size[1] >= size[2] ? 1 : 2;
    const along = toScreen(new Vector3(long === 0 ? 1 : 0, long === 1 ? 1 : 0, long === 2 ? 1 : 0));
    const ends = [toScreen(new Vector3(...bounds.min)).dot(along), toScreen(new Vector3(...bounds.max)).dot(along)].sort((a, b) => a - b);
    this.uniforms.uScanAxis.value.copy(along);
    this.uniforms.uScan.value.set(-1e9, Math.max(size[long] * 0.03, r * 0.012), ends[0], ends[1]);
    this.floorY = floorY;
    this.topY = floorY + Math.max(size[2], 1e-3);

    const mid = toScreen(this.center.clone());
    this.sun.position.copy(mid).add(new Vector3(0.9, 2.2, 1.5).normalize().multiplyScalar(r * 4));
    this.sun.target.position.copy(mid);
    this.sun.target.updateMatrixWorld();
    this.sizeShadow();

    if (this.dims) {
      this.root.remove(this.dims);
      this.dims.geometry.dispose();
      (this.dims.material as Material).dispose();
    }
    // The overall width, depth and height as measure lines along the box, with end ticks.
    const pad = Math.max(size[0], size[1], size[2]) * 0.12;
    const tick = pad * 0.25;
    const { min, max } = bounds;
    const y0 = min[1] - pad;
    const x1 = max[0] + pad;
    const pts: number[] = [];
    const seg = (a: Vec3, b: Vec3) => pts.push(...a, ...b);
    seg([min[0], y0, min[2]], [max[0], y0, min[2]]);
    seg([min[0], y0 - tick, min[2]], [min[0], y0 + tick, min[2]]);
    seg([max[0], y0 - tick, min[2]], [max[0], y0 + tick, min[2]]);
    seg([x1, min[1], min[2]], [x1, max[1], min[2]]);
    seg([x1 - tick, min[1], min[2]], [x1 + tick, min[1], min[2]]);
    seg([x1 - tick, max[1], min[2]], [x1 + tick, max[1], min[2]]);
    seg([x1, y0, min[2]], [x1, y0, max[2]]);
    seg([x1 - tick, y0, min[2]], [x1 + tick, y0, min[2]]);
    seg([x1 - tick, y0, max[2]], [x1 + tick, y0, max[2]]);
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pts, 3));
    this.dims = new LineSegments(g, new LineBasicMaterial({ transparent: true, opacity: 0.75 }));
    this.dims.frustumCulled = false;
    this.root.add(this.dims);
  }

  /** The shadow's reach: the design, and further when it is pulled apart. */
  private sizeShadow(): void {
    const reach = this.radius * (1.5 + this.explode * 2.2);
    const cam = this.sun.shadow.camera;
    cam.left = -reach;
    cam.right = reach;
    cam.top = reach;
    cam.bottom = -reach;
    cam.near = this.radius * 0.5;
    cam.far = this.radius * 9;
    cam.updateProjectionMatrix();
    this.sun.shadow.normalBias = reach / 400;
    this.shadowDirty = true;
  }

  /**
   * Where the three size labels sit, in the design's axes (the middles of the measure lines). A line seen end
   * on, as the depth is from the front, has no length on screen to label: its place is null.
   */
  dimensionAnchors(): { width: Vec3 | null; depth: Vec3 | null; height: Vec3 | null } | null {
    if (!this.solved) return null;
    const { min, max } = this.solved.bounds;
    const size = this.solved.size;
    const pad = Math.max(size[0], size[1], size[2]) * 0.12;
    const seen = (a: Vec3, b: Vec3): Vec3 | null => {
      const [p, q] = [this.projectPoint(a), this.projectPoint(b)];
      return p && q && Math.hypot(p.x - q.x, p.y - q.y) >= 28 ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2] : null;
    };
    return {
      width: seen([min[0], min[1] - pad, min[2]], [max[0], min[1] - pad, min[2]]),
      depth: seen([max[0] + pad, min[1], min[2]], [max[0] + pad, max[1], min[2]]),
      height: seen([max[0] + pad, min[1] - pad, min[2]], [max[0] + pad, min[1] - pad, max[2]])
    };
  }

  // ---- look -------------------------------------------------------------------------------------------------

  setColors(colors: StageColors): void {
    this.colors = this.readColors(colors);
    this.applyMode();
  }

  setMode(mode: ViewMode): void {
    if (mode === this.mode) return;
    // The last frame of the old look stays on top and fades away, so the change is a blend and not a jump.
    if (this.motion && this.drawn && this.running) {
      const now = performance.now();
      this.guarded(() => {
        this.draw(now, false);
        this.post.capture(now);
      });
    }
    const wasFlat = this.mode === 'blueprint';
    this.mode = mode;
    if (wasFlat !== (mode === 'blueprint')) this.swapCamera(mode === 'blueprint');
    this.intro = 0;
    this.applyMode();
  }

  /** Hold the picture quality instead of following the device's speed (a test page; a person's setting). */
  setQuality(quality: Quality | 'auto'): void {
    if (quality === 'auto') this.post.setQuality(this.post.quality, false);
    else this.post.setQuality(quality, true);
    this.sun.shadow.mapSize.setScalar(this.post.quality === 2 ? 2048 : 1024);
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
    this.shadowDirty = true;
    this.dirty = true;
  }

  private swapCamera(flat: boolean): void {
    const from = this.camera;
    const to = flat ? this.ortho : this.persp;
    this.fly = null;
    to.position.copy(from.position);
    to.quaternion.copy(from.quaternion);
    this.camera = to;
    this.controls.object = to;
    // The flat camera cannot zoom to a point under the pointer.
    this.controls.zoomToCursor = !flat;
    if (flat) {
      const box = this.boxOf();
      const dir = from.position.clone().sub(this.controls.target).normalize();
      if (!box.isEmpty()) this.orthoHalf = this.fit(undefined, dir, box.getCenter(new Vector3())).half;
      this.fitOrtho();
    }
    this.controls.update();
  }

  /** The flat camera's window: `orthoHalf` is half its height in the design's units. */
  private fitOrtho(resetZoom = true): void {
    const aspect = this.width / Math.max(1, this.height);
    this.ortho.left = -this.orthoHalf * aspect;
    this.ortho.right = this.orthoHalf * aspect;
    this.ortho.top = this.orthoHalf;
    this.ortho.bottom = -this.orthoHalf;
    this.ortho.near = -this.radius * 40;
    this.ortho.far = this.radius * 40;
    if (resetZoom) this.ortho.zoom = 1;
    this.ortho.updateProjectionMatrix();
  }

  /** Everything that belongs to the look as a whole: the backdrop, the floor, the light, the tone. */
  private applyMode(): void {
    const { glow, ink, line, stage, paper, mark } = this.colors;
    const mode = this.mode;
    const holo = mode === 'hologram';
    const light = (c: Color): number => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    this.dark = light(paper) < light(ink);
    this.uniforms.uInk.value.copy(ink);
    this.uniforms.uPaper.value.copy(paper);
    this.renderer.setClearColor(holo ? stage : paper, 1);
    this.renderer.toneMapping = holo ? ACESFilmicToneMapping : mode === 'solid' ? NeutralToneMapping : NoToneMapping;

    const bu = (this.backdrop.material as ShaderMaterial).uniforms;
    bu.uLook.value = holo ? 0 : mode === 'solid' ? 1 : mode === 'xray' ? 2 : 3;
    (bu.uBase.value as Color).copy(holo ? stage : paper);
    (bu.uLight.value as Color).copy(glow);
    bu.uDark.value = this.dark ? 1 : 0;

    const floor = this.floor.material as ShaderMaterial;
    this.floor.visible = mode !== 'blueprint';
    (floor.uniforms.uColor.value as Color).copy(holo ? glow : line);
    floor.uniforms.uAlpha.value = 0.3;
    floor.uniforms.uGain.value = 1;
    floor.uniforms.uRings.value = holo ? 1 : 0;
    floor.blending = holo ? AdditiveBlending : NormalBlending;

    this.lights.visible = mode === 'solid';
    this.shadowFloor.visible = mode === 'solid';
    this.sky.groundColor.copy(paper).lerp(ink, 0.6);
    if (this.dims) {
      this.dims.visible = mode === 'blueprint';
      (this.dims.material as LineBasicMaterial).color.copy(ink);
    }
    (this.measureLine.material as LineBasicMaterial).color.copy(mark);
    if (this.sectionFrame) (this.sectionFrame.material as LineBasicMaterial).color.copy(mark);
    if (!holo) {
      this.uniforms.uRise.value = 1e9;
      this.uniforms.uFog.value.set(0, 1, 0);
    }
    this.refresh();
    this.shadowDirty = true;
  }

  private mat(v: PartView, key: MatKey): Material {
    const have = v.mats[key];
    if (have) return have;
    const s = this.uniforms;
    const u = v.u;
    let made: Material;
    switch (key) {
      case 'holo':
        made = faceMaterial('holo', s, u);
        break;
      case 'xray':
        made = faceMaterial('xray', s, u);
        break;
      case 'paper':
        made = faceMaterial('paper', s, u);
        break;
      case 'hullInk':
        made = hullMaterial(s, u, this.hullInk, true);
        break;
      case 'hullSoft':
        made = hullMaterial(s, u, this.hullSoft, false);
        break;
      case 'lineLight':
        made = lineMaterial('light', s, u, u.uLineAlpha);
        break;
      case 'lineInk':
        made = lineMaterial('ink', s, u, u.uLineAlpha);
        break;
      case 'lineThrough':
        made = lineMaterial('through', s, u, u.uLineAlpha);
        break;
      case 'lineUnder':
        made = lineMaterial('under', s, u, u.uUnderAlpha);
        break;
      case 'guideLight':
        made = lineMaterial('light', s, u, u.uGuideAlpha);
        break;
      case 'guideThrough':
        made = lineMaterial('through', s, u, u.uGuideAlpha);
        break;
      case 'capLit':
        made = capMaterial(true, false);
        break;
      case 'capSee':
        made = capMaterial(false, true);
        break;
      case 'capPlain':
        made = capMaterial(false, false);
        break;
      default:
        made = this.blank;
    }
    v.mats[key] = made;
    return made;
  }

  /** One part for the current look: which of its pieces are drawn, with which material, in which colours. */
  private paint(v: PartView): void {
    const { glow, mark, ink, paper } = this.colors;
    const mode = this.mode;
    const u = v.u;
    const picked = v.id === this.selected;
    const hover = v.id === this.hovered && !picked;
    const dim = this.selected !== null && !picked;
    const ghost = this.ghost.has(v.id);
    const verdict = this.tints?.get(v.id);
    const tint = verdict ? this.colors[verdict] : null;
    const shown = !this.hidden.has(v.id) && v.arrive > 0;
    const fade = v.arrive < 1 ? Math.min(1, v.arrive * 2.2) : 1;
    const flash = v.arrive < 1 ? 1 - v.arrive : 0;
    const pulse = v.changed && !picked ? this.pulse : 0;
    const cut = this.section !== null && !ghost;
    const holo = mode === 'hologram';
    const lightLooks = holo || mode === 'xray';

    for (const b of v.batches) {
      b.holder.visible = shown;
      if (!shown) continue;
      b.face.visible = !(ghost && mode === 'blueprint');
      b.face.material = this.mat(v, holo ? 'holo' : mode === 'xray' || ghost ? 'xray' : mode === 'solid' ? 'solid' : 'paper');
      b.face.castShadow = mode === 'solid' && !ghost && !v.clear;
      b.lines.material = this.mat(v, holo ? 'lineLight' : mode === 'xray' ? 'lineThrough' : 'lineInk');
      b.lines.visible = b.lineGeometry.getAttribute('position').count > 0;

      if (lightLooks && !ghost && !b.pre) {
        b.pre = this.instanced(v, b, this.depthMat);
        b.pre.renderOrder = -1;
        b.holder.add(b.pre);
      }
      if (b.pre) b.pre.visible = lightLooks && !ghost;
      if (holo && !ghost && !b.under) {
        b.under = new LineSegments(b.lineGeometry, this.mat(v, 'lineUnder'));
        b.under.frustumCulled = false;
        b.holder.add(b.under);
      }
      if (b.under) b.under.visible = holo && !ghost && b.lines.visible;

      const outline = (mode === 'blueprint' || mode === 'xray') && !ghost;
      if (outline && !b.hull) {
        b.hull = this.instanced(v, b, this.blank);
        b.holder.add(b.hull);
      }
      if (b.hull) {
        b.hull.visible = outline;
        if (outline) b.hull.material = this.mat(v, mode === 'blueprint' ? 'hullInk' : 'hullSoft');
      }

      const guided = lightLooks && !ghost && v.shape.guides !== null;
      if (guided && !b.guides && v.shape.guides) {
        b.guideGeometry = this.lineSet(v.shape.guides, b);
        b.guides = new LineSegments(b.guideGeometry, this.blank);
        b.guides.frustumCulled = false;
        b.holder.add(b.guides);
      }
      if (b.guides) {
        b.guides.visible = guided;
        if (guided) b.guides.material = this.mat(v, holo ? 'guideLight' : 'guideThrough');
      }

      if (cut && !b.stencil) {
        b.stencil = this.instanced(v, b, this.stencilMat);
        b.stencil.renderOrder = 10 + v.order * 2;
        b.holder.add(b.stencil);
      }
      if (b.stencil) b.stencil.visible = cut;
    }

    if (cut && shown && !v.cap) {
      v.cap = new Mesh(this.capGeometry, this.blank);
      v.cap.renderOrder = 11 + v.order * 2;
      v.cap.frustumCulled = false;
      this.scene.add(v.cap);
      this.placeCap(v.cap);
    }
    if (v.cap) v.cap.visible = cut && shown;
    if (!shown) return;

    const solid = v.mats.solid as MeshStandardMaterial;
    let face: Color;
    if (holo) {
      face = picked ? mark : (tint ?? (v.glow > 0 ? v.lit : glow.clone().lerp(v.lit, 0.2)));
      u.uBoost.value = (picked ? 0.32 : hover ? 0.16 : 0) + pulse * 0.3 + flash * 0.7;
      u.uAlpha.value = (ghost ? 0.07 : dim ? 0.5 : 1) * fade;
      u.uGlow.value = ghost ? 0 : v.glow;
      u.uLineColor.value.copy(face);
      u.uLineAlpha.value = (ghost ? 0.1 : picked ? 1 : dim ? 0.3 : 0.45 + 0.25 * this.small) * fade;
      u.uUnderAlpha.value = (picked ? 0.3 : dim ? 0.04 : 0.08) * this.small * fade;
      u.uGuideAlpha.value = (picked ? 0.4 : dim ? 0.08 : 0.17) * this.small * this.small * fade;
    } else if (mode === 'solid') {
      // A verdict's colour over the part's own, so its material still shows a little.
      face = tint ? v.color.clone().lerp(tint, 0.85) : v.color;
      solid.color.copy(face);
      solid.emissive.copy(picked || hover ? mark : pulse > 0 || flash > 0 ? glow : v.lit);
      solid.emissiveIntensity = picked ? 0.45 : hover ? 0.2 : Math.max(pulse * 0.55, flash * 0.9, v.glow > 0 ? 1.4 + v.glow * 3.2 : 0);
      solid.clippingPlanes = this.section ? [this.clipPlane] : null;
      solid.clipShadows = true;
      // A filtered-out part is drawn as a faint shell.
      u.uBoost.value = 0;
      u.uGlow.value = 0;
      u.uAlpha.value = 0.3;
      u.uLineColor.value.copy(picked ? mark : ink);
      u.uLineAlpha.value = ghost ? 0.1 : picked ? 0.9 : 0.16;
      if (ghost) face = ink;
    } else if (mode === 'xray') {
      // On a dark page a part shows in its colour as light, on a light page in its colour as ink.
      face = picked ? mark : (tint ?? (v.glow > 0 || this.dark ? v.lit : v.color.clone().lerp(ink, 0.3)));
      u.uBoost.value = (picked ? 0.22 : hover ? 0.1 : 0) + pulse * 0.2;
      // A shell that spans the design is drawn fainter than the small parts inside it, so they read through it.
      u.uAlpha.value = (ghost ? 0.2 : picked ? 1.6 : 1.6 - 1.25 * v.bulk) * fade;
      u.uGlow.value = ghost ? 0 : v.glow;
      u.uLineColor.value.copy(picked ? mark : (tint ?? ink));
      u.uLineAlpha.value = (ghost ? 0.08 : picked ? 1 : dim ? 0.28 : 0.6) * fade;
      u.uGuideAlpha.value = (picked ? 0.3 : 0.1) * fade;
    } else {
      face = picked ? mark : (tint ?? (v.glow > 0 ? v.color : pulse > 0 ? mark : ink));
      u.uFill.value = picked ? 0.14 : tint ? 0.3 : v.glow > 0 ? 0.5 * v.glow : 0;
      u.uBoost.value = (hover ? 0.05 : 0) + pulse * 0.2;
      u.uLineColor.value.copy(picked ? mark : ink);
      u.uLineAlpha.value = ghost ? 0.12 : dim ? 0.5 : 0.92;
    }
    u.uColor.value.copy(face);

    if (v.cap && cut) {
      const cap = this.mat(v, holo ? 'capLit' : mode === 'xray' ? 'capSee' : 'capPlain') as ShaderMaterial;
      v.cap.material = cap;
      const cu = cap.uniforms;
      const fill = cu.uColor.value as Color;
      const hatch = cu.uLineColor.value as Color;
      if (holo) {
        fill.copy(face).multiplyScalar(0.16);
        hatch.copy(face);
        cu.uGain.value = 1.2;
        cu.uAlpha.value = fade;
      } else if (mode === 'xray') {
        fill.copy(face);
        hatch.copy(ink);
        cu.uGain.value = 1;
        cu.uAlpha.value = 0.4;
      } else if (mode === 'solid') {
        fill.copy(face).lerp(ink, 0.3);
        hatch.copy(fill).lerp(paper, 0.32);
        cu.uGain.value = 1;
        cu.uAlpha.value = 1;
      } else {
        fill.copy(paper).lerp(ink, 0.05);
        hatch.copy(ink).lerp(paper, 0.2);
        cu.uGain.value = 1;
        cu.uAlpha.value = 1;
      }
      // Neighbouring parts are hatched the other way, as on a drawing, so their cut faces tell apart.
      const axis = this.section?.axis ?? 'x';
      const slant = v.order % 2 ? -1 : 1;
      const across = axis === 'x' ? new Vector3(0, 1, slant) : axis === 'y' ? new Vector3(1, 0, slant) : new Vector3(1, slant, 0);
      (cu.uAcross.value as Vector3).copy(toScreen(across).normalize());
      cu.uPitch.value = this.radius * 0.014;
    }
  }

  /** Every part's colours for the current look, pick and hover. */
  private refresh(): void {
    for (const v of this.parts.values()) this.paint(v);
    this.dirty = true;
  }

  setSelected(id: string | null): void {
    this.selected = id && this.parts.has(id) ? id : null;
    this.refresh();
  }

  setHidden(ids: ReadonlySet<string>): void {
    this.hidden = new Set(ids);
    this.shadowDirty = true;
    this.refresh();
  }

  /** Parts filtered out: drawn faint, and not picked by the pointer. */
  setGhost(ids: ReadonlySet<string> | undefined): void {
    this.ghost = new Set(ids ?? []);
    this.shadowDirty = true;
    this.refresh();
  }

  /** Colour parts by a check's verdict; null gives every part its own colour back. */
  setTints(tints: ReadonlyMap<string, Verdict> | null | undefined): void {
    this.tints = tints && tints.size ? tints : null;
    this.refresh();
  }

  setExplode(amount: number): void {
    this.explode = Math.min(1, Math.max(0, amount));
    for (const v of this.parts.values()) for (const b of v.batches) this.writeBatch(b, v);
    this.sizeShadow();
    // Until the person takes the view over, the design stays whole in it as it comes apart.
    if (this.framed && this.solved) this.frame(undefined, false);
    this.dirty = true;
  }

  setMotion(on: boolean): void {
    this.motion = on;
    if (!on) {
      this.controls.autoRotate = false;
      this.pulseUntil = 0;
      this.intro = 0;
      this.fly = null;
      // Nothing moves by itself: the beam is parked out of sight.
      this.uniforms.uScan.value.x = -1e9;
      this.uniforms.uRise.value = 1e9;
    }
    this.dirty = true;
  }

  setAutoRotate(on: boolean): void {
    this.controls.autoRotate = on && this.motion;
    this.controls.autoRotateSpeed = 0.9;
    this.dirty = true;
  }

  /** Whether the pointer may turn and zoom the view (off until the person taps it, so a card never steals a scroll). */
  setInteractive(on: boolean): void {
    this.controls.enabled = on;
    this.canvas.style.touchAction = on ? 'none' : 'pan-y';
  }

  // ---- cut-away ---------------------------------------------------------------------------------------------

  /** Hide everything on one side of a plane across the design; null shows it whole. */
  setSection(section: StageSection | null | undefined): void {
    this.section = section ? { axis: section.axis, at: Math.min(1, Math.max(0, section.at)), flip: Boolean(section.flip) } : null;
    this.placeSection();
    this.shadowDirty = true;
    this.refresh();
  }

  private placeSection(): void {
    const s = this.section;
    if (this.sectionFrame) this.sectionFrame.visible = false;
    if (!s || !this.solved) {
      this.uniforms.uClip.value.set(0, 0, 0, 1);
      return;
    }
    const { min, max } = this.solved.bounds;
    const k = s.axis === 'x' ? 0 : s.axis === 'y' ? 1 : 2;
    const at = min[k] + (max[k] - min[k]) * s.at;
    // Unflipped, the kept side is the one away from the usual eye point: left of X, behind Y, under Z.
    const keep = (s.axis === 'y' ? 1 : -1) * (s.flip ? -1 : 1);
    const normal = toScreen(new Vector3(k === 0 ? keep : 0, k === 1 ? keep : 0, k === 2 ? keep : 0));
    this.clipPlane.normal.copy(normal);
    this.clipPlane.constant = -keep * at;
    this.uniforms.uClip.value.set(normal.x, normal.y, normal.z, this.clipPlane.constant);
    for (const v of this.parts.values()) if (v.cap) this.placeCap(v.cap);

    // The plane's outline around the design, so it is clear where the cut is.
    const pad = Math.max(...this.solved.size) * 0.05;
    const [a, b] = [0, 1, 2].filter((i) => i !== k);
    const corner = (ua: number, ub: number): Vec3 => {
      const p: Vec3 = [0, 0, 0];
      p[k] = at;
      p[a] = ua ? max[a] + pad : min[a] - pad;
      p[b] = ub ? max[b] + pad : min[b] - pad;
      return p;
    };
    const loop = [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)];
    const pts: number[] = [];
    loop.forEach((p, i) => pts.push(...p, ...loop[(i + 1) % 4]));
    if (!this.sectionFrame) {
      this.sectionFrame = new LineSegments(new BufferGeometry(), new LineBasicMaterial({ transparent: true, opacity: 0.8, color: this.colors.mark }));
      this.sectionFrame.frustumCulled = false;
      this.root.add(this.sectionFrame);
    }
    this.sectionFrame.geometry.setAttribute('position', new Float32BufferAttribute(pts, 3));
    this.sectionFrame.visible = true;
  }

  /** A cut face is one big sheet lying in the plane; each part shows the piece of it that is inside the part. */
  private placeCap(cap: Mesh): void {
    const n = this.clipPlane.normal;
    const mid = toScreen(this.center.clone());
    cap.position.copy(mid).addScaledVector(n, -this.clipPlane.distanceToPoint(mid));
    cap.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), n);
    cap.scale.setScalar(this.radius * 14);
  }

  // ---- measuring --------------------------------------------------------------------------------------------

  setTool(tool: StageTool | undefined): void {
    const next = tool === 'measure' ? 'measure' : 'pick';
    if (next === this.tool) return;
    this.tool = next;
    this.canvas.style.cursor = next === 'measure' ? 'crosshair' : '';
    if (next === 'measure' && this.hovered) this.setHover(null);
    if (next === 'pick' && this.measure && !this.measure.b) this.setMeasure(null);
    this.dirty = true;
  }

  clearMeasure(): void {
    this.dropMeasure();
  }

  /** Take the measurement away, and say so when it was a finished one. */
  private dropMeasure(): void {
    const done = Boolean(this.measure?.b);
    if (this.measure) this.setMeasure(null);
    if (done) this.events.onMeasure?.(null);
  }

  private setMeasure(m: { a: Vector3; b: Vector3 | null; live: Vector3 | null } | null): void {
    this.measure = m;
    const to = m ? (m.b ?? m.live) : null;
    this.measureLine.visible = Boolean(m && to);
    if (m && to) {
      const pos = this.measureLine.geometry.getAttribute('position');
      pos.setXYZ(0, m.a.x, m.a.y, m.a.z);
      pos.setXYZ(1, to.x, to.y, to.z);
      pos.needsUpdate = true;
      (this.measureLine.material as LineBasicMaterial).opacity = m.b ? 1 : 0.6;
    }
    this.dirty = true;
  }

  /** The measurement being drawn, in the design's axes: for the labels. `live` while the second point follows the pointer. */
  measureState(): { from: Vec3; to: Vec3 | null; distance: number; live: boolean } | null {
    const m = this.measure;
    if (!m) return null;
    const to = m.b ?? m.live;
    return { from: [m.a.x, m.a.y, m.a.z], to: to ? [to.x, to.y, to.z] : null, distance: to ? m.a.distanceTo(to) : 0, live: !m.b };
  }

  // ---- assembly ---------------------------------------------------------------------------------------------

  /** Assemble the design part by part, in the design's order, then hold the finished design. */
  playBuild(): void {
    const n = this.order.length;
    if (!n) return;
    this.endBuild(false);
    // Short designs take a couple of seconds, long ones no more than about seven.
    const each = this.motion ? 620 : 260;
    const step = n > 1 ? Math.min(260, Math.max(36, 6200 / n)) : 0;
    this.build = { start: performance.now(), step, each, share: -1, part: null };
    for (const v of this.order) {
      v.arrive = 0;
      this.paint(v);
    }
    this.shadowDirty = true;
    this.dirty = true;
    this.events.onBuild?.({ share: 0, part: this.order[0].id, playing: true });
  }

  /** Stop and show everything. */
  stopBuild(): void {
    this.endBuild(true);
  }

  private endBuild(tell: boolean): void {
    if (!this.build) return;
    this.build = null;
    for (const v of this.order) {
      if (v.arrive >= 1) continue;
      v.arrive = 1;
      for (const b of v.batches) this.writeBatch(b, v);
      this.paint(v);
    }
    this.shadowDirty = true;
    this.dirty = true;
    if (tell) this.events.onBuild?.({ share: 1, part: null, playing: false });
  }

  private stepBuild(now: number): void {
    const b = this.build;
    if (!b) return;
    const n = this.order.length;
    const total = b.step * (n - 1) + b.each;
    const elapsed = now - b.start;
    if (elapsed >= total) {
      this.endBuild(true);
      return;
    }
    let placing: string | null = null;
    this.order.forEach((v, i) => {
      const t = Math.min(1, Math.max(0, (elapsed - i * b.step) / b.each));
      if (t > 0 && t < 1) placing = v.id;
      if (t === v.arrive) return;
      v.arrive = t;
      for (const batch of v.batches) this.writeBatch(batch, v);
      this.paint(v);
    });
    this.shadowDirty = true;
    this.dirty = true;
    const share = Math.round((elapsed / total) * 100) / 100;
    if (share !== b.share || placing !== b.part) {
      b.share = share;
      b.part = placing;
      this.events.onBuild?.({ share, part: placing, playing: true });
    }
  }

  // ---- camera -----------------------------------------------------------------------------------------------

  resize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.post.setSize(this.width, this.height);
    const small = Math.min(1, Math.max(0.45, Math.min(this.width, this.height) / 420));
    if (small !== this.small) {
      this.small = small;
      this.refresh();
    }
    this.persp.aspect = this.width / this.height;
    this.persp.updateProjectionMatrix();
    if (this.camera === this.ortho) this.fitOrtho(false);
    this.dirty = true;
  }

  private boxOf(ids?: readonly string[]): Box3 {
    const box = new Box3();
    const v = new Vector3();
    for (const sp of this.solved?.parts ?? []) {
      if (ids && !ids.includes(sp.part.id)) continue;
      for (const i of sp.instances) {
        box.expandByPoint(toScreen(v.set(...i.bounds.min)));
        box.expandByPoint(toScreen(v.set(...i.bounds.max)));
      }
    }
    return box;
  }

  /**
   * How some parts (all of them when `ids` is absent) sit in the view from a direction (`dir` points from
   * them towards the eye): how far back the eye must be for every copy's box to fit, where it is now (pulled
   * apart or not), and half the height a flat camera needs to hold them. Each copy is measured by itself, so a
   * wide, flat design fills the view. The blueprint's measure lines are part of the whole design.
   */
  private fit(ids: readonly string[] | undefined, dir: Vector3, target: Vector3, pad = 0): { distance: number; half: number; target: Vector3 } {
    // The middle of a design's box is seldom the middle of its outline from here (a tall front, a low tail). Look at
    // the middle of the outline instead, so the design fills the view evenly on every side.
    let at = target.clone();
    let seen = this.outline(ids, dir, at, pad);
    for (let i = 0; i < 3 && (Math.abs(seen.across) > 1e-3 || Math.abs(seen.along) > 1e-3); i += 1) {
      at = at.clone().addScaledVector(seen.right, seen.across).addScaledVector(seen.up, seen.along);
      seen = this.outline(ids, dir, at, pad);
    }
    return { distance: seen.distance * MARGIN, half: seen.half * MARGIN, target: at };
  }

  /** The outline of some parts around a point of view: how far back it needs the eye, and how far off centre it is. */
  private outline(ids: readonly string[] | undefined, dir: Vector3, target: Vector3, pad: number): { distance: number; half: number; across: number; along: number; right: Vector3; up: Vector3 } {
    const forward = dir.clone().negate();
    const right = new Vector3().crossVectors(forward, UP);
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    right.normalize();
    const up = new Vector3().crossVectors(right, forward).normalize();
    const tanV = Math.tan((FOV * Math.PI) / 360);
    const aspect = this.width / Math.max(1, this.height);
    const tanH = tanV * aspect;
    const rel = new Vector3();
    let distance = 0;
    let half = 0;
    const points: [number, number, number][] = [];
    const take = (x: number, y: number, z: number): void => {
      toScreen(rel.set(x, y, z)).sub(target);
      const [sx, sy] = [rel.dot(right), rel.dot(up)];
      const across = Math.abs(sx) + pad;
      const along = Math.abs(sy) + pad;
      const near = rel.dot(dir) + pad;
      points.push([sx, sy, near]);
      distance = Math.max(distance, across / tanH + near, along / tanV + near);
      half = Math.max(half, along, across / aspect);
    };
    for (const sp of this.solved?.parts ?? []) {
      if (ids && !ids.includes(sp.part.id)) continue;
      const copies = this.parts.get(sp.part.id)?.copies;
      sp.instances.forEach((i, k) => {
        const out = copies?.[k]?.apart;
        const [dx, dy, dz] = out ? [out.x * this.explode, out.y * this.explode, out.z * this.explode] : [0, 0, 0];
        for (const x of [i.bounds.min[0], i.bounds.max[0]]) for (const y of [i.bounds.min[1], i.bounds.max[1]]) for (const z of [i.bounds.min[2], i.bounds.max[2]]) take(x + dx, y + dy, z + dz);
      });
    }
    if (!ids && this.mode === 'blueprint' && this.solved) {
      const { min, max } = this.solved.bounds;
      const room = Math.max(...this.solved.size) * 0.16;
      take(min[0], min[1] - room, min[2]);
      take(max[0] + room, min[1] - room, min[2]);
      take(max[0] + room, max[1], min[2]);
      take(max[0] + room, min[1] - room, max[2]);
    }
    // Off centre as the eye sees it: near things count for more than far ones.
    const flat = this.camera === this.ortho;
    let [left, over, low, high] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [sx, sy, near] of points) {
      const k = flat ? 1 : distance / Math.max(distance * 0.05, distance - near);
      left = Math.min(left, sx * k);
      over = Math.max(over, sx * k);
      low = Math.min(low, sy * k);
      high = Math.max(high, sy * k);
    }
    const even = points.length > 0;
    return { distance, half, right, up, across: even ? (left + over) / 2 : 0, along: even ? (low + high) / 2 : 0 };
  }

  /** The three-quarter view that suits the design's shape: a long thing is seen more from its side. */
  private presetOf(preset: ViewPreset): Vec3 {
    if (preset !== 'iso' || !this.solved) return PRESET[preset] ?? PRESET.iso;
    const [w, d] = this.solved.size;
    return d > w * 1.7 ? [0.82, -0.62, 0.34] : w > d * 1.7 ? [0.4, -0.86, 0.4] : PRESET.iso;
  }

  private flyTo(position: Vector3, target: Vector3, half: number, animate: boolean): void {
    const flat = this.camera === this.ortho;
    if (animate && this.motion && this.running) {
      const fromHalf = this.orthoHalf / (flat ? this.ortho.zoom : 1);
      this.fly = { from: this.camera.position.clone(), to: position, fromTarget: this.controls.target.clone(), toTarget: target, fromHalf, toHalf: half, start: performance.now() };
    } else {
      this.fly = null;
      this.camera.position.copy(position);
      this.controls.target.copy(target);
      this.orthoHalf = half;
      if (flat) this.fitOrtho();
      this.controls.update();
    }
    this.dirty = true;
  }

  /** One step of a move between views: the eye swings around the design instead of cutting through it. */
  private stepFly(now: number): void {
    const f = this.fly;
    if (!f) return;
    const t = Math.min(1, (now - f.start) / FLY_MS);
    const e = easeInOut(t);
    const a = f.from.clone().sub(f.fromTarget);
    const b = f.to.clone().sub(f.toTarget);
    const [ra, rb] = [a.length(), b.length()];
    const [pa, pb] = [Math.acos(Math.min(1, Math.max(-1, a.y / (ra || 1)))), Math.acos(Math.min(1, Math.max(-1, b.y / (rb || 1))))];
    let ta = Math.atan2(a.x, a.z);
    let tb = Math.atan2(b.x, b.z);
    // Straight up or down has no heading of its own: keep the other end's.
    if (Math.hypot(a.x, a.z) < ra * 1e-3) ta = tb;
    if (Math.hypot(b.x, b.z) < rb * 1e-3) tb = ta;
    let turn = tb - ta;
    if (turn > Math.PI) turn -= Math.PI * 2;
    if (turn < -Math.PI) turn += Math.PI * 2;
    const theta = ta + turn * e;
    const phi = pa + (pb - pa) * e;
    const r = ra * (rb / (ra || 1)) ** e;
    const target = this.controls.target.lerpVectors(f.fromTarget, f.toTarget, e);
    if (t >= 1) this.camera.position.copy(f.to);
    else this.camera.position.set(target.x + r * Math.sin(phi) * Math.sin(theta), target.y + r * Math.cos(phi), target.z + r * Math.sin(phi) * Math.cos(theta));
    if (this.camera === this.ortho) {
      this.orthoHalf = f.fromHalf + (f.toHalf - f.fromHalf) * e;
      this.fitOrtho();
    } else this.orthoHalf = f.toHalf;
    if (t >= 1) this.fly = null;
    this.dirty = true;
  }

  /** Bring the whole design, or some parts, into view without changing the direction of view. */
  frame(ids?: readonly string[], animate = true): void {
    const box = this.boxOf(ids?.length ? ids : undefined);
    if (box.isEmpty()) return;
    this.framed = !ids?.length;
    const target = box.getCenter(new Vector3());
    // A single small part is shown with room around it, so the eye still sees where it sits.
    const pad = ids?.length ? Math.max(box.getSize(new Vector3()).length() * 0.6, this.radius * 0.08) : 0;
    const dir = this.camera.position.clone().sub(this.controls.target);
    if (dir.lengthSq() < 1e-6) toScreen(dir.set(...this.presetOf('iso')));
    dir.normalize();
    const { distance, half, target: middle } = this.fit(ids?.length ? ids : undefined, dir, target, pad);
    target.copy(middle);
    this.flyTo(target.clone().add(dir.multiplyScalar(distance)), target, half, animate);
  }

  setView(preset: ViewPreset, animate = true): void {
    const box = this.boxOf();
    if (box.isEmpty()) return;
    this.framed = true;
    const target = box.getCenter(new Vector3());
    const dir = toScreen(new Vector3(...this.presetOf(preset))).normalize();
    const { distance, half, target: middle } = this.fit(undefined, dir, target);
    target.copy(middle);
    this.flyTo(target.clone().add(dir.multiplyScalar(distance)), target, half, animate);
  }

  /** Where the eye is, for the readouts around the stage. Told at most about ten times a second. */
  private tellView(now: number): void {
    if (!this.events.onView || now - this.viewAt < VIEW_MS) return;
    const d = this.camera.position.clone().sub(this.controls.target);
    const far = d.length();
    if (far < 1e-9) return;
    d.divideScalar(far);
    // Back to the design's axes: X right, Y back, Z up.
    const [x, y, z] = [d.x, -d.z, d.y];
    const azimuth = (Math.atan2(x, -y) * 180) / Math.PI;
    const elevation = (Math.asin(Math.min(1, Math.max(-1, z))) * 180) / Math.PI;
    const scale = this.camera === this.ortho ? (this.orthoHalf * 2) / this.ortho.zoom / this.height : (2 * far * Math.tan((FOV * Math.PI) / 360)) / this.height;
    const key = `${azimuth.toFixed(1)}|${elevation.toFixed(1)}|${scale.toPrecision(3)}`;
    if (key === this.viewKey) return;
    this.viewKey = key;
    this.viewAt = now;
    this.events.onView?.({ azimuth: Math.round(azimuth * 10) / 10, elevation: Math.round(elevation * 10) / 10, scale: Number(scale.toPrecision(4)) });
  }

  // ---- pointer ----------------------------------------------------------------------------------------------

  /** What is under a point of the screen: the part, where on it (the design's axes), and that face's corners. */
  private cast(clientX: number, clientY: number): { id: string; point: Vector3; corners: Vector3[] } | null {
    const rect = this.canvas.getBoundingClientRect();
    const at = new Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(at, this.camera);
    const ray = this.raycaster.ray.clone().applyMatrix4(this.rootInverse);
    const local = new Ray();
    const point = new Vector3();
    const clip = this.section ? this.uniforms.uClip.value : null;
    const kept = (p: Vector3): boolean => !clip || p.x * clip.x + p.z * clip.y - p.y * clip.z + clip.w >= 0;
    let best = Infinity;
    let found: { id: string; point: Vector3; corners: Vector3[] } | null = null;
    for (const v of this.parts.values()) {
      if (this.hidden.has(v.id) || this.ghost.has(v.id) || v.arrive < 1) continue;
      for (const c of v.copies) {
        if (!c.fresh) {
          c.inverse.copy(c.now).invert();
          c.fresh = true;
        }
        local.copy(ray).applyMatrix4(c.inverse);
        if (!local.intersectsBox(v.shape.box)) continue;
        const bvh = shapeBvh(v.shape);
        // With a cut-away, the first face hit may be one that is cut off: look along the whole line.
        const hits = clip ? bvh.raycast(local, DoubleSide).sort((p, q) => p.distance - q.distance) : [bvh.raycastFirst(local, DoubleSide)];
        for (const hit of hits) {
          if (!hit) continue;
          point.copy(hit.point).applyMatrix4(c.now);
          if (!kept(point)) continue;
          const far = point.distanceTo(ray.origin);
          if (far < best) {
            best = far;
            const pos = v.shape.geometry.getAttribute('position');
            const corners = hit.face ? [hit.face.a, hit.face.b, hit.face.c].map((i) => new Vector3().fromBufferAttribute(pos, i).applyMatrix4(c.now)) : [];
            found = { id: v.id, point: point.clone(), corners };
          }
          break;
        }
      }
    }
    return found;
  }

  /** A measured point: on the surface, or on a corner of the shape when the pointer is close to one. */
  private snap(hit: { point: Vector3; corners: Vector3[] }, clientX: number, clientY: number): Vector3 {
    const rect = this.canvas.getBoundingClientRect();
    let best = 10;
    let out = hit.point;
    for (const c of hit.corners) {
      const s = this.projectPoint([c.x, c.y, c.z]);
      if (!s) continue;
      const d = Math.hypot(s.x - (clientX - rect.left), s.y - (clientY - rect.top));
      if (d < best) {
        best = d;
        out = c;
      }
    }
    return out;
  }

  private onPointerDown = (e: PointerEvent): void => {
    this.down = { x: e.clientX, y: e.clientY };
  };

  private onPointerUp = (e: PointerEvent): void => {
    const start = this.down;
    this.down = null;
    if (!start || Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) return;
    this.events.onUse();
    this.guarded(() => {
      const hit = this.cast(e.clientX, e.clientY);
      if (this.tool !== 'measure') {
        this.events.onSelect(hit?.id ?? null);
        return;
      }
      if (!hit) return;
      const at = this.snap(hit, e.clientX, e.clientY);
      const m = this.measure;
      if (!m || m.b) {
        // A first point, or a new measurement after a finished one.
        this.setMeasure({ a: at, b: null, live: null });
        if (m) this.events.onMeasure?.(null);
      } else {
        this.setMeasure({ a: m.a, b: at, live: null });
        this.events.onMeasure?.({ distance: m.a.distanceTo(at), from: [m.a.x, m.a.y, m.a.z], to: [at.x, at.y, at.z] });
      }
    });
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (e.pointerType === 'touch' || e.buttons) return;
    this.hoverAt = { x: e.clientX, y: e.clientY };
    this.dirty = true;
  };

  private onPointerLeave = (): void => {
    this.hoverAt = null;
    this.setHover(null);
  };

  private onLost = (e: Event): void => {
    e.preventDefault();
    this.fail();
  };

  private setHover(id: string | null): void {
    if (id === this.hovered) return;
    const before = this.hovered;
    this.hovered = id;
    if (this.tool === 'pick') this.canvas.style.cursor = id ? 'pointer' : '';
    for (const part of [before, id]) {
      const v = part ? this.parts.get(part) : undefined;
      if (v) this.paint(v);
    }
    this.dirty = true;
    this.events.onHover(id);
  }

  private stepHover(): void {
    if (!this.hoverAt || this.down) return;
    const { x, y } = this.hoverAt;
    this.hoverAt = null;
    const hit = this.cast(x, y);
    if (this.tool === 'measure') {
      const m = this.measure;
      if (m && !m.b) this.setMeasure({ a: m.a, b: null, live: hit ? this.snap(hit, x, y) : null });
      return;
    }
    this.setHover(hit?.id ?? null);
  }

  // ---- labels -----------------------------------------------------------------------------------------------

  /** Where a point in the design's axes lands on the canvas, or null when it is behind the eye. */
  projectPoint(point: Vec3): { x: number; y: number } | null {
    const v = toScreen(new Vector3(...point)).project(this.camera);
    if (v.z > 1 || v.z < -1) return null;
    return { x: ((v.x + 1) / 2) * this.width, y: ((1 - v.y) / 2) * this.height };
  }

  /** Where a part's first copy lands on the canvas (pulled apart with it), or null when hidden or out of view. */
  projectPart(id: string): { x: number; y: number } | null {
    const v = this.parts.get(id);
    const c = v?.copies[0];
    if (!v || !c || this.hidden.has(id) || v.arrive < 1) return null;
    const at = c.center.clone().addScaledVector(c.apart, this.explode);
    return this.projectPoint([at.x, at.y, at.z]);
  }

  // ---- loop -------------------------------------------------------------------------------------------------

  setRunning(on: boolean): void {
    if (on === this.running || this.disposed) return;
    this.running = on;
    if (on) {
      this.last = performance.now();
      this.dirty = true;
      this.raf = requestAnimationFrame(this.tick);
    } else cancelAnimationFrame(this.raf);
  }

  /** Run something that touches the graphics card; a failure never leaves this file. */
  private guarded(run: () => void): void {
    try {
      run();
      this.errors = 0;
    } catch {
      this.errors += 1;
      // One bad frame is skipped; a view that keeps failing is given up, and the card shows the flat drawing.
      if (this.errors >= 3) this.fail();
    }
  }

  private fail(): void {
    if (this.disposed) return;
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.events.onError?.();
  }

  private tick = (now: number): void => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.tick);
    this.guarded(() => this.step(now));
  };

  private step(now: number): void {
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    if (this.fly) this.stepFly(now);
    const moved = this.controls.update(dt);
    this.stepHover();
    this.stepBuild(now);

    const pulsing = now < this.pulseUntil;
    if (pulsing) this.setPulse(0.5 + 0.5 * Math.sin((now / 1000) * 7));
    else if (this.pulse) this.setPulse(0);

    const holo = this.mode === 'hologram';
    // The hologram is never quite still: its beam, its lines and its dial move slowly.
    const alive = this.motion && holo && !this.post.struggling;
    if (alive) this.uniforms.uTime.value += dt;
    const busy = moved || this.dirty || this.fly !== null || pulsing || this.build !== null || this.intro > 0 || this.post.fading;
    if (!busy && !(alive && now - this.lastDraw >= IDLE_MS)) return;
    this.dirty = false;
    this.draw(now, busy || alive);
  }

  private setPulse(wave: number): void {
    this.pulse = wave;
    for (const v of this.parts.values()) if (v.changed) this.paint(v);
    this.dirty = true;
  }

  /** What the look needs worked out again for every frame. */
  private draw(now: number, moving: boolean): void {
    const u = this.uniforms;
    const size = this.post.pixels(u.uViewport.value);
    const ratio = this.post.pixelRatio;
    this.hullInk.value = 1.15 * ratio;
    this.hullSoft.value = 1.1 * ratio;
    const holo = this.mode === 'hologram';
    const eye = this.camera.position;
    const far = eye.distanceTo(toScreen(this.center.clone()));

    if (holo) {
      const floorY = this.floorY;
      const tall = this.topY - floorY;
      u.uFog.value.set(far - this.radius * 0.6, far + this.radius * 1.3, 0.62);
      if (this.intro) {
        const t = (now - this.intro) / INTRO_MS;
        if (t >= 1) {
          this.intro = 0;
          u.uRise.value = 1e9;
        } else u.uRise.value = floorY - tall * 0.05 + tall * 1.15 * easeInOut(Math.max(0, t));
      }
      if (this.motion) {
        // One sweep from before one end to past the other, then a rest.
        const phase = (u.uTime.value % SCAN_S) / SCAN_S;
        const [from, to] = [u.uScan.value.z, u.uScan.value.w];
        u.uScan.value.x = phase < 0.45 ? from - (to - from) * 0.1 + (to - from) * 1.2 * (phase / 0.45) : -1e9;
      }
    }

    const bu = (this.backdrop.material as ShaderMaterial).uniforms;
    (bu.uUnproject.value as Matrix4).copy(this.camera.projectionMatrixInverse);
    (bu.uCamera.value as Matrix4).copy(this.camera.matrixWorld);
    if (this.mode === 'blueprint') {
      // The paper's ruling keeps to the model: a square is a round number of millimetres, and it pans with it.
      const mm = (this.orthoHalf * 2) / this.ortho.zoom / Math.max(1, this.height);
      const cell = 10 ** Math.ceil(Math.log10(Math.max(1e-9, mm * 9)));
      const origin = toScreen(this.center.clone()).project(this.camera);
      // Light lines on dark paper read stronger than dark on light, so they are drawn fainter there.
      bu.uSheet.value.set(((origin.x + 1) / 2) * size.x, ((origin.y + 1) / 2) * size.y, (cell / mm) * ratio, this.dark ? 0.45 : 1);
    }

    if (this.mode === 'solid' && this.shadowDirty) {
      this.renderer.shadowMap.needsUpdate = true;
      this.shadowDirty = false;
    }
    const glows = this.mode === 'solid' && this.order.some((v) => v.glow > 0 && !this.hidden.has(v.id));
    // On a small stage the same glow would cover the whole object.
    const bloom: Bloom | null = holo ? { strength: 0.42 * this.small, radius: 0.5, threshold: 0.5 } : glows ? { strength: 0.4, radius: 0.5, threshold: 1.5 } : null;
    this.post.render(this.scene, this.camera, bloom, now, moving);
    this.drawn = true;
    this.lastDraw = now;
    this.events.onFrame();
    this.tellView(now);
  }

  // ---- files ------------------------------------------------------------------------------------------------

  /** The shown parts as one group of plain meshes, each copy baked into place, in the design's axes (Z up, mm). */
  private baked(): Group {
    const group = new Group();
    for (const v of this.parts.values()) {
      if (this.hidden.has(v.id)) continue;
      const solid = v.mats.solid as MeshStandardMaterial;
      const material = new MeshStandardMaterial({ color: v.color, metalness: solid.metalness, roughness: solid.roughness, opacity: solid.opacity, transparent: solid.transparent });
      if (v.glow > 0) {
        material.emissive.copy(v.color);
        material.emissiveIntensity = v.glow;
      }
      material.name = materialOf(v.part).label;
      for (const c of v.copies) {
        const g = v.shape.geometry.clone().applyMatrix4(c.base);
        // A mirrored copy turns its triangles inside out; turn them back so the file is a proper solid.
        if (c.base.determinant() < 0) {
          const pos = g.getAttribute('position');
          const nor = g.getAttribute('normal');
          for (let i = 0; i + 2 < pos.count; i += 3) {
            for (const attr of [pos, nor]) {
              if (!attr) continue;
              const [x, y, z] = [attr.getX(i + 1), attr.getY(i + 1), attr.getZ(i + 1)];
              attr.setXYZ(i + 1, attr.getX(i + 2), attr.getY(i + 2), attr.getZ(i + 2));
              attr.setXYZ(i + 2, x, y, z);
            }
          }
        }
        const mesh = new Mesh(g, material);
        mesh.name = v.part.name;
        group.add(mesh);
      }
    }
    return group;
  }

  private static release(group: Group): void {
    group.traverse((o) => {
      const mesh = o as Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      if (mesh.material) (mesh.material as Material).dispose();
    });
  }

  /** A binary STL in millimetres, Z up: what a slicer expects. */
  async exportStl(): Promise<Blob> {
    const { STLExporter } = await import('three/examples/jsm/exporters/STLExporter.js');
    const group = this.baked();
    group.updateMatrixWorld(true);
    const data = new STLExporter().parse(group, { binary: true }) as unknown as DataView;
    DesignEngine.release(group);
    return new Blob([data.buffer as ArrayBuffer], { type: 'model/stl' });
  }

  /** A binary glTF in metres, Y up: what viewers, game engines and AR expect. */
  async exportGlb(): Promise<Blob> {
    const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js');
    const group = this.baked();
    group.rotation.x = -Math.PI / 2;
    group.scale.setScalar(0.001);
    group.updateMatrixWorld(true);
    const data = (await new GLTFExporter().parseAsync(group, { binary: true })) as ArrayBuffer;
    DesignEngine.release(group);
    return new Blob([data], { type: 'model/gltf-binary' });
  }

  /** The current view as a PNG. */
  snapshot(): string {
    try {
      this.draw(performance.now(), false);
      return this.canvas.toDataURL('image/png');
    } catch {
      return '';
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerleave', this.onPointerLeave);
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.clearParts();
    for (const shape of this.shapes.values()) disposeShape(shape);
    this.shapes.clear();
    for (const old of [this.dims, this.sectionFrame, this.measureLine, this.backdrop, this.floor, this.shadowFloor]) {
      if (!old) continue;
      old.geometry.dispose();
      (old.material as Material).dispose();
    }
    this.capGeometry.dispose();
    this.depthMat.dispose();
    this.stencilMat.dispose();
    this.blank.dispose();
    this.sun.shadow.map?.dispose();
    this.controls.dispose();
    this.scene.environment?.dispose();
    this.pmrem.dispose();
    this.post.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
