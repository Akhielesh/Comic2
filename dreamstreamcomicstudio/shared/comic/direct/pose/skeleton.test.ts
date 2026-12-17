// The pose figure (VIS-4; docs/features/direct.md § Show it with a drawing): IK keeps bone lengths, flip is an
// involution, every preset round-trips through its stored form, the words are golden per preset, the guide SVG is black
// on white with no text, and the figure's words, parts and stale reasons reach the panel. Synthetic data only.
import { describe, expect, it } from 'vitest';
import { normalizeDoc, normalizePanelDirection, normalizePoseGuide, pageSpecHash, type ComicDoc } from '../../doc';
import { applyOps } from '../../ops';
import { partsOf } from '../../parts';
import { staleReasons } from '../../anchors';
import { historyV5Doc } from '../../history/__fixtures__/books';
import { directEdit } from '../ops';
import { compileChangeInstruction, redrawPicks } from '../instruction';
import { followedOf } from '../followed';
import { PICK_IDS } from '../vocab';
import {
  bendLimb,
  bendOf,
  boneLengths,
  CANONICAL_LENGTHS,
  faceFigure,
  figureBounds,
  flipFigure,
  J,
  KID_PRESET_IDS,
  liftLimb,
  limbSpeech,
  moveJoint,
  packFigure,
  poseShapes,
  poseSvg,
  poseWords,
  POSE_WORDS_MAX,
  presetFigure,
  presetOf,
  PRESET_IDS,
  scaleOf,
  solveTwoBone,
  startFigure,
  twistFigure,
  unpackFigure,
  type Figure
} from './skeleton';

/** A seeded random number generator (mulberry32): the same synthetic targets every run. */
const rng = (seed: number) => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const near = (a: Figure, b: Figure, tol = 1e-6) => a.facing === b.facing && a.pts.every((p, i) => Math.hypot(p.x - b.pts[i].x, p.y - b.pts[i].y) <= tol);
const ratios = (f: Figure) => boneLengths(f).map((l, i) => l / (CANONICAL_LENGTHS[i] * scaleOf(f)));

