// What flies: bodies, wings, fins and landing gear. A wing's outline is worked out from its span and chords, so the
// trailing edge of a delta is straight and its control surfaces lie in it; seams follow the true surface.

import { loftRings, wingHalves } from '../shapes.js';
import type { DesignPart, DesignWingStation, Vec3 } from '../spec.js';
import { ALONG, B, C, K, N, TONE, defineComponent, type Kit } from './kit.js';

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** A closed seam round a lofted body at a height, a hair proud of the skin. Points are in the loft's own axes. */
export const loftSeam = (p: Pick<DesignPart, 'sections' | 'smooth'>, z: number, proud: number, from = 0, to = 1): Vec3[] => {
  const rings = loftRings(p, 32, 8);
  let best = rings[0];
  for (const r of rings) if (Math.abs(r.z - z) < Math.abs(best.z - z)) best = r;
  const cx = best.points.reduce((sum, q) => sum + q[0], 0) / best.points.length;
  const cy = best.points.reduce((sum, q) => sum + q[1], 0) / best.points.length;
  const n = best.points.length;
  const first = Math.round(from * n);
  const last = Math.round(to * n);
  const out: Vec3[] = [];
  for (let i = first; i <= last; i += 1) {
    const [x, y] = best.points[((i % n) + n) % n];
    const d = Math.hypot(x - cx, y - cy) || 1;
    out.push([x + ((x - cx) / d) * proud, y + ((y - cy) / d) * proud, best.z]);
  }
  return out;
};

/** A line along a lofted body, at an angle round it (degrees from its own +X towards +Y), between two heights. */
export const loftLine = (p: Pick<DesignPart, 'sections' | 'smooth'>, angle: number, z0: number, z1: number, proud: number, steps = 12): Vec3[] => {
  const rings = loftRings(p, 72, 8);
  const k = Math.round((((angle % 360) + 360) % 360) / 5) % 72;
  const out: Vec3[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const z = mix(z0, z1, i / steps);
    let j = 1;
    while (j < rings.length - 1 && rings[j].z < z) j += 1;
    const [a, b] = [rings[j - 1], rings[j]];
    const t = Math.max(0, Math.min(1, (z - a.z) / (b.z - a.z || 1)));
    const q = [mix(a.points[k][0], b.points[k][0], t), mix(a.points[k][1], b.points[k][1], t)];
    const c = [0, 1].map((n) => mix(a.points.reduce((sum, v) => sum + v[n], 0) / 72, b.points.reduce((sum, v) => sum + v[n], 0) / 72, t));
    const d = Math.hypot(q[0] - c[0], q[1] - c[1]) || 1;
    out.push([q[0] + ((q[0] - c[0]) / d) * proud, q[1] + ((q[1] - c[1]) / d) * proud, z]);
  }
  return out;
};

/** A point on a wing's skin: `s` out along the panel, `u` back along the chord, on top or underneath. */
export const onWing = (p: DesignPart, s: number, u: number, top: boolean, proud: number): Vec3 => {
  const per = 16;
  const half = wingHalves(p, per)[0];
  const tip = Math.abs(half[half.length - 1].x) || 1;
  const x = s * tip;
  let i = 1;
  while (i < half.length - 1 && Math.abs(half[i].x) < x) i += 1;
  const t = (x - Math.abs(half[i - 1].x)) / (Math.abs(half[i].x) - Math.abs(half[i - 1].x) || 1);
  const k = Math.round((Math.acos(1 - 2 * Math.max(0, Math.min(1, u))) / Math.PI) * per);
  const at = (h: Vec3[]): Vec3 => h[top ? k : (2 * per - k) % (2 * per)];
  const [a, b] = [at(half[i - 1].points), at(half[i].points)];
  return [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t) + (top ? proud : -proud)];
};

const SEAM = '#0b0d10';

