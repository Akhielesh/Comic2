// The pose figure (VIS-4; docs/features/direct.md § Show it with a drawing). Pure.
//
// A 13-joint stick figure in its own square ("figure space": x right, y down, 0..1), drawn centred in the panel with
// the panel's shorter side, so it never stretches when a panel is wide or tall. A pose is shown, not placed: where the
// person stands is the Where stage's job; the figure says only how they stand and which way they face.
//
//   0 head · 1 neck · 2 right shoulder · 3 right elbow · 4 right hand · 5 left shoulder · 6 left elbow · 7 left hand
//   8 hips · 9 right knee · 10 right foot · 11 left knee · 12 left foot
//
// "Right" is the character's own right: facing us, their right arm is on the reader's left. Facing is as the reader
// sees it (front: facing us; left / right: turned to the reader's left / right; back: back to us).
//
// One source for the client's figure and the server's POSE GUIDE image: poseShapes (the strokes) → poseSvg (black on
// white, no text). The 16 presets are the vocabulary's POSES (vocab.ts), built by forward kinematics from bone angles,
// so every preset has the same bone lengths. moveJoint keeps those lengths: a hand or foot is placed by two-bone IK
// from its shoulder or hip, an elbow, knee or shoulder turns its limb about its root, the neck leans the body, the head
// turns about the neck, the hips move the whole figure. poseWords describes a pose in at most 12 plain words.

import { POSE_JOINT_COUNT, type PoseFacing, type PoseGuide } from '../../doc.js';
import { PRO_PAGE_LIMITS } from '../../limits.js';
import { POSES, type PoseId } from '../vocab.js';

export interface Pt {
  x: number;
  y: number;
}

export const J = {
  head: 0,
  neck: 1,
  rShoulder: 2,
  rElbow: 3,
  rHand: 4,
  lShoulder: 5,
  lElbow: 6,
  lHand: 7,
  hips: 8,
  rKnee: 9,
  rFoot: 10,
  lKnee: 11,
  lFoot: 12
} as const;
export type JointIndex = (typeof J)[keyof typeof J];

/** The joints' names, in order (keyboard and screen-reader words). */
export const JOINT_NAMES: readonly string[] = ['Head', 'Neck', 'Right shoulder', 'Right elbow', 'Right hand', 'Left shoulder', 'Left elbow', 'Left hand', 'Hips', 'Right knee', 'Right foot', 'Left knee', 'Left foot'];

/** The bones, parent → child. */
export const BONES: readonly (readonly [number, number])[] = [
  [J.neck, J.head],
  [J.neck, J.rShoulder],
  [J.rShoulder, J.rElbow],
  [J.rElbow, J.rHand],
  [J.neck, J.lShoulder],
  [J.lShoulder, J.lElbow],
  [J.lElbow, J.lHand],
  [J.hips, J.neck],
  [J.hips, J.rKnee],
  [J.rKnee, J.rFoot],
  [J.hips, J.lKnee],
  [J.lKnee, J.lFoot]
];

/** Bone lengths at scale 1 (figure space): the figure stands about 0.84 tall. */
export const LENGTHS = { neckHead: 0.085, shoulder: 0.075, upper: 0.15, fore: 0.14, torso: 0.27, thigh: 0.2, shin: 0.2 } as const;
/** The head's radius as drawn, against the torso. */
export const HEAD_R = 0.055;

const lengthOf = (a: number, b: number): number => {
  const key = (x: number, y: number) => (a === x && b === y) || (a === y && b === x);
  if (key(J.neck, J.head)) return LENGTHS.neckHead;
  if (key(J.neck, J.rShoulder) || key(J.neck, J.lShoulder)) return LENGTHS.shoulder;
  if (key(J.rShoulder, J.rElbow) || key(J.lShoulder, J.lElbow)) return LENGTHS.upper;
  if (key(J.rElbow, J.rHand) || key(J.lElbow, J.lHand)) return LENGTHS.fore;
  if (key(J.hips, J.neck)) return LENGTHS.torso;
  if (key(J.hips, J.rKnee) || key(J.hips, J.lKnee)) return LENGTHS.thigh;
  return LENGTHS.shin;
};
/** Every bone's length at scale 1, in BONES order. */
export const CANONICAL_LENGTHS: readonly number[] = BONES.map(([a, b]) => lengthOf(a, b));

// ── Geometry ─────────────────────────────────────────────────────────────────

