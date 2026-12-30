import {
  AdditiveBlending,
  AmbientLight,
  Box3,
  BufferGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  EdgesGeometry,
  Float32BufferAttribute,
  FrontSide,
  GridHelper,
  Group,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  PMREMGenerator,
  Raycaster,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Camera,
  type Material,
  type Object3D
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { materialOf, partColor, type DesignPart, type Vec3 } from '../../../../shared/design3d/spec';
import type { SolvedDesign } from '../../../../shared/design3d/solve';
import { partGeometry, seenFromInside } from './geometry';

// The 3D view of a solved design (shared/design3d). It draws what the solver placed and nothing else: one
// shape per part, one copy per placed instance, each under the solver's own matrix, inside a root turned from
// the design's Z-up axes to the screen's Y-up. Four looks share the scene:
//   hologram  glowing edges and see-through faces on a dark stage, with a slow scan
//   solid     each part in its material, lit, for judging the real object
//   xray      faint faces and full edges, to see inside
//   blueprint flat line drawing, no perspective, with the overall sizes
// It renders only when something moved or the hologram is animating, and stops when told it is off screen.

export type ViewMode = 'hologram' | 'solid' | 'xray' | 'blueprint';
export type ViewPreset = 'iso' | 'front' | 'top' | 'right';

export interface StageColors {
  /** The hologram's light. */
  glow: string;
  /** The picked part. */
  mark: string;
  /** Lines on a light stage. */
  ink: string;
  /** The floor grid. */
  line: string;
  /** The hologram's stage. */
  stage: string;
  /** Faces in the blueprint (the page behind the drawing). */
  paper: string;
}

export interface EngineEvents {
  onSelect: (id: string | null) => void;
  onHover: (id: string | null) => void;
  /** After every drawn frame: labels follow from here. */
  onFrame: () => void;
  /** The person turned, zoomed or picked: they are using the view. */
  onUse: () => void;
}

interface Copy {
  group: Group;
  base: Matrix4;
  /** The copy's centre in the design's axes. */
  center: Vector3;
  /** Which way, and how far per unit, it moves when the design is pulled apart. */
  apart: Vector3;
}

interface PartView {
  id: string;
  part: DesignPart;
  geometry: BufferGeometry;
  edges: BufferGeometry;
  solid: MeshStandardMaterial;
  holo: ShaderMaterial;
  flat: MeshBasicMaterial;
  line: LineBasicMaterial;
  color: Color;
  meshes: Mesh[];
  copies: Copy[];
  changed: boolean;
}

const HOLO_VERTEX = `
varying vec3 vNormal;
varying vec3 vView;
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vec4 mv = viewMatrix * world;
  vView = -mv.xyz;
  vNormal = normalMatrix * normal;
  gl_Position = projectionMatrix * mv;
}`;

const HOLO_FRAGMENT = `
uniform vec3 uColor;
uniform float uTime;
uniform float uBoost;
uniform float uScale;
varying vec3 vNormal;
varying vec3 vView;
varying vec3 vWorld;
void main() {
  float rim = pow(1.0 - abs(dot(normalize(vNormal), normalize(vView))), 2.2);
  float lines = 0.5 + 0.5 * sin((vWorld.y / uScale) * 110.0 - uTime * 2.2);
  float sweep = smoothstep(0.985, 1.0, sin((vWorld.y / uScale) * 2.6 - uTime * 0.8));
  float alpha = clamp(0.1 + rim * 0.5 + lines * 0.04 + sweep * 0.3 + uBoost, 0.0, 1.0);
  gl_FragColor = vec4(uColor * (0.6 + rim * 0.9 + sweep * 0.7 + uBoost), alpha);
}`;

const PRESET: Record<ViewPreset, Vec3> = {
  // Towards the eye, in the design's axes (X right, Y back, Z up): front right and above.
  iso: [0.55, -0.72, 0.42],
  front: [0, -1, 0],
  top: [0, -0.0001, 1],
  right: [1, 0, 0]
};

const FOV = 32;
const UP = new Vector3(0, 1, 0);
/** Room left around a design that is fitted to the view. */
const MARGIN = 1.06;
const PULSE_MS = 2600;
const FLY_MS = 420;

/** The design's axes to the screen's. */
const toScreen = (v: Vector3): Vector3 => v.set(v.x, v.z, -v.y);

export class DesignEngine {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private root = new Group();
  private persp = new PerspectiveCamera(FOV, 1, 0.1, 10_000);
  private ortho = new OrthographicCamera(-1, 1, 1, -1, 0.1, 10_000);
  private camera: Camera = this.persp;
  private controls: OrbitControls;
  private lights = new Group();
  private grid: GridHelper | null = null;
  private dims: LineSegments | null = null;
  private pmrem: PMREMGenerator;
  private raycaster = new Raycaster();
  private parts = new Map<string, PartView>();
  private solved: SolvedDesign | null = null;
  private radius = 100;
  private center = new Vector3();
  private mode: ViewMode = 'hologram';
  private colors: Record<keyof StageColors, Color>;
  private selected: string | null = null;
  private hovered: string | null = null;
  private hidden = new Set<string>();
  private explode = 0;
  private motion = true;
  private running = false;
  private raf = 0;
  private dirty = true;
  private last = 0;
  private uTime = { value: 0 };
  private uScale = { value: 100 };
  private pulseUntil = 0;
  private pulsing = false;
  private fly: { from: Vector3; to: Vector3; fromTarget: Vector3; toTarget: Vector3; start: number } | null = null;
  private down: { x: number; y: number } | null = null;
  private hoverAt: { x: number; y: number } | null = null;
  private width = 1;
  private height = 1;
  private orthoHalf = 100;
  private disposed = false;

  constructor(
    private canvas: HTMLCanvasElement,
    colors: StageColors,
    private events: EngineEvents
  ) {
    // Throws when the browser has no WebGL: the caller shows the flat picture instead.
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.colors = this.readColors(colors);
    this.root.rotation.x = -Math.PI / 2;
    this.scene.add(this.root);
    const sun = new DirectionalLight(0xffffff, 1.5);
    sun.position.set(1.2, 2.2, 1.6);
    this.lights.add(new HemisphereLight(0xffffff, 0x9a9a9a, 0.7), new AmbientLight(0xffffff, 0.25), sun);
    this.scene.add(this.lights);
    this.pmrem = new PMREMGenerator(this.renderer);
    this.scene.environment = this.pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.controls = new OrbitControls(this.persp, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.09;
    this.controls.zoomToCursor = true;
    this.controls.addEventListener('start', () => {
      this.fly = null;
      this.controls.autoRotate = false;
      this.events.onUse();
    });
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerleave', this.onPointerLeave);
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
    this.clearParts();
    this.solved = solved;
    const size = new Vector3(...solved.size);
    this.radius = Math.max(1, size.length() / 2);
    this.center.set(...solved.center);
    this.uScale.value = this.radius;
    const marks = new Set(changed);

    for (const sp of solved.parts) {
      const part = sp.part;
      const geometry = partGeometry(part);
      const edges = new EdgesGeometry(geometry, 28);
      const mat = materialOf(part);
      const color = new Color().setStyle(partColor(part));
      const opacity = part.opacity ?? mat.opacity ?? 1;
      const both = seenFromInside(part) || opacity < 1;
      const view: PartView = {
        id: part.id,
        part,
        geometry,
        edges,
        color,
        solid: new MeshStandardMaterial({
          color,
          metalness: mat.metalness,
          roughness: mat.roughness,
          transparent: opacity < 1,
          opacity,
          depthWrite: opacity >= 1,
          side: both ? DoubleSide : FrontSide,
          polygonOffset: true,
          polygonOffsetFactor: 1,
          polygonOffsetUnits: 1
        }),
        holo: new ShaderMaterial({
          uniforms: { uColor: { value: new Color() }, uTime: this.uTime, uBoost: { value: 0 }, uScale: this.uScale },
          vertexShader: HOLO_VERTEX,
          fragmentShader: HOLO_FRAGMENT,
          transparent: true,
          depthWrite: false,
          blending: AdditiveBlending,
          side: DoubleSide
        }),
        flat: new MeshBasicMaterial({ color, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }),
        line: new LineBasicMaterial({ transparent: true }),
        meshes: [],
        copies: [],
        changed: marks.has(part.id)
      };
      for (const inst of sp.instances) {
        const group = new Group();
        group.matrixAutoUpdate = false;
        const base = new Matrix4().fromArray(inst.matrix);
        group.matrix.copy(base);
        const mesh = new Mesh(geometry, view.solid);
        mesh.userData.part = part.id;
        group.add(mesh, new LineSegments(edges, view.line));
        this.root.add(group);
        const center = new Vector3(...inst.center);
        const out = center.clone().sub(this.center);
        const far = out.length();
        const apart = far > 1e-3 ? out.normalize() : new Vector3(0, 0, 1);
        apart.multiplyScalar(this.radius * 0.35 + far * 0.9);
        view.meshes.push(mesh);
        view.copies.push({ group, base, center, apart });
      }
      this.parts.set(part.id, view);
    }
    if (this.selected && !this.parts.has(this.selected)) this.selected = null;
    this.hovered = null;
    this.buildFloor();
    this.applyExplode();
    this.applyMode();
    this.controls.minDistance = this.radius * 0.08;
    this.controls.maxDistance = this.radius * 14;
    this.persp.near = this.radius / 200;
    this.persp.far = this.radius * 80;
    this.persp.updateProjectionMatrix();
    if (first) this.setView('iso', false);
    else if (Math.abs(this.radius - before) / before > 0.35) this.frame(undefined, true);
    if (marks.size && this.motion) {
      this.pulseUntil = performance.now() + PULSE_MS;
      this.pulsing = true;
    }
    this.dirty = true;
  }

  private clearParts(): void {
    for (const v of this.parts.values()) {
      for (const c of v.copies) this.root.remove(c.group);
      v.geometry.dispose();
      v.edges.dispose();
      for (const m of [v.solid, v.holo, v.flat, v.line] as Material[]) m.dispose();
    }
    this.parts.clear();
  }

  private buildFloor(): void {
    if (!this.solved) return;
    for (const old of [this.grid, this.dims]) {
      if (!old) continue;
      this.scene.remove(old);
      old.geometry.dispose();
      (old.material as Material).dispose();
    }
    const { bounds, size } = this.solved;
    const span = Math.max(size[0], size[1], 1) * 2.6;
    const tone = this.mode === 'hologram' ? this.colors.glow : this.colors.line;
    this.grid = new GridHelper(span, 24, tone, tone);
    const gm = this.grid.material as LineBasicMaterial;
    gm.transparent = true;
    gm.opacity = this.mode === 'hologram' ? 0.22 : 0.2;
    gm.depthWrite = false;
    this.grid.position.set(this.center.x, bounds.min[2], -this.center.y);
    this.grid.visible = this.mode !== 'blueprint';
    this.scene.add(this.grid);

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
    this.dims = new LineSegments(g, new LineBasicMaterial({ color: this.colors.ink, transparent: true, opacity: 0.7 }));
    this.dims.rotation.x = -Math.PI / 2;
    this.dims.visible = this.mode === 'blueprint';
    this.scene.add(this.dims);
  }

  /** Where the three size labels sit, in the design's axes (the ends of the measure lines' middles). */
  dimensionAnchors(): { width: Vec3; depth: Vec3; height: Vec3 } | null {
    if (!this.solved) return null;
    const { min, max } = this.solved.bounds;
    const size = this.solved.size;
    const pad = Math.max(size[0], size[1], size[2]) * 0.12;
    return {
      width: [(min[0] + max[0]) / 2, min[1] - pad, min[2]],
      depth: [max[0] + pad, (min[1] + max[1]) / 2, min[2]],
      height: [max[0] + pad, min[1] - pad, (min[2] + max[2]) / 2]
    };
  }

  // ---- look -------------------------------------------------------------------------------------------------

  setColors(colors: StageColors): void {
    this.colors = this.readColors(colors);
    this.buildFloor();
    this.applyMode();
  }

  setMode(mode: ViewMode): void {
    if (mode === this.mode) return;
    const wasFlat = this.mode === 'blueprint';
    this.mode = mode;
    if (wasFlat !== (mode === 'blueprint')) this.swapCamera(mode === 'blueprint');
    this.buildFloor();
    this.applyMode();
  }

  private swapCamera(flat: boolean): void {
    const from = this.camera;
    const to = flat ? this.ortho : this.persp;
    to.position.copy(from.position);
    to.quaternion.copy(from.quaternion);
    this.camera = to;
    this.controls.object = to;
    // The flat camera cannot zoom to a point under the pointer.
    this.controls.zoomToCursor = !flat;
    if (flat) {
      const box = this.boxOf();
      const dir = from.position.clone().sub(this.controls.target).normalize();
      if (!box.isEmpty()) this.orthoHalf = this.fit(box, dir, box.getCenter(new Vector3())).half;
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

  private applyMode(): void {
    const holo = this.mode === 'hologram';
    this.renderer.setClearColor(holo ? this.colors.stage : 0x000000, holo ? 1 : 0);
    this.lights.visible = this.mode === 'solid';
    if (this.grid) this.grid.visible = this.mode !== 'blueprint';
    if (this.dims) this.dims.visible = this.mode === 'blueprint';
    for (const v of this.parts.values()) {
      const face = this.mode === 'hologram' ? v.holo : this.mode === 'solid' ? v.solid : v.flat;
      for (const m of v.meshes) m.material = face;
    }
    this.refresh();
  }

  /** Every part's colours for the current look, pick and hover. */
  private refresh(): void {
    const { glow, mark, ink, paper } = this.colors;
    for (const v of this.parts.values()) {
      const picked = v.id === this.selected;
      const hover = v.id === this.hovered && !picked;
      const dim = this.selected !== null && !picked;
      const visible = !this.hidden.has(v.id);
      for (const c of v.copies) c.group.visible = visible;
      if (this.mode === 'hologram') {
        (v.holo.uniforms.uColor.value as Color).copy(picked ? mark : glow).lerp(v.color, picked ? 0 : 0.2);
        v.holo.uniforms.uBoost.value = picked ? 0.34 : hover ? 0.16 : dim ? -0.03 : 0;
        v.line.color.copy(picked ? mark : glow);
        v.line.opacity = picked ? 1 : dim ? 0.3 : 0.85;
      } else if (this.mode === 'solid') {
        v.solid.emissive.copy(picked || hover ? mark : v.color);
        v.solid.emissiveIntensity = picked ? 0.5 : hover ? 0.22 : 0;
        v.line.color.copy(picked ? mark : ink);
        v.line.opacity = picked ? 1 : 0.3;
      } else if (this.mode === 'xray') {
        v.flat.color.copy(picked ? mark : v.color);
        v.flat.transparent = true;
        v.flat.depthWrite = false;
        v.flat.opacity = picked ? 0.5 : hover ? 0.3 : 0.12;
        v.line.color.copy(picked ? mark : ink);
        v.line.opacity = picked ? 1 : dim ? 0.35 : 0.75;
      } else {
        v.flat.color.copy(paper);
        v.flat.transparent = false;
        v.flat.depthWrite = true;
        v.flat.opacity = 1;
        v.line.color.copy(picked ? mark : ink);
        v.line.opacity = picked ? 1 : dim ? 0.45 : 0.9;
      }
      v.flat.needsUpdate = true;
    }
    this.dirty = true;
  }

  setSelected(id: string | null): void {
    this.selected = id && this.parts.has(id) ? id : null;
    this.refresh();
  }

  setHidden(ids: ReadonlySet<string>): void {
    this.hidden = new Set(ids);
    this.refresh();
  }

  setExplode(amount: number): void {
    this.explode = Math.min(1, Math.max(0, amount));
    this.applyExplode();
    this.dirty = true;
  }

  private applyExplode(): void {
    for (const v of this.parts.values()) {
      for (const c of v.copies) {
        c.group.matrix.copy(c.base);
        const e = c.group.matrix.elements;
        e[12] += c.apart.x * this.explode;
        e[13] += c.apart.y * this.explode;
        e[14] += c.apart.z * this.explode;
        c.group.matrixWorldNeedsUpdate = true;
      }
    }
  }

  setMotion(on: boolean): void {
    this.motion = on;
    if (!on) {
      this.controls.autoRotate = false;
      this.pulseUntil = 0;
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

  // ---- camera -----------------------------------------------------------------------------------------------

  resize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(this.width, this.height, false);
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
   * How a box sits in the view from a direction (`dir` points from the box towards the eye): how far back the
   * eye must be for every corner to fit, and half the height a flat camera needs to hold it.
   */
  private fit(box: Box3, dir: Vector3, target: Vector3): { distance: number; half: number } {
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
    for (const x of [box.min.x, box.max.x]) {
      for (const y of [box.min.y, box.max.y]) {
        for (const z of [box.min.z, box.max.z]) {
          rel.set(x, y, z).sub(target);
          const across = Math.abs(rel.dot(right));
          const along = Math.abs(rel.dot(up));
          const near = rel.dot(dir);
          distance = Math.max(distance, across / tanH + near, along / tanV + near);
          half = Math.max(half, along, across / aspect);
        }
      }
    }
    return { distance: distance * MARGIN, half: half * MARGIN };
  }

  private flyTo(position: Vector3, target: Vector3, animate: boolean): void {
    if (animate && this.motion) {
      this.fly = { from: this.camera.position.clone(), to: position, fromTarget: this.controls.target.clone(), toTarget: target, start: performance.now() };
    } else {
      this.fly = null;
      this.camera.position.copy(position);
      this.controls.target.copy(target);
      this.controls.update();
    }
    this.dirty = true;
  }

  /** Bring the whole design, or some parts, into view without changing the direction of view. */
  frame(ids?: readonly string[], animate = true): void {
    const box = this.boxOf(ids?.length ? ids : undefined);
    if (box.isEmpty()) return;
    const target = box.getCenter(new Vector3());
    // A single small part is shown with room around it, so the eye still sees where it sits.
    if (ids?.length) box.expandByScalar(Math.max(box.getSize(new Vector3()).length() * 0.6, this.radius * 0.08));
    const dir = this.camera.position.clone().sub(this.controls.target);
    if (dir.lengthSq() < 1e-6) toScreen(dir.set(...PRESET.iso));
    dir.normalize();
    const { distance, half } = this.fit(box, dir, target);
    if (this.camera === this.ortho) {
      this.orthoHalf = half;
      this.fitOrtho();
    }
    this.flyTo(target.clone().add(dir.multiplyScalar(distance)), target, animate);
  }

  setView(preset: ViewPreset, animate = true): void {
    const box = this.boxOf();
    if (box.isEmpty()) return;
    const target = box.getCenter(new Vector3());
    const dir = toScreen(new Vector3(...PRESET[preset])).normalize();
    const { distance, half } = this.fit(box, dir, target);
    this.orthoHalf = half;
    if (this.camera === this.ortho) this.fitOrtho();
    this.flyTo(target.clone().add(dir.multiplyScalar(distance)), target, animate);
  }

  // ---- pointer ----------------------------------------------------------------------------------------------

  private pick(clientX: number, clientY: number): string | null {
    const rect = this.canvas.getBoundingClientRect();
    const at = new Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(at, this.camera);
    const meshes: Object3D[] = [];
    for (const v of this.parts.values()) if (!this.hidden.has(v.id)) meshes.push(...v.meshes);
    const hit = this.raycaster.intersectObjects(meshes, false)[0];
    return (hit?.object.userData.part as string | undefined) ?? null;
  }

  private onPointerDown = (e: PointerEvent): void => {
    this.down = { x: e.clientX, y: e.clientY };
  };

  private onPointerUp = (e: PointerEvent): void => {
    const start = this.down;
    this.down = null;
    if (!start || Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) return;
    this.events.onUse();
    this.events.onSelect(this.pick(e.clientX, e.clientY));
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

  private setHover(id: string | null): void {
    if (id === this.hovered) return;
    this.hovered = id;
    this.canvas.style.cursor = id ? 'pointer' : '';
    this.refresh();
    this.events.onHover(id);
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
    if (!v || !c || this.hidden.has(id)) return null;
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

  private tick = (now: number): void => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.tick);
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (this.fly) {
      const t = Math.min(1, (now - this.fly.start) / FLY_MS);
      const ease = 1 - (1 - t) ** 3;
      this.camera.position.lerpVectors(this.fly.from, this.fly.to, ease);
      this.controls.target.lerpVectors(this.fly.fromTarget, this.fly.toTarget, ease);
      if (t >= 1) this.fly = null;
      this.dirty = true;
    }
    const moved = this.controls.update(dt);
    if (this.hoverAt && !this.down) {
      this.setHover(this.pick(this.hoverAt.x, this.hoverAt.y));
      this.hoverAt = null;
    }
    const pulse = now < this.pulseUntil;
    const animated = this.motion && (this.mode === 'hologram' || pulse);
    if (animated) this.uTime.value += dt;
    if (pulse) this.applyPulse(now);
    else if (this.pulsing) {
      this.pulsing = false;
      this.refresh();
    }
    if (!moved && !animated && !this.dirty) return;
    this.dirty = false;
    this.renderer.render(this.scene, this.camera);
    this.events.onFrame();
  };

  /** Parts this version changed breathe for a moment, so the eye finds what the AI just did. */
  private applyPulse(now: number): void {
    const wave = 0.5 + 0.5 * Math.sin((now / 1000) * 7);
    for (const v of this.parts.values()) {
      if (!v.changed || v.id === this.selected) continue;
      if (this.mode === 'hologram') v.holo.uniforms.uBoost.value = 0.08 + wave * 0.3;
      else if (this.mode === 'solid') {
        v.solid.emissive.copy(this.colors.glow);
        v.solid.emissiveIntensity = wave * 0.55;
      } else v.line.color.copy(this.colors.ink).lerp(this.colors.mark, wave);
    }
  }

  // ---- files ------------------------------------------------------------------------------------------------

  /** The shown parts as one group of plain meshes, each copy baked into place, in the design's axes (Z up, mm). */
  private baked(): Group {
    const group = new Group();
    for (const v of this.parts.values()) {
      if (this.hidden.has(v.id)) continue;
      const material = new MeshStandardMaterial({ color: v.color, metalness: v.solid.metalness, roughness: v.solid.roughness, opacity: v.solid.opacity, transparent: v.solid.transparent });
      material.name = materialOf(v.part).label;
      for (const c of v.copies) {
        const g = v.geometry.clone().applyMatrix4(c.base);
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
    this.renderer.render(this.scene, this.camera);
    return this.canvas.toDataURL('image/png');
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
    this.clearParts();
    for (const old of [this.grid, this.dims]) {
      if (!old) continue;
      old.geometry.dispose();
      (old.material as Material).dispose();
    }
    this.controls.dispose();
    this.scene.environment?.dispose();
    this.pmrem.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