export const airframeWing = defineComponent({
  use: 'aircraft_wing',
  also: ['delta_wing', 'main_wing', 'wing_set', 'flying_wing'],
  label: 'Wing',
  about: 'both halves of a craft\'s wing, origin at the middle of its root, leading edge at -Y: true airfoil, working elevons set into a straight trailing edge, panel seams, tips and navigation lights. plan sets the outline.',
  params: {
    span: N(900, 20, 90000, 'tip to tip'),
    root: N(520, 10, 60000, 'root chord'),
    tip: N(0, 0, 60000, 'tip chord; 0 picks one'),
    plan: C(['delta', 'cranked', 'ogive', 'swept', 'straight', 'flying_wing'], 'cranked is a double delta, ogive a curved one'),
    sweep: N(0, -40, 78, 'leading edge, for swept and flying_wing; 0 picks one'),
    thickness: N(0.07, 0.03, 0.25, 'share of the chord'),
    dihedral: N(0, -20, 25, ''),
    tips: C(['winglet', 'none', 'raked'], ''),
    winglet: N(0, 0, 9000, 'winglet height; 0 picks one'),
    lights: B(true, 'red and green navigation lights'),
    color: K('#2b3038', ''),
    accent: K('#c9ced6', 'control surfaces and winglets')
  },
  build: ({ n, s, b, given }, k) => {
    const S = n.span / 2;
    const root = n.root;
    const plan = s.plan;
    const deltaLike = plan === 'delta' || plan === 'cranked' || plan === 'ogive';
    const tip = Math.min(root, n.tip || root * (deltaLike ? 0.14 : plan === 'flying_wing' ? 0.45 : 0.55));
    // How far the leading edge has moved back at the tip. A delta's trailing edge stays straight.
    const sweep = given.has('sweep') && n.sweep ? n.sweep : plan === 'flying_wing' ? 33 : plan === 'swept' ? 28 : 3;
    const backTip = deltaLike ? root - tip : Math.tan((sweep * Math.PI) / 180) * S;
    const back = (t: number): number => {
      if (plan === 'cranked') return t < 0.42 ? (t / 0.42) * backTip * 0.62 : mix(backTip * 0.62, backTip, (t - 0.42) / 0.58);
      if (plan === 'ogive') return backTip * (t < 0.5 ? 1.18 * t + 0.42 * Math.sin(t * Math.PI) * t : 1 - (1 - t) ** 1.5 * 0.62);
      return backTip * t;
    };
    const trail = (t: number): number => (plan === 'flying_wing' ? back(t) + mix(root, tip, t) : deltaLike ? root : back(t) + mix(root, tip, t));
    const chord = (t: number): number => Math.max(tip * 0.5, trail(t) - back(t));
    // The control surface: a strip of even width let into the trailing edge.
    const [e0, e1] = deltaLike ? [0.24, 0.9] : [0.5, 0.94];
    const strip = Math.min(chord(e1) * 0.55, (deltaLike ? root * 0.12 : tip * 0.26));
    const gap = Math.max(0.4, strip * 0.03);
    const ats = [0, 0.1, 0.2, e0 - 0.002, e0, 0.32, 0.42, 0.55, 0.68, 0.8, e1, e1 + 0.002, 0.96, 1].filter((v, i, all) => i === 0 || v > all[i - 1]);
    const thick = n.thickness;
    const stations: DesignWingStation[] = ats.map((t) => ({
      at: t,
      chord: chord(t) - (t >= e0 && t <= e1 ? strip + gap : 0),
      back: back(t),
      up: Math.tan((n.dihedral * Math.PI) / 180) * S * t,
      thickness: mix(thick, thick * 0.86, t)
    }));
    const skin: DesignPart = { id: '', name: '', kind: 'wing', span: n.span, rootChord: root, tipChord: tip, stations, smooth: false, camber: 0.012 };
    k.add('skin', 'wing skin', { kind: 'wing', span: n.span, rootChord: root, tipChord: tip, stations, smooth: false, camber: 0.012, material: 'carbon_fiber', color: s.color, specs: { massG: S * (root + tip) * 2 * (0.13 + n.span * 0.0002) * 1.6e-3 }, note: 'Carbon skin over ribs and a spar: it carries the craft\'s whole weight in flight.' });
    // The elevon stands on its own: a thin symmetric wing along the strip, turned a touch as if trimmed.
    const upAt = (t: number): number => Math.tan((n.dihedral * Math.PI) / 180) * S * t;
    const e = { x0: S * e0 + gap, x1: S * e1 - gap };
    const y0 = -root / 2 + trail(e0) - strip;
    const y1 = -root / 2 + trail(e1) - strip;
    k.add('elevon', deltaLike || plan === 'flying_wing' ? 'elevon' : 'aileron', {
      kind: 'wing',
      side: 'right',
      span: e.x1 - e.x0,
      rootChord: strip,
      tipChord: strip,
      sweep: (Math.atan2(y1 - y0, e.x1 - e.x0) * 180) / Math.PI,
      dihedral: n.dihedral,
      thickness: Math.max(0.09, Math.min(0.22, (thick * chord(0.6) * 0.34) / strip)),
      camber: 0,
      position: [e.x0, y0 + strip / 2, upAt(e0) + chord(0.6) * 0.006],
      rotation: [3, 0, 0],
      material: 'carbon_fiber',
      color: s.accent,
      repeat: { type: 'mirror', axis: 'x' },
      note: 'Moves up or down to pitch and roll the craft.'
    });
    const line = Math.max(0.25, root * 0.0011);
    k.add('horn', 'control horn', { kind: 'extrude', profile: [[-strip * 0.22, 0], [strip * 0.22, 0], [strip * 0.05, strip * 0.3], [-strip * 0.08, strip * 0.3]], height: Math.max(0.8, strip * 0.05), position: [mix(e.x0, e.x1, 0.3), mix(y0, y1, 0.3) + strip * 0.28, upAt(0.45) - strip * 0.06], rotation: [270, 0, 90], material: 'nylon', color: TONE.white, repeat: { type: 'mirror', axis: 'x' } });
    const rod = onWing(skin, mix(e0, e1, 0.3), 0.72, false, 0);
    k.bar('rod', 'push rod', [mix(e.x0, e.x1, 0.3), mix(y0, y1, 0.3) + strip * 0.28, upAt(0.45) - strip * 0.32], [rod[0], rod[1] - root * 0.02, rod[2] - strip * 0.05], Math.max(0.5, strip * 0.022), { material: 'steel', repeat: { type: 'mirror', axis: 'x' } });
    const pair = { type: 'mirror', axis: 'x' } as const;
    for (const [i, t] of [0.21, 0.5, 0.78].entries()) k.add(`rib-${i + 1}`, 'panel seam', { kind: 'pipe', radius: line, path: [0.03, 0.12, 0.28, 0.5, 0.74, 0.95].map((u) => onWing(skin, t, u, true, line * 0.2)), smooth: true, color: SEAM, material: 'rubber', repeat: pair, specs: { massG: 0.1 } });
    for (const [i, u] of [0.16, 0.62].entries()) k.add(`spar-${i + 1}`, 'panel seam', { kind: 'pipe', radius: line, path: [0.08, 0.21, 0.36, 0.5, 0.66, 0.8, 0.93].map((t) => onWing(skin, t, u, true, line * 0.2)), smooth: false, color: SEAM, material: 'rubber', repeat: pair, specs: { massG: 0.1 } });
    k.add('hatch', 'service hatch', { kind: 'pipe', radius: line, path: [[0.27, 0.3], [0.4, 0.3], [0.4, 0.48], [0.27, 0.48], [0.27, 0.3]].map(([t, u]) => onWing(skin, t, u, true, line * 0.2)), color: SEAM, material: 'rubber', repeat: pair, specs: { massG: 0.1 } });
    k.add('edge', 'leading edge guard', { kind: 'pipe', path: ats.filter((t) => t >= 0.06 && Math.abs(t - e0) > 0.003 && Math.abs(t - e1) > 0.003).map((t) => [S * t, -root / 2 + back(t) + thick * chord(t) * 0.09, upAt(t) + chord(t) * 0.0015] as Vec3), section: [thick * tip * 0.5 + root * 0.006, thick * tip * 0.42 + root * 0.004], power: 2, material: 'aluminum', color: s.accent, repeat: pair, specs: { massG: S * 0.012 } });
    const tipZ = upAt(1);
    const tipY = -root / 2 + backTip + tip / 2;
    const high = n.winglet || S * (deltaLike ? 0.26 : 0.16);
    if (s.tips === 'winglet') {
      k.add('winglet', 'winglet', { kind: 'wing', side: 'right', span: high, rootChord: tip * 0.98, tipChord: tip * 0.46, sweep: 42, thickness: 0.085, camber: 0, position: [S * 0.996, tipY, tipZ], rotation: [0, 286, 0], material: 'carbon_fiber', color: s.accent, repeat: pair, note: 'Stops the air spilling round the tip and steadies the craft in yaw.' });
      k.add('root', 'winglet joint', { kind: 'loft', sections: [{ z: -tip * 0.5, size: [tip * 0.02, tip * 0.02] }, { z: -tip * 0.1, size: [tip * 0.11, tip * 0.1] }, { z: tip * 0.3, size: [tip * 0.12, tip * 0.11] }, { z: tip * 0.52, size: [tip * 0.03, tip * 0.03] }], rotation: ALONG['-y'], position: [S * 0.998, tipY, tipZ + tip * 0.01], material: 'carbon_fiber', color: s.color, repeat: pair });
    } else if (s.tips === 'raked') {
      k.add('winglet', 'raked tip', { kind: 'wing', side: 'right', span: S * 0.12, rootChord: tip * 0.99, tipChord: tip * 0.2, sweep: 58, dihedral: n.dihedral + 9, thickness: thick, position: [S * 0.998, tipY, tipZ], material: 'carbon_fiber', color: s.accent, repeat: pair });
    }
    if (b.lights) {
      const at: Vec3 = [S * 0.985, tipY - tip * 0.46, tipZ + chord(1) * 0.004];
      const r = Math.max(1.4, tip * 0.05);
      for (const side of [1, -1] as const) k.add(side > 0 ? 'light-right' : 'light-left', side > 0 ? 'green tip light' : 'red tip light', { kind: 'capsule', radius: r, height: r * 4, position: [side * at[0], at[1], at[2]], rotation: ALONG.y, material: 'acrylic', color: side > 0 ? '#35ff8a' : '#ff3246', glow: 1, specs: { massG: 2, powerW: 0.5, voltage: 5 } });
    }
    k.port('tail', [0, root / 2, 0], [0, 1, 0]);
    k.port('nose', [0, -root / 2, 0], [0, -1, 0]);
    k.port('top', [0, 0, thick * root * 0.5], [0, 0, 1], [0, -1, 0]);
    k.port('belly', [0, 0, -thick * root * 0.45], [0, 0, -1], [0, -1, 0]);
    k.port('mid-right', onWing(skin, 0.45, 0.4, false, 0), [0, 0, -1], [0, -1, 0]);
    const l = onWing(skin, 0.45, 0.4, false, 0);
    k.port('mid-left', [-l[0], l[1], l[2]], [0, 0, -1], [0, -1, 0]);
  }
});