const RAD = Math.PI / 180;
/** A unit direction for an angle in degrees: 0 points down, 90 to the reader's right, 180 up, -90 to the left. */
export const dir = (deg: number): Pt => ({ x: Math.sin(deg * RAD), y: Math.cos(deg * RAD) });
/** The angle (degrees, the same convention) of the vector a → b. */
export const angleOf = (a: Pt, b: Pt): number => Math.atan2(b.x - a.x, b.y - a.y) / RAD;
export const dist = (a: Pt, b: Pt): number => Math.hypot(b.x - a.x, b.y - a.y);
const add = (a: Pt, b: Pt, k = 1): Pt => ({ x: a.x + b.x * k, y: a.y + b.y * k });
const rotateAbout = (p: Pt, c: Pt, deg: number): Pt => {
  // Rotate by `deg` in the angle convention above (positive turns "down" toward "right").
  const r = -deg * RAD;
  const dx = p.x - c.x;
  const dy = p.y - c.y;
  return { x: c.x + dx * Math.cos(r) - dy * Math.sin(r), y: c.y + dx * Math.sin(r) + dy * Math.cos(r) };
};
/** Smallest signed difference b − a in degrees (−180..180]. */
const turn = (a: number, b: number): number => {
  let d = (b - a) % 360;
  if (d <= -180) d += 360;
  if (d > 180) d -= 360;
  return d;
};

/** The figure as points (figure space) and its facing: what the client edits; PoseGuide is its stored form. */
export interface Figure {
  pts: Pt[];
  facing: PoseFacing;
}

/** The figure's scale (its torso against the canonical torso). */
export const scaleOf = (f: Figure): number => Math.max(0.2, dist(f.pts[J.hips], f.pts[J.neck]) / LENGTHS.torso);

// ── Presets (forward kinematics) ─────────────────────────────────────────────

/** A pose as bone angles (absolute, degrees, the `dir` convention) and where the hips sit. */
interface PoseAngles {
  torso: number;
  head: number;
  rUpper: number;
  rFore: number;
  lUpper: number;
  lFore: number;
  rThigh: number;
  rShin: number;
  lThigh: number;
  lShin: number;
  facing: PoseFacing;
}

const STAND: PoseAngles = { torso: 180, head: 180, rUpper: -12, rFore: -6, lUpper: 12, lFore: 6, rThigh: -6, rShin: -3, lThigh: 6, lShin: 3, facing: 'front' };

/** The 16 presets (the vocabulary's POSES), as angles. A turned figure (left / right) walks and reaches that way. */
const PRESET_ANGLES: Record<PoseId, PoseAngles> = {
  stand: STAND,
  walk: { torso: 183, head: 182, rUpper: 28, rFore: 45, lUpper: -26, lFore: -14, rThigh: 24, rShin: 6, lThigh: -20, lShin: -38, facing: 'right' },
  run: { torso: 195, head: 188, rUpper: 55, rFore: 115, lUpper: -55, lFore: -10, rThigh: 70, rShin: -5, lThigh: -35, lShin: -105, facing: 'right' },
  jump: { torso: 180, head: 180, rUpper: -150, rFore: -165, lUpper: 150, lFore: 165, rThigh: -40, rShin: 15, lThigh: 40, lShin: -15, facing: 'front' },
  sit: { torso: 176, head: 182, rUpper: 15, rFore: 70, lUpper: 10, lFore: 65, rThigh: 90, rShin: 2, lThigh: 86, lShin: 6, facing: 'right' },
  kneel: { torso: 180, head: 182, rUpper: 10, rFore: 40, lUpper: -8, lFore: 20, rThigh: 88, rShin: 0, lThigh: 8, lShin: -90, facing: 'right' },
  lie: { torso: 90, head: 92, rUpper: 30, rFore: 60, lUpper: 0, lFore: 10, rThigh: -88, rShin: -90, lThigh: -84, lShin: -92, facing: 'front' },
  wave: { torso: 180, head: 180, rUpper: -12, rFore: -6, lUpper: 125, lFore: 172, rThigh: -6, rShin: -3, lThigh: 6, lShin: 3, facing: 'front' },
  point: { torso: 181, head: 182, rUpper: 90, rFore: 90, lUpper: -10, lFore: -4, rThigh: 8, rShin: 3, lThigh: -8, lShin: -3, facing: 'right' },
  reach: { torso: 168, head: 172, rUpper: 130, rFore: 130, lUpper: 105, lFore: 115, rThigh: 10, rShin: 4, lThigh: -18, lShin: -10, facing: 'right' },
  hug: { torso: 180, head: 180, rUpper: -55, rFore: 50, lUpper: 55, lFore: -50, rThigh: -6, rShin: -3, lThigh: 6, lShin: 3, facing: 'front' },
  carry: { torso: 180, head: 180, rUpper: -18, rFore: 75, lUpper: 18, lFore: -75, rThigh: -8, rShin: -3, lThigh: 8, lShin: 3, facing: 'front' },
  hide: { torso: 160, head: 165, rUpper: -150, rFore: -30, lUpper: -135, lFore: -20, rThigh: -125, rShin: 5, lThigh: -115, lShin: 10, facing: 'left' },
  fall: { torso: 150, head: 140, rUpper: -140, rFore: -105, lUpper: 160, lFore: 120, rThigh: 30, rShin: 65, lThigh: -20, lShin: 25, facing: 'front' },
  fly: { torso: 105, head: 120, rUpper: 105, rFore: 100, lUpper: -60, lFore: -70, rThigh: -78, rShin: -82, lThigh: -72, lShin: -78, facing: 'right' },
  fight: { torso: 177, head: 180, rUpper: 40, rFore: 160, lUpper: 25, lFore: 150, rThigh: 25, rShin: 6, lThigh: -25, lShin: -6, facing: 'right' }
};