describe('the skeleton', () => {
  it('has 13 joints and the 16 presets of the vocabulary, each inside its square with canonical bones', () => {
    expect(PRESET_IDS).toHaveLength(16);
    for (const id of PRESET_IDS) {
      const f = presetFigure(id);
      expect(f.pts).toHaveLength(13);
      const b = figureBounds(f);
      expect(b.x).toBeGreaterThanOrEqual(0.05);
      expect(b.y).toBeGreaterThanOrEqual(0.05);
      expect(b.x + b.w).toBeLessThanOrEqual(0.95);
      expect(b.y + b.h).toBeLessThanOrEqual(0.95);
      for (const r of ratios(f)) expect(Math.abs(r - 1)).toBeLessThan(1e-9);
    }
    expect(KID_PRESET_IDS).toEqual(['run', 'jump', 'wave', 'hug', 'sit', 'fly']);
  });

  it('two-bone IK keeps every bone within 1% over 400 synthetic drags of hands, feet, elbows, knees, neck and head', () => {
    const r = rng(7);
    let f = presetFigure('stand');
    const joints = [J.rHand, J.lHand, J.rFoot, J.lFoot, J.rElbow, J.lElbow, J.rKnee, J.lKnee, J.rShoulder, J.neck, J.head, J.hips];
    for (let i = 0; i < 400; i += 1) {
      f = moveJoint(f, joints[i % joints.length], { x: 0.15 + r() * 0.7, y: 0.1 + r() * 0.8 });
      for (const ratio of ratios(f)) expect(Math.abs(ratio - 1)).toBeLessThan(0.01);
    }
  });

  it('a hand within reach lands exactly where it is dragged; one beyond reach stretches the arm straight toward it', () => {
    const f = presetFigure('stand');
    const to = { x: f.pts[J.rShoulder].x - 0.1, y: f.pts[J.rShoulder].y - 0.18 };
    const moved = moveJoint(f, J.rHand, to);
    expect(Math.hypot(moved.pts[J.rHand].x - to.x, moved.pts[J.rHand].y - to.y)).toBeLessThan(1e-9);
    const far = moveJoint(f, J.rHand, { x: 0, y: 0 });
    expect(bendOf(far, 'rArm')).toBeGreaterThan(175);
    // The elbow keeps bending the way it bent before.
    const s = solveTwoBone({ x: 0, y: 0 }, { x: 0.2, y: 0 }, 0.15, 0.14, { x: 0.1, y: 0.1 });
    expect(s.mid.y).toBeGreaterThan(0);
  });

  it('flip is an involution, and a mirrored wave raises the other hand', () => {
    for (const id of PRESET_IDS) {
      const f = presetFigure(id);
      expect(near(flipFigure(flipFigure(f)), f, 1e-9)).toBe(true);
    }
    expect(poseWords(moveJoint(presetFigure('stand'), J.lHand, { x: 0.62, y: 0.05 }))).toMatch(/^left arm raised high/);
    expect(poseWords(flipFigure(moveJoint(presetFigure('stand'), J.lHand, { x: 0.62, y: 0.05 })))).toMatch(/^right arm raised high/);
    expect(flipFigure(presetFigure('walk')).facing).toBe('left');
  });

  it('every preset round-trips through its stored form (ints 0..1000) and normalizes unchanged', () => {
    for (const id of PRESET_IDS) {
      const g = packFigure(presetFigure(id));
      expect(g.j).toHaveLength(26);
      expect(g.j!.every((n) => Number.isInteger(n) && n >= 0 && n <= 1000)).toBe(true);
      expect(normalizePoseGuide(g)).toEqual(g);
      const back = unpackFigure(g)!;
      expect(presetOf(back)).toBe(id);
      for (const ratio of ratios(back)) expect(Math.abs(ratio - 1)).toBeLessThan(1e-9);
    }
  });

  it('poseWords is golden per preset, and never more than 12 words', () => {
    const golden: Record<string, string> = {
      stand: 'standing, facing us',
      walk: 'walking, facing right',
      run: 'running, facing right',
      jump: 'jumping, facing us',
      sit: 'sitting, facing right',
      kneel: 'kneeling, facing right',
      lie: 'lying down, facing us',
      wave: 'waving, facing us',
      point: 'pointing, facing right',
      reach: 'reaching out, facing right',
      hug: 'hugging, facing us',
      carry: 'carrying something, facing us',
      hide: 'hiding, facing left',
      fall: 'falling, facing us',
      fly: 'flying, facing right',
      fight: 'ready to fight, facing right'
    };
    for (const id of PRESET_IDS) expect(poseWords(presetFigure(id))).toBe(golden[id]);
    const r = rng(11);
    for (let i = 0; i < 200; i += 1) {
      let f = presetFigure(PRESET_IDS[i % 16]);
      f = moveJoint(f, [J.rHand, J.lFoot, J.neck, J.lHand][i % 4], { x: r(), y: r() });
      expect(poseWords(f).split(/\s+/).length).toBeLessThanOrEqual(POSE_WORDS_MAX);
      // Stored whole: never longer than a direction's per-person text.
      expect(poseWords(f).length).toBeLessThanOrEqual(80);
    }
    // A posed figure says its limbs, its lean and its facing.
    const posed = moveJoint(moveJoint(faceFigure(presetFigure('stand'), 'right'), J.rHand, { x: 0.45, y: 0.05 }), J.neck, { x: 0.62, y: 0.25 });
    expect(poseWords(posed)).toBe('right arm raised high, leaning forward, facing right');
  });

  it('Raise, Lower and Bend move one limb and speak it', () => {
    const f = presetFigure('stand');
    expect(limbSpeech(f, 'rArm')).toBe('Right arm, down');
    let up = f;
    for (let i = 0; i < 6; i += 1) up = liftLimb(up, 'rArm', 1);
    expect(limbSpeech(up, 'rArm')).toMatch(/Right arm, raised/);
    expect(up.pts[J.lHand]).toEqual(f.pts[J.lHand]);
    const down = liftLimb(liftLimb(up, 'rArm', -1), 'rArm', -1);
    expect(down.pts[J.rHand].y).toBeGreaterThan(up.pts[J.rHand].y);
    const bent = bendLimb(bendLimb(f, 'lLeg'), 'lLeg');
    expect(bendOf(bent, 'lLeg')).toBeLessThan(140);
    expect(limbSpeech(bent, 'lLeg')).toBe('Left leg, knee bent');
    for (const ratio of ratios(bent)) expect(Math.abs(ratio - 1)).toBeLessThan(1e-9);
  });

  it('twisting turns the figure about its hips; facing back renames the sides without moving anything', () => {
    const f = presetFigure('wave');
    const t = twistFigure(f, 30);
    expect(t.pts[J.hips]).toEqual(f.pts[J.hips]);
    for (const ratio of ratios(t)) expect(Math.abs(ratio - 1)).toBeLessThan(1e-9);
    const back = faceFigure(f, 'back');
    expect(back.pts[J.rHand]).toEqual(f.pts[J.lHand]);
    expect(faceFigure(back, 'front').pts).toEqual(f.pts);
    expect(startFigure(undefined, 'run').facing).toBe('right');
  });
});