/** Seams, a hatch and an accent line on a lofted body laid along Y with its nose at -Y. */
const dressBody = (k: Kit, body: Pick<DesignPart, 'sections'>, L: number, line: number, accent: string): void => {
  const lay = ALONG['-y'];
  for (const [i, f] of [0.34, 0.12, -0.14, -0.34].entries()) k.add(`seam-${i + 1}`, 'panel seam', { kind: 'pipe', radius: line, path: loftSeam(body, L * f, line * 0.2), rotation: lay, color: SEAM, material: 'rubber', specs: { massG: 0.1 } });
  for (const [i, a] of [38, 142].entries()) k.add(`line-${i + 1}`, 'panel seam', { kind: 'pipe', radius: line, path: loftLine(body, a, -L * 0.34, L * 0.34, line * 0.2), smooth: true, rotation: lay, color: SEAM, material: 'rubber', specs: { massG: 0.1 } });
  for (const [i, a] of [6, 174].entries()) k.add(`trim-${i + 1}`, 'colour line', { kind: 'pipe', radius: line * 2.6, path: loftLine(body, a, -L * 0.3, L * 0.42, line * 0.6), smooth: true, rotation: lay, color: accent, material: 'abs', specs: { massG: 0.4 } });
};

export const fuselage = defineComponent({
  use: 'fuselage',
  also: ['airframe_body', 'aircraft_body', 'pod'],
  label: 'Fuselage',
  about: 'a streamlined body along Y with its nose at -Y, origin at its middle: canopy or sensor hump, intakes, seams, tail fairing. Ports: nose, chin (camera), top, tail, belly.',
  params: { length: N(600, 20, 90000, ''), width: N(110, 6, 15000, ''), height: N(90, 6, 15000, ''), nose: C(['sharp', 'rounded', 'chined'], 'chined is a flat stealth-style edge'), hump: C(['canopy', 'sensor', 'none'], ''), intakes: C(['none', 'side', 'top'], ''), tail: C(['boat', 'open'], 'open leaves a round tail for a jet or motor'), color: K('#d8dce2', ''), accent: K('#ff6a1f', ''), glass: K('#121a24', '') },
  build: ({ n, s }, k) => {
    const [L, w, h] = [n.length, n.width, n.height];
    const p = s.nose === 'chined' ? 1.35 : 2.5;
    const sharp = s.nose !== 'rounded';
    const open = s.tail === 'open';
    const body: Pick<DesignPart, 'sections'> = {
      sections: [
        { z: -L * 0.5, size: open ? [w * 0.62, h * 0.72] : [w * 0.12, h * 0.16], power: 2, offset: [0, h * 0.06] },
        { z: -L * 0.36, size: open ? [w * 0.78, h * 0.84] : [w * 0.56, h * 0.6], power: 2.4, offset: [0, h * 0.03] },
        { z: -L * 0.14, size: [w, h * 0.98], power: p + 0.4 },
        { z: L * 0.12, size: [w * 0.98, h], power: p + 0.2 },
        { z: L * 0.3, size: [w * 0.76, h * 0.8], power: p, offset: [0, -h * 0.03] },
        { z: L * 0.43, size: [w * (sharp ? 0.4 : 0.58), h * (sharp ? 0.42 : 0.62)], power: p, offset: [0, -h * 0.08] },
        { z: L * 0.5, size: sharp ? [w * 0.03, h * 0.03] : [w * 0.24, h * 0.26], power: 2, offset: [0, -h * 0.11] }
      ]
    };
    k.add('shell', 'body shell', { kind: 'loft', ...body, rotation: ALONG['-y'], material: 'carbon_fiber', color: s.color, specs: { massG: Math.PI * ((w + h) / 2) * 0.8 * L * (0.32 + L * 0.00035) * 1.6e-3 }, note: 'A hollow composite shell that holds the battery and avionics.' });
    const line = Math.max(0.25, L * 0.0009);
    dressBody(k, body, L, line, s.accent);
    if (s.hump !== 'none') {
      const glass = s.hump === 'canopy';
      const [z0, z1] = glass ? [L * 0.02, L * 0.34] : [-L * 0.16, L * 0.2];
      const cw = w * (glass ? 0.52 : 0.46);
      const ch = h * (glass ? 0.62 : 0.4);
      const base = h * 0.3;
      const shape = [
        { z: z0, size: [cw * 0.12, ch * 0.1] as [number, number], offset: [0, base] as [number, number] },
        { z: mix(z0, z1, 0.3), size: [cw * 0.84, ch * 0.86] as [number, number], offset: [0, base] as [number, number] },
        { z: mix(z0, z1, 0.6), size: [cw, ch] as [number, number], offset: [0, base * 0.92] as [number, number] },
        { z: mix(z0, z1, 0.86), size: [cw * 0.6, ch * 0.56] as [number, number], offset: [0, base * 0.72] as [number, number] },
        { z: z1, size: [cw * 0.1, ch * 0.08] as [number, number], offset: [0, base * 0.5] as [number, number] }
      ];
      k.add('hump', glass ? 'canopy' : 'sensor hump', { kind: 'loft', sections: shape, rotation: ALONG['-y'], material: glass ? 'glass' : 'abs', color: glass ? s.glass : s.accent, opacity: 1, fill: 0.08 });
      if (glass) k.add('frame', 'canopy frame', { kind: 'pipe', path: loftSeam({ sections: shape }, mix(z0, z1, 0.56), line * 1.5, 0.02, 0.48), smooth: true, rotation: ALONG['-y'], section: [line * 5, line * 9], material: 'aluminum', color: TONE.gunmetal, specs: { massG: 2 } });
    }
    if (s.intakes === 'side') {
      k.add('intake', 'side intake', { kind: 'loft', sections: [{ z: -L * 0.2, size: [w * 0.1, h * 0.3], power: 3, offset: [-w * 0.05, 0] }, { z: 0, size: [w * 0.3, h * 0.56], power: 4 }, { z: L * 0.13, size: [w * 0.34, h * 0.62], power: 4, offset: [w * 0.02, 0] }], position: [w * 0.5, 0, h * 0.04], rotation: ALONG['-y'], material: 'carbon_fiber', color: s.color, fill: 0.06, repeat: { type: 'mirror', axis: 'x' } });
      k.add('intake-mouth', 'intake mouth', { kind: 'loft', sections: [{ z: 0, size: [w * 0.25, h * 0.5], power: 4 }, { z: L * 0.004, size: [w * 0.25, h * 0.5], power: 4 }], position: [w * 0.52, -L * 0.13, h * 0.04], rotation: ALONG['-y'], material: 'abs', color: '#050608', repeat: { type: 'mirror', axis: 'x' }, specs: { massG: 1 } });
    } else if (s.intakes === 'top') {
      k.add('intake', 'top intake', { kind: 'loft', sections: [{ z: -L * 0.3, size: [w * 0.3, h * 0.1], power: 3 }, { z: -L * 0.1, size: [w * 0.56, h * 0.34], power: 3.4 }, { z: 0, size: [w * 0.6, h * 0.38], power: 3.4 }], position: [0, 0, h * 0.5], rotation: ALONG['-y'], material: 'carbon_fiber', color: s.color, fill: 0.06 });
      k.add('intake-mouth', 'intake mouth', { kind: 'loft', sections: [{ z: 0, size: [w * 0.5, h * 0.28], power: 3.4 }, { z: L * 0.004, size: [w * 0.5, h * 0.28], power: 3.4 }], position: [0, 0, h * 0.5], rotation: ALONG['-y'], material: 'abs', color: '#050608', specs: { massG: 1 } });
    }
    k.port('nose', [0, -L * 0.5, -h * 0.11], [0, -1, 0]);
    k.port('chin', [0, -L * 0.27, -h * 0.4], [0, 0, 1].map((v) => -v) as Vec3, [0, -1, 0]);
    k.port('top', [0, L * 0.06, h * 0.49], [0, 0, 1], [0, 1, 0]);
    k.port('tail', [0, L * 0.5, h * 0.06], [0, 1, 0]);
    k.port('belly', [0, 0, -h * 0.49], [0, 0, -1], [0, -1, 0]);
    k.port('inside', [0, -L * 0.12, -h * 0.34], [0, 0, 1], [0, 1, 0]);
  }
});