/** The figure for a set of angles, centred in its square (shrunk to fit inside 0.06..0.94 when it is too big). */
const figureOf = (a: PoseAngles): Figure => {
  const pts: Pt[] = new Array(POSE_JOINT_COUNT);
  const hips: Pt = { x: 0, y: 0 };
  pts[J.hips] = hips;
  pts[J.neck] = add(hips, dir(a.torso), LENGTHS.torso);
  pts[J.head] = add(pts[J.neck], dir(a.head), LENGTHS.neckHead);
  // Shoulders sit across the torso: the character's right is to the reader's left when facing us (and to the right
  // with their back to us); a turned figure shows its shoulders nearly edge-on.
  const across = a.facing === 'back' ? 1 : -1;
  const span = a.facing === 'left' || a.facing === 'right' ? 0.35 : 1;
  const side = dir(a.torso + 90 * across);
  const sideAway = { x: -side.x, y: -side.y };
  const shoulder = LENGTHS.shoulder;
  // The shoulder bone's length stays LENGTHS.shoulder; a turned figure tips it toward the torso line instead.
  const tip = Math.acos(Math.min(1, span)) / RAD;
  pts[J.rShoulder] = add(pts[J.neck], dir(angleOf({ x: 0, y: 0 }, side) - tip * across), shoulder);
  pts[J.lShoulder] = add(pts[J.neck], dir(angleOf({ x: 0, y: 0 }, sideAway) + tip * across), shoulder);
  pts[J.rElbow] = add(pts[J.rShoulder], dir(a.rUpper), LENGTHS.upper);
  pts[J.rHand] = add(pts[J.rElbow], dir(a.rFore), LENGTHS.fore);
  pts[J.lElbow] = add(pts[J.lShoulder], dir(a.lUpper), LENGTHS.upper);
  pts[J.lHand] = add(pts[J.lElbow], dir(a.lFore), LENGTHS.fore);
  pts[J.rKnee] = add(hips, dir(a.rThigh), LENGTHS.thigh);
  pts[J.rFoot] = add(pts[J.rKnee], dir(a.rShin), LENGTHS.shin);
  pts[J.lKnee] = add(hips, dir(a.lThigh), LENGTHS.thigh);
  pts[J.lFoot] = add(pts[J.lKnee], dir(a.lShin), LENGTHS.shin);
  return fitFigure({ pts, facing: a.facing });
};

/** The figure's box, counting the head's circle. */
export const figureBounds = (f: Figure): { x: number; y: number; w: number; h: number } => {
  const r = HEAD_R * scaleOf(f);
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  f.pts.forEach((p, i) => {
    const pad = i === J.head ? r : 0;
    x0 = Math.min(x0, p.x - pad);
    y0 = Math.min(y0, p.y - pad);
    x1 = Math.max(x1, p.x + pad);
    y1 = Math.max(y1, p.y + pad);
  });
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
};

const FIT_LO = 0.06;
const FIT_HI = 0.94;
/** Centre a figure in its square, shrinking it (all bones alike) when it would not fit inside the margins. */
export const fitFigure = (f: Figure): Figure => {
  const b = figureBounds(f);
  const room = FIT_HI - FIT_LO;
  const k = Math.min(1, room / Math.max(1e-6, b.w), room / Math.max(1e-6, b.h));
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  return { facing: f.facing, pts: f.pts.map((p) => ({ x: 0.5 + (p.x - cx) * k, y: 0.5 + (p.y - cy) * k })) };
};

/** The figure for a preset (the vocabulary's POSES ids). */
export const presetFigure = (id: PoseId): Figure => figureOf(PRESET_ANGLES[id] ?? STAND);
export const PRESET_IDS: readonly PoseId[] = POSES.map((p) => p.id);
/** The presets a young creator's figure offers (big cards; no IK, no twist). */
export const KID_PRESET_IDS: readonly PoseId[] = ['run', 'jump', 'wave', 'hug', 'sit', 'fly'];