describe('the POSE GUIDE drawing', () => {
  it('is black strokes on white with no text, the figure inside the box at any aspect (and on a right-to-left page)', () => {
    for (const [w, h] of [
      [1024, 1536],
      [1536, 1024],
      [1024, 1024]
    ]) {
      const box = { x: w * 0.1, y: h * 0.2, w: w * 0.5, h: h * 0.3 };
      for (const id of ['stand', 'run', 'lie'] as const) {
        const svg = poseSvg(presetFigure(id), { width: w, height: h }, box);
        expect(svg).not.toMatch(/<text|font|<image|href=/);
        const colours = [...svg.matchAll(/(?:fill|stroke)="([^"]+)"/g)].map((m) => m[1]);
        expect(new Set(colours.filter((c) => c !== 'none'))).toEqual(new Set(['#ffffff', '#000000']));
        const s = poseShapes(presetFigure(id), box);
        for (const [x1, y1, x2, y2] of s.lines) {
          for (const [x, y] of [
            [x1, y1],
            [x2, y2]
          ]) {
            expect(x).toBeGreaterThanOrEqual(box.x - 1);
            expect(x).toBeLessThanOrEqual(box.x + box.w + 1);
            expect(y).toBeGreaterThanOrEqual(box.y - 1);
            expect(y).toBeLessThanOrEqual(box.y + box.h + 1);
          }
        }
      }
    }
    // A figure facing us has eyes; turned, a nose toward its side; with its back to us, neither.
    expect(poseShapes(presetFigure('stand'), { x: 0, y: 0, w: 100, h: 100 }).marks.dots).toHaveLength(2);
    const nose = poseShapes(presetFigure('walk'), { x: 0, y: 0, w: 100, h: 100 }).marks.nose!;
    expect(nose[2]).toBeGreaterThan(nose[0]);
    expect(poseShapes(faceFigure(presetFigure('stand'), 'back'), { x: 0, y: 0, w: 100, h: 100 }).marks).toEqual({});
  });
});

// ── The figure on a panel: words, parts, stale reasons, instruction, followed ──

const drawnDoc = (): ComicDoc => {
  const doc = normalizeDoc(historyV5Doc());
  const page = doc.pages[0];
  page.render = { ...page.render, parts: partsOf(doc, page), specHash: pageSpecHash(doc, page) };
  return doc;
};
const T = { pageId: 'pg_1', panelId: 'pg_1_p2' };