export const fin = defineComponent({
  use: 'tail_fin',
  also: ['vertical_fin', 'stabilizer_fin', 'tail', 'rudder'],
  label: 'Fin',
  about: 'an upright fin with a rudder, standing on the origin and rising along +Z, leading edge at -Y. cant leans it outward to +X; mirror it for a pair.',
  params: { height: N(140, 5, 20000, ''), root: N(160, 5, 20000, ''), tip: N(0, 0, 20000, '0 picks one'), sweep: N(40, -20, 72, ''), cant: N(0, -80, 80, ''), rudder: B(true, ''), color: K('#2b3038', ''), accent: K('#c9ced6', 'rudder') },
  build: ({ n, s, b }, k) => {
    const { height: H, root } = n;
    const tip = n.tip || root * 0.42;
    const part = b.rudder ? 0.74 : 1;
    const lay: Vec3 = [0, 270 + n.cant, 0];
    k.add('fin', 'fin', { kind: 'wing', side: 'right', span: H, rootChord: root * part, tipChord: tip * part, sweep: n.sweep, thickness: 0.09, camber: 0, position: [0, (root * (part - 1)) / 2, 0], rotation: lay, material: 'carbon_fiber', color: s.color, note: 'Keeps the nose pointed where the craft is going.' });
    if (b.rudder) {
      // The rudder's hinge line runs from the fin's own trailing edge at the root to the one at the tip.
      const back = Math.tan((n.sweep * Math.PI) / 180) * H;
      const hinge = (Math.atan2(back + tip * part - root * part, H) * 180) / Math.PI;
      const c0 = root * (1 - part) * 0.94;
      k.add('rudder', 'rudder', { kind: 'wing', side: 'right', span: H * 0.94, rootChord: c0, tipChord: tip * (1 - part) * 0.94, sweep: hinge, thickness: 0.15, camber: 0, position: [0, -root / 2 + root * part + root * 0.012 + c0 / 2, 0], rotation: lay, material: 'carbon_fiber', color: s.accent });
    }
    k.add('foot', 'fin fairing', { kind: 'loft', sections: [{ z: -root * 0.5, size: [root * 0.02, root * 0.02] }, { z: -root * 0.2, size: [root * 0.13, root * 0.09] }, { z: root * 0.2, size: [root * 0.13, root * 0.09] }, { z: root * 0.52, size: [root * 0.02, root * 0.02] }], rotation: ALONG['-y'], material: 'carbon_fiber', color: s.color });
    k.port('base', [0, 0, 0], [0, 0, -1]);
  }
});