// ── Stored form ──────────────────────────────────────────────────────────────

const q = (n: number): number => Math.max(0, Math.min(1000, Math.round((Number.isFinite(n) ? n : 0.5) * 1000)));

/** A figure as stored: ints 0..1000 (clamped to the square). */
export const packFigure = (f: Figure): PoseGuide => ({ v: 1, j: f.pts.flatMap((p) => [q(p.x), q(p.y)]), facing: f.facing });

/** A stored figure back as points (null for a guide that is a drawing, or malformed joints). */
export const unpackFigure = (g: Pick<PoseGuide, 'j' | 'facing'> | undefined): Figure | null => {
  if (!g?.j || g.j.length !== POSE_JOINT_COUNT * 2) return null;
  const pts: Pt[] = [];
  for (let i = 0; i < POSE_JOINT_COUNT; i += 1) pts.push({ x: g.j[i * 2] / 1000, y: g.j[i * 2 + 1] / 1000 });
  return relength({ pts, facing: g.facing ?? 'front' });
};

/**
 * The figure with its bones at their canonical lengths (times its scale), every angle kept: rounding to stored ints
 * never lets a limb grow or shrink over many edits. Forward kinematics from the hips.
 */
export const relength = (f: Figure): Figure => {
  const s = scaleOf(f);
  const out = f.pts.map((p) => ({ ...p }));
  const place = (parent: number, child: number, len: number) => {
    const a = angleOf(f.pts[parent], f.pts[child]);
    out[child] = add(out[parent], dir(a), len * s);
  };
  // Children follow their parents: chains rebuilt from the hips outward.
  const reach = (parent: number, child: number, len: number) => {
    const before = f.pts[child];
    place(parent, child, len);
    return { dx: out[child].x - before.x, dy: out[child].y - before.y };
  };
  reach(J.hips, J.neck, LENGTHS.torso);
  place(J.neck, J.head, LENGTHS.neckHead);
  for (const [sh, el, ha] of [
    [J.rShoulder, J.rElbow, J.rHand],
    [J.lShoulder, J.lElbow, J.lHand]
  ] as const) {
    place(J.neck, sh, LENGTHS.shoulder);
    place(sh, el, LENGTHS.upper);
    place(el, ha, LENGTHS.fore);
  }
  for (const [kn, ft] of [
    [J.rKnee, J.rFoot],
    [J.lKnee, J.lFoot]
  ] as const) {
    place(J.hips, kn, LENGTHS.thigh);
    place(kn, ft, LENGTHS.shin);
  }
  return { facing: f.facing, pts: out };
};

/** Each bone's length now, in BONES order. */
export const boneLengths = (f: Figure): number[] => BONES.map(([a, b]) => dist(f.pts[a], f.pts[b]));

// ── Two-bone IK and edits ────────────────────────────────────────────────────

/**
 * The middle joint that puts the end of a two-bone chain (lengths l1, l2) at `target`, bending to the same side as
 * `bendHint` (the current middle joint). The target is pulled into reach when it is too far or too near.
 */
export const solveTwoBone = (root: Pt, target: Pt, l1: number, l2: number, bendHint: Pt): { mid: Pt; end: Pt } => {
  const dx = target.x - root.x;
  const dy = target.y - root.y;
  const d0 = Math.hypot(dx, dy);
  const max = (l1 + l2) * 0.9995;
  const min = Math.abs(l1 - l2) + 1e-4;
  const d = Math.min(max, Math.max(min, d0));
  const ux = d0 > 1e-9 ? dx / d0 : 0;
  const uy = d0 > 1e-9 ? dy / d0 : 1;
  const end = { x: root.x + ux * d, y: root.y + uy * d };
  // Law of cosines: the middle joint's distance along the line, and off it.
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const cross = ux * (bendHint.y - root.y) - uy * (bendHint.x - root.x);
  const sign = cross >= 0 ? 1 : -1;
  const mid = { x: root.x + ux * a - uy * h * sign, y: root.y + uy * a + ux * h * sign };
  return { mid, end };
};

const ARM_R = [J.rShoulder, J.rElbow, J.rHand] as const;
const ARM_L = [J.lShoulder, J.lElbow, J.lHand] as const;
const LEG_R = [J.hips, J.rKnee, J.rFoot] as const;
const LEG_L = [J.hips, J.lKnee, J.lFoot] as const;
const UPPER_BODY = [J.neck, J.head, ...ARM_R, ...ARM_L];

const clampPt = (p: Pt): Pt => ({ x: Math.min(1, Math.max(0, p.x)), y: Math.min(1, Math.max(0, p.y)) });