describe('the figure on a panel', () => {
  it('writes the pose figure and its plain words into the person’s direction (one undoable edit), and clears it', () => {
    const doc = drawnDoc();
    const castId = doc.pages[0].panels[1].castIds[0];
    const figure = moveJoint(presetFigure('stand'), J.rHand, { x: 0.3, y: 0.05 });
    const r = directEdit(doc, T, { kind: 'figure', castId, guide: packFigure(figure) });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.pick).toBe('pose:figure');
    expect(r.label).toMatch(/^How .+ stands in panel 2$/);
    const after = applyOps(doc, r.ops);
    const one = after.pages[0].panels[1].direction!.cast![castId];
    expect(one.pose).toBe(poseWords(unpackFigure(one.poseGuide)!));
    expect(one.pose).toMatch(/right arm raised high/);
    expect(after.pages[0].panels[1].userSet?.people).toBe(true);
    // The undo puts the panel back exactly.
    expect(JSON.parse(JSON.stringify(applyOps(after, r.undo).pages[0].panels[1], (_k, v) => (v === null ? undefined : v)))).toEqual(JSON.parse(JSON.stringify(doc.pages[0].panels[1])));
    // A pose tile replaces the figure (one pose source).
    const tile = directEdit(after, T, { kind: 'pose', castId, pose: 'run' });
    expect(tile.ok && applyOps(after, tile.ops).pages[0].panels[1].direction!.cast![castId].poseGuide).toBeUndefined();
    const clear = directEdit(after, T, { kind: 'figure', castId, guide: null });
    expect(clear.ok && applyOps(after, clear.ops).pages[0].panels[1].direction?.cast?.[castId]?.pose).toBeUndefined();
  });

  it('on a drawn panel the stance is its own reason ("how NAME stands"), even over a Pose tile’s words', () => {
    let doc = drawnDoc();
    const panel = doc.pages[0].panels[1];
    const castId = panel.castIds[0];
    const name = doc.cast.find((c) => c.id === castId)!.name.trim();
    // A Pose tile picked and drawn; then the figure replaces it.
    const tile = directEdit(doc, T, { kind: 'pose', castId, pose: 'wave' });
    doc = applyOps(doc, tile.ok ? tile.ops : []);
    doc.pages[0].render = { ...doc.pages[0].render, parts: partsOf(doc, doc.pages[0]) };
    const fig = directEdit(doc, T, { kind: 'figure', castId, guide: packFigure(presetFigure('jump')) });
    const after = applyOps(doc, fig.ok ? fig.ops : []);
    const reasons = staleReasons(after, after.pages[0]);
    expect(reasons.map((r) => r.text)).toEqual([`Panel 2: how ${name} stands`]);
    expect(reasons[0]).toMatchObject({ part: 'pose', castId });
    expect(redrawPicks(after, after.pages[0], after.pages[0].panels[1], reasons)).toContain('pose:figure');
    expect(compileChangeInstruction(after, after.pages[0], after.pages[0].panels[1], reasons)).toMatch(/jumping, facing us/);
    // Another change to the direction is still said.
    const face = directEdit(after, T, { kind: 'face', castId, face: 'happy' });
    const both = applyOps(after, face.ok ? face.ops : []);
    expect(staleReasons(both, both.pages[0]).map((r) => r.part).sort()).toEqual(['direction', 'pose']);
    // Drawn with the figure, then the figure moves: only the stance.
    after.pages[0].render = { ...after.pages[0].render, parts: partsOf(after, after.pages[0]) };
    const again = directEdit(after, T, { kind: 'figure', castId, guide: packFigure(presetFigure('fly')) });
    const moved = applyOps(after, again.ok ? again.ops : []);
    expect(staleReasons(moved, moved.pages[0]).map((r) => r.part)).toEqual(['pose']);
    // Back to auto: the stance changed, nothing else.
    const auto = directEdit(moved, T, { kind: 'figure', castId, guide: null });
    const cleared = applyOps(moved, auto.ok ? auto.ops : []);
    cleared.pages[0].render = moved.pages[0].render;
    expect(staleReasons(cleared, cleared.pages[0]).map((r) => r.part)).toEqual(['pose']);
  });

  it('a panel without a figure fingerprints exactly as before (no `o`, the same `d`)', () => {
    const doc = drawnDoc();
    for (const p of doc.pages[0].panels) expect(partsOf(doc, doc.pages[0]).panels![p.id].o).toBeUndefined();
    expect(PICK_IDS.has('pose:figure')).toBe(true);
    expect(normalizePanelDirection({ cast: { c_a: { pose: 'x', poseGuide: { v: 1, j: [1, 2] } } } })).toEqual({ cast: { c_a: { pose: 'x' } } });
    expect(normalizePanelDirection({ cast: { c_a: { poseGuide: { v: 1, j: packFigure(presetFigure('run')).j, facing: 'sideways', guide: 'u/1/p/2/ref/a.webp' } } } })).toEqual({ cast: { c_a: { poseGuide: { v: 1, guide: 'u/1/p/2/ref/a.webp' } } } });
  });

  it('the page check’s facing says whether the figure was followed (a drawing is never claimed)', () => {
    const doc = drawnDoc();
    const castId = doc.pages[0].panels[1].castIds[0];
    const name = doc.cast.find((c) => c.id === castId)!.name.trim();
    const panel = { shot: 'medium' as const, direction: { cast: { [castId]: { poseGuide: packFigure(presetFigure('walk')) } } } };
    expect(followedOf(doc, panel, ['pose:figure'], { acting: [{ castId, facing: 'right' }] })).toEqual([{ pick: 'pose:figure', words: `${name} facing right`, result: 'yes' }]);
    expect(followedOf(doc, panel, ['pose:figure'], { acting: [{ castId, facing: 'camera' }] })[0].result).toBe('close');
    expect(followedOf(doc, panel, ['pose:figure'], { acting: [{ castId, facing: 'left' }] })[0].result).toBe('missed');
    expect(followedOf(doc, panel, ['pose:figure'], { acting: [{ castId }] })).toEqual([]);
    const drawing = { shot: 'medium' as const, direction: { cast: { [castId]: { poseGuide: { v: 1 as const, guide: 'u/x/ref/a.webp' } } } } };
    expect(followedOf(doc, drawing, ['pose:drawing', 'pose:figure'], { acting: [{ castId, facing: 'right' }] })).toEqual([]);
  });
});