export const landingGear = defineComponent({
  use: 'landing_gear',
  also: ['undercarriage', 'skids', 'landing_legs', 'gear_legs'],
  label: 'Landing gear',
  about: 'what a craft stands on, hanging from its mount at the origin (mount it on a belly or chin port): tricycle wheels, skids or four sprung legs.',
  params: { height: N(90, 5, 9000, ''), track: N(180, 5, 15000, 'left to right'), base: N(240, 5, 20000, 'front to back'), style: C(['tricycle', 'skids', 'legs'], ''), wheel: N(0, 0, 3000, 'wheel diameter; 0 picks one'), mount: N(0, 0, 9000, 'how far apart the main legs meet the craft; 0 picks one'), color: K(TONE.gunmetal, ''), accent: K(TONE.silver, '') },
  build: ({ n, s }, k) => {
    // It hangs along +Z (away from the craft). The craft's front is at +Y once it is mounted under a belly port.
    const H = n.height;
    const [x, y] = [n.track / 2, n.base / 2];
    const r = Math.max(1.2, H * 0.045);
    const pair = { type: 'mirror', axis: 'x' } as const;
    if (s.style === 'skids') {
      for (const [i, at] of [y * 0.62, -y * 0.62].entries()) k.add(i ? 'bow-back' : 'bow-front', 'cross bow', { kind: 'pipe', path: [[-x, at, H - r], [-x * 0.72, at, H * 0.3], [-x * 0.3, at, 0], [x * 0.3, at, 0], [x * 0.72, at, H * 0.3], [x, at, H - r]], smooth: true, section: [r * 2.6, r * 1.3], power: 4, fill: 0.5, material: 'carbon_fiber', color: s.color });
      k.add('skid', 'skid', { kind: 'pipe', fill: 0.4, radius: r, path: [[x, y * 1.16, H - r * 5], [x, y * 0.95, H - r], [x, -y, H - r]], material: 'carbon_fiber', color: s.color, repeat: pair });
      for (const [i, at] of [y * 0.6, -y * 0.78].entries()) k.add(`pad-${i + 1}`, 'foam pad', { kind: 'cylinder', radius: r * 1.6, height: y * 0.2, position: [x, at, H - r], rotation: ALONG.y, material: 'foam', color: TONE.ink, repeat: pair });
    } else if (s.style === 'legs') {
      for (const [i, at] of [y, -y].entries()) {
        const tag = i ? 'back' : 'front';
        k.add(`leg-${tag}`, 'leg', { kind: 'pipe', path: [[x * 0.42, at * 0.42, 0], [x * 0.8, at * 0.8, H * 0.35], [x, at, H * 0.92]], smooth: true, section: [r * 2.8, r * 1.5], power: 4, scale: [1.3, 1, 0.7], material: 'carbon_fiber', color: s.color, repeat: pair });
        k.bar(`strut-${tag}`, 'gas strut', [x * 0.3, at * 0.3, 0], [x * 0.86, at * 0.86, H * 0.5], r * 0.55, { material: 'stainless', repeat: pair });
        k.add(`foot-${tag}`, 'foot', { kind: 'lathe', profile: [[0, 0], [r * 2.6, 0], [r * 2.2, -r * 0.8], [r, -r * 1.4], [0, -r * 1.4]], position: [x, at, H], material: 'rubber', repeat: pair });
      }
    } else {
      const w = n.wheel || H * 0.42;
      const leg = (key: string, label: string, top: Vec3, foot: Vec3, twin: boolean): void => {
        const rep = twin ? { repeat: pair } : {};
        const mid: Vec3 = [mix(top[0], foot[0], 0.55), mix(top[1], foot[1], 0.55), mix(top[2], foot[2], 0.55)];
        k.bar(`${key}-tube`, `${label} strut`, top, mid, r * 1.25, { material: 'aluminum', color: s.color, fill: 0.3, ...rep });
        k.bar(`${key}-piston`, `${label} piston`, mid, [foot[0], foot[1], foot[2]], r * 0.8, { material: 'stainless', fill: 0.3, ...rep });
        k.bar(`${key}-brace`, `${label} drag brace`, [top[0] * 0.6, top[1] - H * 0.42, 0], mid, r * 0.6, { material: 'aluminum', color: s.accent, fill: 0.4, ...rep });
        k.add(`${key}-tyre`, `${label} tyre`, { kind: 'torus', radius: w * 0.36, tubeRadius: w * 0.14, position: foot, rotation: ALONG.x, material: 'rubber', color: TONE.ink, fill: 0.3, ...rep });
        k.add(`${key}-hub`, `${label} wheel`, { kind: 'lathe', profile: [[0, -w * 0.11], [w * 0.1, -w * 0.12], [w * 0.24, -w * 0.05], [w * 0.29, -w * 0.09], [w * 0.29, w * 0.09], [w * 0.24, w * 0.05], [w * 0.1, w * 0.12], [0, w * 0.11]], position: foot, rotation: ALONG.x, material: 'aluminum', color: s.accent, fill: 0.4, ...rep });
      };
      leg('main', 'main gear', [n.mount ? n.mount / 2 : x * 0.62, -y * 0.55, 0], [x, -y * 0.6, H - w / 2], true);
      leg('nose', 'nose gear', [0, y, 0], [0, y * 1.06, H - w / 2], false);
    }
    k.port('mount', [0, 0, 0], [0, 0, -1]);
  }
});

export const AIRFRAME = [airframeWing, fuselage, fin, landingGear];