/**
 * Move one joint toward `to` (figure space), keeping every bone's length: a hand or foot by two-bone IK, an elbow or
 * knee turning its limb about the shoulder or hip, a shoulder turning its arm about the neck, the neck leaning the upper
 * body about the hips, the head turning about the neck, the hips moving the whole figure (kept inside its square).
 */
export function moveJoint(f: Figure, joint: number, to: Pt): Figure {
  const target = clampPt(to);
  const pts = f.pts.map((p) => ({ ...p }));
  const turnChain = (pivot: number, lead: number, chain: readonly number[]) => {
    const d = turn(angleOf(pts[pivot], pts[lead]), angleOf(pts[pivot], target));
    for (const i of chain) pts[i] = rotateAbout(pts[i], pts[pivot], d);
  };
  switch (joint) {
    case J.rHand:
    case J.lHand:
    case J.rFoot:
    case J.lFoot: {
      const [root, mid, end] = joint === J.rHand ? ARM_R : joint === J.lHand ? ARM_L : joint === J.rFoot ? LEG_R : LEG_L;
      const s = solveTwoBone(pts[root], target, dist(pts[root], pts[mid]), dist(pts[mid], pts[end]), pts[mid]);
      pts[mid] = s.mid;
      pts[end] = s.end;
      break;
    }
    case J.rElbow:
      turnChain(J.rShoulder, J.rElbow, [J.rElbow, J.rHand]);
      break;
    case J.lElbow:
      turnChain(J.lShoulder, J.lElbow, [J.lElbow, J.lHand]);
      break;
    case J.rKnee:
      turnChain(J.hips, J.rKnee, [J.rKnee, J.rFoot]);
      break;
    case J.lKnee:
      turnChain(J.hips, J.lKnee, [J.lKnee, J.lFoot]);
      break;
    case J.rShoulder:
      turnChain(J.neck, J.rShoulder, ARM_R);
      break;
    case J.lShoulder:
      turnChain(J.neck, J.lShoulder, ARM_L);
      break;
    case J.neck:
      turnChain(J.hips, J.neck, UPPER_BODY);
      break;
    case J.head:
      turnChain(J.neck, J.head, [J.head]);
      break;
    case J.hips: {
      const b = figureBounds({ pts, facing: f.facing });
      const dx = Math.min(1 - (b.x + b.w), Math.max(-b.x, target.x - pts[J.hips].x));
      const dy = Math.min(1 - (b.y + b.h), Math.max(-b.y, target.y - pts[J.hips].y));
      for (let i = 0; i < pts.length; i += 1) pts[i] = { x: pts[i].x + dx, y: pts[i].y + dy };
      break;
    }
    default:
      return f;
  }
  return { facing: f.facing, pts };
}

/** Turn the whole figure about its hips by `deg` (two fingers twisting). */
export const twistFigure = (f: Figure, deg: number): Figure => ({ facing: f.facing, pts: f.pts.map((p) => rotateAbout(p, f.pts[J.hips], deg)) });

const SWAP: readonly number[] = [J.head, J.neck, J.lShoulder, J.lElbow, J.lHand, J.rShoulder, J.rElbow, J.rHand, J.hips, J.lKnee, J.lFoot, J.rKnee, J.rFoot];

/**
 * The mirror image: every joint mirrored about the hips, the sides relabelled so the raised arm that was the right one
 * is now the left (a mirror shows the other hand), and a turned figure turns the other way. Twice is the same figure.
 */
export const flipFigure = (f: Figure): Figure => {
  const cx = f.pts[J.hips].x;
  const mirrored = f.pts.map((p) => ({ x: 2 * cx - p.x, y: p.y }));
  return { facing: f.facing === 'left' ? 'right' : f.facing === 'right' ? 'left' : f.facing, pts: SWAP.map((from) => ({ ...mirrored[from] })) };
};

/**
 * Turn the figure to face another way. Nothing moves on the page: between front and back the sides change name (with
 * its back to us, the arm on the reader's left is the character's left).
 */
export const faceFigure = (f: Figure, facing: PoseFacing): Figure => {
  if (facing === f.facing) return f;
  const frontish = (x: PoseFacing) => x === 'front' || x === 'left' || x === 'right';
  const swap = frontish(f.facing) !== frontish(facing);
  return { facing, pts: swap ? SWAP.map((from) => ({ ...f.pts[from] })) : f.pts.map((p) => ({ ...p })) };
};

// ── Limbs: Raise, Lower, Bend (the buttons beside the figure) ───────────────

export type Limb = 'rArm' | 'lArm' | 'rLeg' | 'lLeg';
export const LIMBS: readonly Limb[] = ['rArm', 'lArm', 'rLeg', 'lLeg'];
export const LIMB_NAMES: Record<Limb, string> = { rArm: 'Right arm', lArm: 'Left arm', rLeg: 'Right leg', lLeg: 'Left leg' };
const CHAIN: Record<Limb, readonly [number, number, number]> = { rArm: ARM_R, lArm: ARM_L, rLeg: LEG_R, lLeg: LEG_L };
/** The joint a limb's end is (the one its words describe). */
export const LIMB_END: Record<Limb, number> = { rArm: J.rHand, lArm: J.lHand, rLeg: J.rFoot, lLeg: J.lFoot };
const STEP = 20;

/** Raise (+1) or lower (−1) a limb: its whole chain turns about the shoulder or hip, whichever way lifts its end. */
export function liftLimb(f: Figure, limb: Limb, way: 1 | -1): Figure {
  const [root, mid, end] = CHAIN[limb];
  const pts = f.pts.map((p) => ({ ...p }));
  const tryTurn = (deg: number) => [mid, end].map((i) => rotateAbout(pts[i], pts[root], deg));
  const a = tryTurn(STEP);
  const b = tryTurn(-STEP);
  // Raising moves the end up (smaller y); lowering down. A tie (a limb straight up or down) goes outward.
  const score = (moved: Pt[]) => moved[1].y * -way;
  let pick = score(a) > score(b) + 1e-9 ? a : score(b) > score(a) + 1e-9 ? b : (pts[end].x < pts[root].x ? (a[1].x < b[1].x ? a : b) : (a[1].x > b[1].x ? a : b));
  // Never past straight up or straight down.
  if ((way === 1 && pts[end].y <= pts[root].y - dist(pts[root], pts[end]) * 0.999) || (way === -1 && pts[end].y >= pts[root].y + dist(pts[root], pts[end]) * 0.999)) pick = [pts[mid], pts[end]];
  pts[mid] = pick[0];
  pts[end] = pick[1];
  return { facing: f.facing, pts };
}

/** The bend at a limb's elbow or knee (180 = straight). */
export const bendOf = (f: Figure, limb: Limb): number => {
  const [root, mid, end] = CHAIN[limb];
  return Math.abs(turn(angleOf(f.pts[mid], f.pts[root]), angleOf(f.pts[mid], f.pts[end])));
};

/** Bend a limb 30° more at its elbow or knee; one that is bent all the way straightens again. */
export function bendLimb(f: Figure, limb: Limb): Figure {
  const [root, mid, end] = CHAIN[limb];
  const pts = f.pts.map((p) => ({ ...p }));
  const now = bendOf(f, limb);
  const straighten = now <= 50;
  const by = straighten ? 180 - now : 30;
  const a = rotateAbout(pts[end], pts[mid], by);
  const b = rotateAbout(pts[end], pts[mid], -by);
  const bendWith = (p: Pt) => bendOf({ facing: f.facing, pts: pts.map((x, i) => (i === end ? p : x)) }, limb);
  const ba = bendWith(a);
  const bb = bendWith(b);
  // Bending goes the way that bends it more (a straight limb: the end rises); straightening the way that opens it.
  const pick = Math.abs(ba - bb) < 1e-6 ? (a.y <= b.y ? a : b) : straighten ? (ba > bb ? a : b) : ba < bb ? a : b;
  pts[end] = pick;
  return { facing: f.facing, pts };
}

// ── Words ────────────────────────────────────────────────────────────────────

const FACING_WORDS: Record<PoseFacing, string> = { front: 'facing us', left: 'facing left', right: 'facing right', back: 'back to us' };
export const facingWords = (facing: PoseFacing): string => FACING_WORDS[facing];

/** One limb in words ("raised high", "bent", "kicking up"); '' for a limb hanging or standing as it rests. */
export const limbState = (f: Figure, limb: Limb): string => {
  // Read in the body's own frame (the spine upright): a lying figure's legs are straight, not "kicked up".
  const lean = turn(180, angleOf(f.pts[J.hips], f.pts[J.neck]));
  const p = f.pts.map((pt) => rotateAbout(pt, f.pts[J.hips], -lean));
  const s = scaleOf(f);
  const [root, , end] = CHAIN[limb];
  if (limb === 'rArm' || limb === 'lArm') {
    const hand = p[end];
    if (hand.y < p[J.head].y - 0.02 * s) return 'raised high';
    if (hand.y < p[root].y - 0.02 * s) return 'raised';
    if (Math.abs(hand.x - p[root].x) > 0.2 * s && Math.abs(hand.y - p[root].y) < 0.1 * s) return 'out straight';
    if (bendOf(f, limb) < 120) return 'bent';
    return '';
  }
  const knee = p[CHAIN[limb][1]];
  const foot = p[end];
  if (foot.y < p[J.hips].y - 0.02 * s) return 'kicked up high';
  if (knee.y < p[J.hips].y + 0.1 * s) return 'knee up';
  if (bendOf(f, limb) < 140) return 'knee bent';
  return '';
};

/** A limb's state as the buttons speak it: "Right arm, raised high" / "Left leg, straight". */
export const limbSpeech = (f: Figure, limb: Limb): string => {
  const state = limbState(f, limb);
  const fallback = limb === 'rArm' || limb === 'lArm' ? 'down' : 'straight';
  return `${LIMB_NAMES[limb]}, ${state || fallback}`;
};

/** The preset a figure is (every joint within `tol` of it, same facing), or undefined. */
export const presetOf = (f: Figure, tol = 0.02): PoseId | undefined =>
  PRESET_IDS.find((id) => {
    const p = presetFigure(id);
    return p.facing === f.facing && p.pts.every((pt, i) => dist(pt, f.pts[i]) <= tol);
  });

const countWords = (s: string): number => s.split(/\s+/).filter(Boolean).length;
/** The most words poseWords says, and the most characters (a direction's per-person text, so it is stored whole). */
export const POSE_WORDS_MAX = 12;
export const POSE_WORDS_CHARS = PRO_PAGE_LIMITS.directionCastTextChars;

/**
 * The figure in plain words, deterministic, at most POSE_WORDS_MAX words and POSE_WORDS_CHARS characters: "running, facing right" for a preset as it
 * is; otherwise the body ("lying down", "crouching", "sitting"), each arm and leg that is not at rest, a lean, and the
 * facing ("right arm raised high, left knee bent, leaning forward, facing right"). Sent to the model whatever the
 * guide flag says, and written into the panel's direction (`pose`) when the figure is saved.
 */
export function poseWords(f: Figure): string {
  const preset = presetOf(f);
  if (preset && preset !== 'stand') return `${POSES.find((p) => p.id === preset)!.words}, ${facingWords(f.facing)}`;
  const p = f.pts;
  const s = scaleOf(f);
  const spine = angleOf(p[J.hips], p[J.neck]);
  const lean = turn(180, spine);
  const items: { at: number; text: string }[] = [];
  const footY = Math.max(p[J.rFoot].y, p[J.lFoot].y);
  if (Math.abs(lean) > 60 && Math.abs(lean) < 120) items.push({ at: 0, text: 'lying down' });
  else if (Math.abs(lean) >= 120) items.push({ at: 0, text: 'upside down' });
  else if (footY - p[J.hips].y < 0.22 * s && Math.min(p[J.rKnee].y, p[J.lKnee].y) < p[J.hips].y) items.push({ at: 0, text: 'crouching' });
  else if (['rLeg', 'lLeg'].every((l) => limbState(f, l as Limb) === 'knee up') && footY - p[J.hips].y < 0.35 * s) items.push({ at: 0, text: 'sitting' });
  for (const limb of LIMBS) {
    const state = limbState(f, limb);
    if (!state) continue;
    // Sitting already says the knees are up.
    if (items.some((i) => i.text === 'sitting') && state === 'knee up') continue;
    const name = LIMB_NAMES[limb].toLowerCase();
    const text = limb === 'rLeg' || limb === 'lLeg' ? (state.startsWith('knee') ? `${name.split(' ')[0]} ${state}` : `${name} ${state}`) : `${name} ${state}`;
    items.push({ at: limb === 'rArm' ? 1 : limb === 'lArm' ? 2 : limb === 'rLeg' ? 4 : 5, text });
  }
  if (Math.abs(lean) > 15 && Math.abs(lean) <= 60) {
    // A spine turned past upright toward the reader's right reads under 180 (dir: 90 is right).
    const toward = lean < 0 ? 'right' : 'left';
    const text = f.facing === 'left' || f.facing === 'right' ? (toward === f.facing ? 'leaning forward' : 'leaning back') : `leaning ${toward}`;
    items.push({ at: 3, text });
  }
  const facing = { at: 9, text: facingWords(f.facing) };
  // Keep the most telling first (the body, the arms, the lean, the legs), always the facing, within the word cap.
  const kept: typeof items = [];
  let words = countWords(facing.text);
  let chars = facing.text.length;
  for (const item of [...items].sort((a, b) => a.at - b.at)) {
    const n = countWords(item.text);
    if (words + n > POSE_WORDS_MAX || chars + item.text.length + 2 > POSE_WORDS_CHARS) continue;
    kept.push(item);
    words += n;
    chars += item.text.length + 2;
  }
  if (!kept.length) return `standing, ${facing.text}`;
  return [...kept.sort((a, b) => a.at - b.at), facing].map((i) => i.text).join(', ');
}

// ── Drawing: one source for the figure on screen and the POSE GUIDE image ───

export interface PoseShapes {
  /** Bones as line segments [x1, y1, x2, y2] in canvas pixels. */
  lines: [number, number, number, number][];
  head: { cx: number; cy: number; r: number };
  /** Which way the face turns, as marks on the head (none with the back to us). */
  marks: { dots?: [number, number][]; nose?: [number, number, number, number] };
  stroke: number;
}

/** Where the figure's square sits in a box (pixels): centred, its side the box's shorter side. */
export const figureSquare = (box: { x: number; y: number; w: number; h: number }): { x: number; y: number; side: number } => {
  const side = Math.min(box.w, box.h);
  return { x: box.x + (box.w - side) / 2, y: box.y + (box.h - side) / 2, side };
};

/** The figure's strokes drawn into `box` (pixels on a canvas of any size). */
export function poseShapes(f: Figure, box: { x: number; y: number; w: number; h: number }): PoseShapes {
  const sq = figureSquare(box);
  const at = (p: Pt): [number, number] => [sq.x + p.x * sq.side, sq.y + p.y * sq.side];
  const k = scaleOf(f) * sq.side;
  const lines = BONES.filter(([a, b]) => !(a === J.neck && b === J.head)).map(([a, b]) => [...at(f.pts[a]), ...at(f.pts[b])] as [number, number, number, number]);
  // The neck line stops at the head's circle.
  const [hx, hy] = at(f.pts[J.head]);
  const [nx, ny] = at(f.pts[J.neck]);
  const r = HEAD_R * k;
  const len = Math.hypot(hx - nx, hy - ny) || 1;
  lines.unshift([nx, ny, hx - ((hx - nx) / len) * r, hy - ((hy - ny) / len) * r]);
  const marks: PoseShapes['marks'] = {};
  // u runs from the neck up through the head; p is square to it (the reader's right on an upright figure).
  const ux = (hx - nx) / len;
  const uy = (hy - ny) / len;
  const px = -uy;
  const py = ux;
  if (f.facing === 'front') {
    marks.dots = [
      [hx + px * r * 0.38 + ux * r * 0.1, hy + py * r * 0.38 + uy * r * 0.1],
      [hx - px * r * 0.38 + ux * r * 0.1, hy - py * r * 0.38 + uy * r * 0.1]
    ];
  } else if (f.facing === 'left' || f.facing === 'right') {
    // The nose points across the head, square to the neck: to the reader's right for an upright figure facing right.
    const s = f.facing === 'right' ? 1 : -1;
    marks.nose = [hx + px * s * r, hy + py * s * r, hx + px * s * r * 1.45, hy + py * s * r * 1.45];
  }
  return { lines, head: { cx: hx, cy: hy, r }, marks, stroke: Math.max(2, 0.022 * sq.side) };
}

const n1 = (v: number): string => (Math.round(v * 10) / 10).toString();

/**
 * The POSE GUIDE as SVG: black strokes on white, no text, `width` × `height` pixels, the figure drawn into `box`
 * (pixels; the panel's box on the page canvas, or on the crop). One source for the server's guide image.
 */
export function poseSvg(f: Figure, canvas: { width: number; height: number }, box: { x: number; y: number; w: number; h: number }): string {
  const s = poseShapes(f, box);
  const w = n1(s.stroke);
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(canvas.width)}" height="${Math.round(canvas.height)}" viewBox="0 0 ${Math.round(canvas.width)} ${Math.round(canvas.height)}">`,
    `<rect x="0" y="0" width="${Math.round(canvas.width)}" height="${Math.round(canvas.height)}" fill="#ffffff"/>`,
    `<g fill="none" stroke="#000000" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">`,
    ...s.lines.map(([x1, y1, x2, y2]) => `<line x1="${n1(x1)}" y1="${n1(y1)}" x2="${n1(x2)}" y2="${n1(y2)}"/>`),
    `<circle cx="${n1(s.head.cx)}" cy="${n1(s.head.cy)}" r="${n1(s.head.r)}"/>`,
    ...(s.marks.nose ? [`<line x1="${n1(s.marks.nose[0])}" y1="${n1(s.marks.nose[1])}" x2="${n1(s.marks.nose[2])}" y2="${n1(s.marks.nose[3])}"/>`] : []),
    '</g>',
    ...(s.marks.dots ? [`<g fill="#000000">${s.marks.dots.map(([x, y]) => `<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(Math.max(1.5, s.stroke * 0.6))}"/>`).join('')}</g>`] : []),
    '</svg>'
  ];
  return parts.join('');
}

/** The figure a stored pose starts from in the editor: the saved figure, else the pose tile picked, else Stand. */
export const startFigure = (guide: PoseGuide | undefined, poseId?: PoseId): Figure => unpackFigure(guide) ?? presetFigure(poseId ?? 'stand');
