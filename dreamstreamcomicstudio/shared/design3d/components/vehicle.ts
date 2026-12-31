// Running gear and rider parts: wheels, forks, swingarms, shocks, bars, seats, lamps and chain drives.
// Sizes that a figure does not set follow ordinary practice for the size that is set.

import type { Vec3 } from '../spec.js';
import { ALONG, B, C, K, N, TONE, aim, defineComponent, type Kit } from './kit.js';

const RAD = Math.PI / 180;
/** A point on a wheel's plane (Y back, Z up) at an angle from straight up. */
const spin = (r: number, deg: number, x = 0): Vec3 => [x, r * Math.sin(deg * RAD), r * Math.cos(deg * RAD)];

/** A brake disc on an axle along X: a wave-edged ring with drilled rows, on a spider of bobbins. */
const brakeDisc = (k: Kit, key: string, x: number, d: number, hub: number, side: 1 | -1, accent: string): void => {
  const r = d / 2;
  const ring: [number, number][] = Array.from({ length: 72 }, (_, i) => {
    const a = (i / 72) * Math.PI * 2;
    const e = r * (1 - 0.022 * (1 + Math.cos(a * 9)));
    return [e * Math.cos(a), e * Math.sin(a)];
  });
  const holes = [{ x: 0, y: 0, d: d * 0.66 }];
  for (let i = 0; i < 18; i += 1) {
    const a = (i / 18) * Math.PI * 2;
    const e = r * (0.76 + 0.06 * (i % 3));
    holes.push({ x: e * Math.cos(a), y: e * Math.sin(a), d: Math.max(2, d * 0.024) });
  }
  k.add(key, 'brake disc', { kind: 'extrude', profile: ring, holes, height: Math.max(2.5, d * 0.016), position: [x, 0, 0], rotation: ALONG.x, material: 'stainless', note: 'Drilled, wave-edged rotor the caliper clamps to slow the wheel.' });
  k.add(`${key}-carrier`, 'disc carrier', { kind: 'pipe', path: [[x - side * 2, 0, Math.min(d * 0.13, hub * 0.7)], [x - side * 2, d * 0.05, d * 0.35]], section: [Math.max(3, d * 0.018), d * 0.05], material: 'aluminum', color: accent, repeat: { type: 'radial', count: 6, axis: 'x' } });
};

export const wheel = defineComponent({
  use: 'wheel',
  also: ['tire', 'tyre', 'rim'],
  label: 'Wheel',
  about: 'a complete wheel on an axle along X: tyre with tread, rim, spokes, hub, optional brake discs. Mounts on an "axle" port.',
  mount: 'x',
  params: {
    diameter: N(600, 20, 4000, 'over the tyre'),
    width: N(130, 5, 1500, 'of the tyre'),
    rim: N(0, 0, 3600, 'rim diameter; 0 picks a normal one'),
    style: C(['spoke', 'twin', 'mesh', 'turbine', 'aero', 'wire', 'solid'], 'spoke pattern; aero is a covered futuristic disc'),
    spokes: N(5, 3, 36, ''),
    tread: C(['road', 'block', 'slick'], ''),
    profile: C(['round', 'square'], 'round for two-wheelers, square for cars and rovers'),
    discs: N(0, 0, 2, 'brake discs'),
    disc: N(0, 0, 900, 'brake disc diameter; 0 picks one'),
    hub: N(0, 0, 900, 'width of the hub along the axle; 0 picks one'),
    color: K(TONE.graphite, 'rim'),
    accent: K(TONE.gold, 'hub, disc carriers'),
    glow: K('', 'a light ring in the rim')
  },
  build: ({ n, s, given }, k) => {
    const R = n.diameter / 2;
    const W = n.width;
    const Rr = n.rim ? Math.min(n.rim / 2, R * 0.93) : R * (s.profile === 'round' ? 0.73 : 0.66);
    const rimW = W * 0.72;
    const hub = n.hub || Math.max(W * 0.95, R * 0.18);
    const hubR = Math.max(R * 0.09, 6);
    const spokes = given.has('spokes') ? Math.round(n.spokes) : s.style === 'wire' ? 32 : s.style === 'turbine' ? 11 : s.style === 'mesh' ? 10 : n.spokes;
    const unit = R / 300;

    // The tyre's cross-section: bead, sidewall, shoulder, crown.
    const squareness = s.profile === 'round' ? 2.1 : 5;
    const mid = (R + Rr) / 2;
    const deep = (R - Rr) / 2;
    const section: [number, number][] = [];
    for (let i = 0; i <= 20; i += 1) {
      const a = (-158 + (316 * i) / 20) * RAD;
      const c = Math.cos(a);
      const e = Math.sin(a);
      const pow = c > 0 ? 2 / squareness : 0.5;
      // The bead sits a hair inside the rim's seat, whatever rim is asked for.
      const radial = c > 0 ? Math.abs(c) ** pow : -Math.min(1.01, Math.abs(c) ** pow * 1.08);
      section.push([mid + deep * radial, (W / 2) * Math.sign(e) * Math.abs(e) ** (s.profile === 'round' ? 0.86 : 0.45)]);
    }
    k.add('tyre', 'tyre', { kind: 'lathe', profile: section, rotation: ALONG.x, material: 'rubber', fill: 0.42, note: 'Grips the road and is the first spring between the vehicle and the ground.' });
    if (s.tread === 'block') {
      const rows = s.profile === 'round' ? [-0.3, 0, 0.3] : [-0.36, -0.12, 0.12, 0.36];
      const count = Math.max(14, Math.round((Math.PI * R) / (W * 0.24)));
      rows.forEach((at, i) => {
        const drop = s.profile === 'round' ? R - deep * (1 - Math.sqrt(1 - (2 * at) ** 2)) : R;
        k.add(`tread-${i + 1}`, 'tread blocks', {
          kind: 'box',
          size: [W * 0.19, ((2 * Math.PI * R) / count) * 0.62, R * 0.05],
          round: R * 0.006,
          position: [at * W, 0, drop],
          rotation: [0, s.profile === 'round' ? at * 95 : 0, i % 2 ? 9 : -9],
          material: 'rubber',
          repeat: { type: 'radial', count: Math.min(56, count), axis: 'x', about: [0, 0, 0], start: i % 2 ? 180 / count : 0 }
        });
      });
    } else if (s.tread === 'road') {
      for (const side of [1, -1] as const) {
        const cut = (at: number): Vec3 => [side * at * W, side * W * 0.14 * (at * 4 - 0.6), R - deep * (1 - Math.sqrt(Math.max(0, 1 - (2 * at) ** 2))) * (s.profile === 'round' ? 1 : 0.12) + unit * 0.3];
        k.add(`sipes-${side > 0 ? 'right' : 'left'}`, 'tread grooves', { kind: 'pipe', path: [cut(0.06), cut(0.2), cut(0.36)], smooth: true, section: [W * 0.035, unit * 2.2], color: '#0b0c0e', material: 'rubber', repeat: { type: 'radial', count: 26, axis: 'x', start: side > 0 ? 0 : 7 } });
      }
    }
    k.add('band', 'sidewall ring', { kind: 'torus', radius: Rr + deep * 0.42, tubeRadius: Math.max(0.6, unit * 1.3), position: [W * 0.455, 0, 0], rotation: ALONG.x, material: 'rubber', color: '#3a3e45', repeat: { type: 'mirror', axis: 'x' } });

    const w = rimW / 2;
    const lip = Math.max(2, R * 0.022);
    k.add('rim', 'rim', {
      kind: 'lathe',
      profile: [[Rr + lip * 0.7, -w], [Rr + lip * 0.7, -w + lip * 0.7], [Rr - lip * 0.4, -w + lip * 1.4], [Rr - lip * 1.6, -w * 0.4], [Rr - lip * 1.6, w * 0.4], [Rr - lip * 0.4, w - lip * 1.4], [Rr + lip * 0.7, w - lip * 0.7], [Rr + lip * 0.7, w], [Rr - lip * 0.5, w], [Rr - lip * 2.6, w * 0.45], [Rr - lip * 2.6, -w * 0.45], [Rr - lip * 0.5, -w]],
      rotation: ALONG.x,
      material: 'aluminum',
      color: s.color,
      note: 'Holds the tyre and carries the load to the spokes.'
    });
    const inner = Rr - lip * 2;
    if (s.style === 'solid') {
      k.add('web', 'wheel disc', { kind: 'lathe', profile: [[hubR * 0.8, -w * 0.5], [inner, -w * 0.25], [inner, w * 0.25], [hubR * 0.8, w * 0.5]], rotation: ALONG.x, material: 'aluminum', color: s.color });
      k.add('web-hole', 'lightening hole', { kind: 'cylinder', radius: inner * 0.15, height: W, position: spin(inner * 0.62, 0), rotation: ALONG.x, cut: 'web', parent: 'web', material: 'aluminum' });
    } else if (s.style === 'aero') {
      for (const side of [1, -1] as const) {
        const tag = side > 0 ? 'right' : 'left';
        k.add(`cover-${tag}`, 'aero cover', { kind: 'lathe', profile: [[hubR * 0.7, side * w * 0.86], [inner * 0.55, side * w * 0.98], [inner, side * w * 0.8], [inner, side * w * 0.66], [inner * 0.55, side * w * 0.82], [hubR * 0.7, side * w * 0.7]], rotation: ALONG.x, material: 'carbon_fiber', color: s.color, note: 'Closed face that keeps the air smooth over the wheel.' });
        k.add(`blade-${tag}`, 'cover blades', { kind: 'pipe', path: [spin(hubR * 2.1, 0, side * w * 0.95), spin(inner * 0.55, 16, side * w * 1.04), spin(inner * 0.95, 40, side * w * 0.86)], smooth: true, section: [R * 0.012, R * 0.06], scale: [0.5, 1, 0.55], material: 'aluminum', color: s.accent, repeat: { type: 'radial', count: 7, axis: 'x' } });
      }
    } else if (s.style === 'wire') {
      for (const side of [1, -1] as const) {
        k.bar(`wires-${side > 0 ? 'right' : 'left'}`, 'wire spokes', spin(hubR * 1.25, side * 62, side * hub * 0.32), spin(Rr - lip * 1.4, 0, side * w * 0.12), Math.max(0.8, unit * 2), { material: 'stainless', repeat: { type: 'radial', count: Math.max(6, Math.round(spokes / 4)), axis: 'x' } });
        k.bar(`wires-${side > 0 ? 'right' : 'left'}-2`, 'wire spokes', spin(hubR * 1.25, side * -62, side * hub * 0.36), spin(Rr - lip * 1.4, 180 / Math.max(6, Math.round(spokes / 4)), side * w * 0.12), Math.max(0.8, unit * 2), { material: 'stainless', repeat: { type: 'radial', count: Math.max(6, Math.round(spokes / 4)), axis: 'x' } });
      }
    } else if (s.style === 'turbine') {
      k.add('spokes', 'turbine spokes', { kind: 'pipe', path: [spin(hubR * 0.9, 0), spin(inner * 0.45, 9), spin(inner * 0.78, 26), spin(inner, 48)], smooth: true, section: [rimW * 0.52, R * 0.045], power: 3, scale: [0.85, 0.9, 0.8, 0.9], material: 'aluminum', color: s.color, repeat: { type: 'radial', count: spokes, axis: 'x' }, note: 'Curved spokes that draw air across the brakes as they turn.' });
    } else {
      const spread = s.style === 'spoke' ? 0 : s.style === 'twin' ? 13 : 30;
      const legs = spread ? [spread, -spread] : [0];
      legs.forEach((deg, i) => {
        k.add(`spokes${i ? '-b' : ''}`, 'spokes', { kind: 'pipe', path: [spin(hubR * 0.9, 0), spin(inner * 0.5, deg * 0.35), spin(inner, deg)], smooth: true, section: [rimW * (s.style === 'mesh' ? 0.3 : 0.44), R * (s.style === 'mesh' ? 0.035 : spread ? 0.06 : 0.11)], power: 3.4, scale: [1.15, 0.72, 1.05], material: 'aluminum', color: s.color, repeat: { type: 'radial', count: spokes, axis: 'x' }, note: 'Carries the load from the rim to the hub.' });
      });
    }
    k.add('hub', 'hub', { kind: 'lathe', profile: s.style === 'wire'
        ? [[hubR * 0.34, -hub / 2], [hubR * 0.92, -hub / 2], [hubR * 0.92, -hub * 0.4], [hubR * 1.4, -hub * 0.37], [hubR * 1.4, -hub * 0.31], [hubR * 0.85, -hub * 0.26], [hubR * 0.85, hub * 0.26], [hubR * 1.4, hub * 0.31], [hubR * 1.4, hub * 0.37], [hubR * 0.92, hub * 0.4], [hubR * 0.92, hub / 2], [hubR * 0.34, hub / 2]]
        : [[hubR * 0.34, -hub / 2], [hubR * 0.92, -hub / 2], [hubR, -hub * 0.42], [hubR * 0.8, -hub * 0.3], [hubR * 1.25, -hub * 0.12], [hubR * 1.25, hub * 0.12], [hubR * 0.8, hub * 0.3], [hubR, hub * 0.42], [hubR * 0.92, hub / 2], [hubR * 0.34, hub / 2]], rotation: ALONG.x, material: 'aluminum', color: s.accent, note: 'Turns on the axle through two bearings.' });
    k.add('axle', 'axle', { kind: 'cylinder', radius: hubR * 0.36, height: hub + hubR * 0.5, rotation: ALONG.x, material: 'steel' });
    if (s.glow) k.add('light', 'light ring', { kind: 'torus', radius: Rr - lip * 1.4, tubeRadius: Math.max(0.7, R * 0.007), position: [w * 0.93, 0, 0], rotation: ALONG.x, color: s.glow, glow: 1, material: 'acrylic', repeat: { type: 'mirror', axis: 'x' }, specs: { massG: 20 } });
    const discs = Math.round(n.discs);
    const d = n.disc || Rr * 2 * (discs > 1 ? 0.74 : 0.6);
    const dx = hub * 0.42;
    if (discs > 0) brakeDisc(k, 'disc', dx, d, hubR, 1, s.accent);
    if (discs > 1) brakeDisc(k, 'disc-left', -dx, d, hubR, -1, s.accent);
    k.port('axle', [0, 0, 0], [1, 0, 0]);
    k.port('right', [hub / 2, 0, 0], [1, 0, 0]);
    k.port('left', [-hub / 2, 0, 0], [-1, 0, 0]);
    k.sweep({ at: [0, 0, 0], dir: [1, 0, 0], radius: R, half: W / 2, what: 'the turning wheel' });
  }
});

/** A brake caliper gripping a disc at `at`, its long side along `along` (in the plane of the disc, across X). */
const caliper = (k: Kit, key: string, at: Vec3, along: Vec3, size: number, color: string): void => {
  k.add(key, 'brake caliper', { kind: 'loft', sections: [{ z: -size * 0.5, size: [size * 0.42, size * 0.3], power: 4 }, { z: -size * 0.3, size: [size * 0.52, size * 0.46], power: 4 }, { z: size * 0.3, size: [size * 0.52, size * 0.46], power: 4 }, { z: size * 0.5, size: [size * 0.42, size * 0.3], power: 4 }], position: at, rotation: aim(along, [1, 0, 0]), material: 'aluminum', color, specs: { massG: size * 9 }, note: 'Squeezes the pads onto the disc to brake.' });
  k.bolts(`${key}-bolts`, 'caliper bolts', { circle: size * 0.5, count: 2, size: size * 0.12, at: [at[0] + Math.sign(at[0] || 1) * size * 0.25, at[1], at[2]], axis: 'x', out: at[0] < 0 ? -1 : 1 });
};

export const fork = defineComponent({
  use: 'fork',
  also: ['front_fork', 'forks'],
  label: 'Fork',
  about: 'a telescopic front fork, axle at the origin and legs up +Z: legs, clamps, steering stem, calipers. Ports: axle, clamp (bars), lamp, stem.',
  params: {
    length: N(700, 80, 2000, 'axle to top clamp'),
    spacing: N(210, 30, 900, 'between leg centres'),
    leg: N(50, 6, 160, 'outer tube diameter'),
    lead: N(30, 0, 200, 'legs ahead of the steering stem'),
    style: C(['inverted', 'classic', 'blade'], 'blade is a flat futuristic leg'),
    calipers: N(2, 0, 2, ''),
    disc: N(320, 0, 900, 'brake disc diameter it grips'),
    color: K(TONE.gold, 'outer tubes'),
    accent: K(TONE.ink, 'clamps')
  },
  build: ({ n, s }, k) => {
    const L = n.length;
    const x = n.spacing / 2;
    const r = n.leg / 2;
    const pair = { type: 'mirror', axis: 'x' } as const;
    const inverted = s.style !== 'classic';
    if (s.style === 'blade') {
      k.add('blade', 'fork blade', { kind: 'pipe', path: [[x, 0, 0], [x, -r * 0.4, L * 0.35], [x, 0, L * 0.8], [x * 0.94, r * 0.5, L * 1.03]], smooth: true, section: [r * 1.1, r * 3.2], power: 2.6, scale: [0.72, 1, 1.05, 0.7], material: 'carbon_fiber', color: s.color, fill: 0.3, repeat: pair, note: 'A flat carbon leg that cuts the air and carries the wheel.' });
      k.add('blade-edge', 'edge strip', { kind: 'pipe', path: [[x + r * 0.58, -r * 0.4, L * 0.12], [x + r * 0.6, -r * 0.5, L * 0.4], [x + r * 0.58, 0, L * 0.8]], smooth: true, section: [r * 0.12, r * 0.4], material: 'aluminum', color: s.accent, repeat: pair });
    } else {
      const slim = r * 0.8;
      k.bar('slider', 'stanchion', [x, 0, inverted ? L * 0.02 : L * 0.4], [x, 0, inverted ? L * 0.5 : L * 1.02], slim, { material: 'stainless', repeat: pair, note: 'The polished tube that slides as the suspension moves.' });
      k.bar('tube', 'outer tube', [x, 0, inverted ? L * 0.4 : L * 0.02], [x, 0, inverted ? L * 1.02 : L * 0.55], r, { material: 'aluminum', color: s.color, round: r * 0.1, fill: 0.35, repeat: pair });
      const lip = inverted ? L * 0.4 : L * 0.55;
      k.add('seal', 'dust seal', { kind: 'tube', radius: r * 1.1, innerRadius: slim * 0.98, height: r * 0.55, position: [x, 0, lip], material: 'rubber', repeat: pair });
      k.add('cap', 'preload cap', { kind: 'cylinder', radius: r * 0.7, height: r * 0.5, sides: 6, position: [x, 0, L * 1.02 + r * 0.25], material: 'aluminum', color: TONE.red, repeat: pair });
    }
    const foot = n.leg * 1.25;
    k.add('foot', 'axle clamp', { kind: 'loft', sections: [{ z: -foot * 0.55, size: [r * 1.5, r * 1.7], power: 5 }, { z: 0, size: [r * 1.9, r * 2.3], power: 5 }, { z: foot * 0.95, size: [r * 1.75, r * 1.75], power: 3 }], position: [x, 0, 0], material: 'aluminum', color: s.accent, repeat: pair });
    k.bar('axle', 'axle', [-x - r * 1.15, 0, 0], [x + r * 1.15, 0, 0], r * 0.42, { material: 'steel' });
    k.add('axle-nut', 'axle nut', { kind: 'cylinder', radius: r * 0.62, height: r * 0.4, sides: 6, position: [x + r * 1.25, 0, 0], rotation: ALONG.x, material: 'steel' });
    const plate = (at: number, thick: number): void => {
      const w = x + r * 1.35;
      const d = r * 1.5;
      k.add(at > 0.9 ? 'clamp' : 'clamp-lower', at > 0.9 ? 'top clamp' : 'lower clamp', {
        kind: 'extrude',
        smooth: true,
        profile: [[-w, -d * 0.5], [-w * 0.72, -d * 0.86], [-w * 0.3, -d * 0.35], [0, -d * 0.2], [w * 0.3, -d * 0.35], [w * 0.72, -d * 0.86], [w, -d * 0.5], [w, d * 0.45], [w * 0.62, d * 0.8], [r * 1.2, n.lead + r * 1.5], [-r * 1.2, n.lead + r * 1.5], [-w * 0.62, d * 0.8], [-w, d * 0.45]],
        height: thick,
        round: thick * 0.12,
        position: [0, 0, L * at],
        material: 'aluminum',
        color: s.accent,
        note: 'Ties the two legs to the steering stem.'
      });
    };
    plate(0.97, r * 0.8);
    plate(0.74, r * 1.15);
    k.bar('stem', 'steering stem', [0, n.lead, L * 0.72], [0, n.lead, L * 0.995], r * 0.72, { material: 'steel' });
    k.add('stem-nut', 'stem nut', { kind: 'cylinder', radius: r * 0.8, height: r * 0.45, sides: 6, position: [0, n.lead, L * 0.985 + r * 0.45], material: 'aluminum', color: TONE.gold });
    k.add('lamp-plate', 'lamp bracket', { kind: 'box', size: [x * 0.7, r * 0.34, L * 0.27], round: r * 0.1, position: [0, -r * 1.24, L * 0.855], material: 'aluminum', color: s.accent });
    k.add('lamp-ears', 'bracket ears', { kind: 'pipe', path: [[x * 0.3, -r * 1.24, L * 0.74], [x * 0.55, -r * 0.5, L * 0.74]], section: [r * 0.5, r * 0.4], material: 'aluminum', color: s.accent, repeat: pair });
    const grip = Math.min(n.disc / 2, L * 0.42);
    const count = Math.round(n.calipers);
    if (n.disc > 0) {
      const cs = Math.max(20, n.disc * 0.36);
      const at = (side: 1 | -1): Vec3 => [side * (x - r * 1.35), grip * 0.42, grip * 0.72];
      const sides = count > 1 ? ([1, -1] as const) : count ? ([1] as const) : [];
      for (const side of sides) {
        caliper(k, side > 0 ? 'caliper' : 'caliper-left', at(side), [0, 0.72, -0.42], cs, TONE.gold);
        k.bar(side > 0 ? 'mount' : 'mount-left', 'caliper mount', [side * x, 0, grip * 0.5], [side * (x - r * 0.6), grip * 0.4, grip * 0.7], r * 0.42, { material: 'aluminum', color: s.accent });
      }
      k.add('hose', 'brake hose', { kind: 'pipe', radius: Math.max(1.5, r * 0.14), smooth: true, path: [[x - r, grip * 0.5, grip * 0.9], [x + r * 0.7, r * 1.3, L * 0.45], [x + r * 0.6, r * 1.4, L * 0.72], [x * 0.5, n.lead + r * 1.8, L * 1.0]], material: 'rubber' });
    }
    k.port('axle', [0, 0, 0], [1, 0, 0]);
    k.port('clamp', [0, 0, L * 0.97 + r * 0.4], [0, 0, 1], [0, 1, 0]);
    k.port('lamp', [0, -r * 1.4, L * 0.86], [0, -1, 0]);
    k.port('stem', [0, n.lead, L * 0.86], [0, 0, 1], [0, 1, 0]);
  }
});

export const swingarm = defineComponent({
  use: 'swingarm',
  also: ['swing_arm'],
  label: 'Swingarm',
  about: 'a rear swinging arm from its pivot at the origin back along +Y to the axle. Ports: axle, pivot, shock.',
  params: {
    length: N(590, 60, 1600, 'pivot to axle'),
    width: N(250, 30, 1000, 'between the arms'),
    drop: N(60, -300, 500, 'how far the axle is below the pivot'),
    style: C(['twin', 'single', 'trellis'], ''),
    beam: N(70, 6, 220, 'depth of the arm'),
    color: K(TONE.silver, ''),
    accent: K(TONE.ink, '')
  },
  build: ({ n, s }, k) => {
    const x = n.width / 2;
    const L = n.length;
    const h = n.beam;
    const down = -n.drop;
    const single = s.style === 'single';
    const pair = single ? undefined : ({ type: 'mirror', axis: 'x' } as const);
    if (s.style === 'trellis') {
      const top = (t: number): Vec3 => [x, L * t, down * t + h * 0.75 * (1 - t) + h * 0.12];
      const low = (t: number): Vec3 => [x, L * t, down * t - h * 0.55 * (1 - t) - h * 0.12];
      k.add('top-tube', 'top tube', { kind: 'pipe', path: [[x, 0, h * 0.3], top(0.14), top(1)], radius: h * 0.15, material: 'steel', color: s.color, repeat: pair });
      k.add('low-tube', 'lower tube', { kind: 'pipe', path: [[x, 0, -h * 0.3], low(0.14), low(1)], radius: h * 0.15, material: 'steel', color: s.color, repeat: pair });
      const zig: Vec3[] = [low(0.04), top(0.18), low(0.34), top(0.5), low(0.66), top(0.82), low(0.94)];
      for (let i = 1; i < zig.length; i += 1) k.bar(`brace-${i}`, 'brace', zig[i - 1], zig[i], h * 0.09, { material: 'steel', color: s.color, repeat: pair });
    } else {
      k.add('arm', 'arm', { kind: 'pipe', path: [[x * (single ? 0.5 : 0.8), 0, 0], [x, L * 0.24, down * 0.18 + h * 0.18], [x, L * 0.62, down * 0.58 + h * 0.14], [x, L, down]], smooth: true, section: [h * (single ? 0.95 : 0.5), h * 1.35], power: 4, scale: [0.95, 1.12, 0.86, 0.62], material: 'aluminum', color: s.color, fill: 0.22, repeat: pair, note: 'Lets the rear wheel move while keeping it in line.' });
      k.add('rib', 'stiffening rib', { kind: 'pipe', path: [[x + h * (single ? 0.46 : 0.25), L * 0.16, down * 0.12 + h * 0.2], [x + h * (single ? 0.46 : 0.25), L * 0.6, down * 0.56 + h * 0.12]], section: [h * 0.09, h * 0.5], material: 'aluminum', color: s.accent, repeat: pair });
      k.bar('bridge', 'bridge', [-x, L * 0.3, down * 0.26 + h * 0.22], [x, L * 0.3, down * 0.26 + h * 0.22], h * 0.34, { material: 'aluminum', color: s.color, fill: 0.3 });
    }
    k.bar('pivot', 'pivot shaft', [-x - h * 0.42, 0, 0], [x + h * 0.42, 0, 0], h * 0.17, { material: 'steel' });
    k.add('pivot-tube', 'pivot tube', { kind: 'tube', radius: h * 0.42, innerRadius: h * 0.17, height: x * 2 + h * 0.2, rotation: ALONG.x, material: 'aluminum', color: s.accent });
    k.add('dropout', 'axle block', { kind: 'box', size: [h * 0.3, h * 1.05, h * 0.62], round: h * 0.08, position: [x, L, down], material: 'aluminum', color: s.accent, repeat: pair });
    k.bar('axle', 'axle', [single ? 0 : -x - h * 0.3, L, down], [x + h * 0.34, L, down], h * 0.16, { material: 'steel' });
    k.add('axle-nut', 'axle nut', { kind: 'cylinder', radius: h * 0.28, height: h * 0.2, sides: 6, position: [x + h * 0.38, L, down], rotation: ALONG.x, material: 'steel' });
    k.port('axle', [0, L, down], [1, 0, 0]);
    k.port('pivot', [0, 0, 0], [1, 0, 0]);
    k.port('shock', [0, L * 0.3, down * 0.26 + h * 0.5], [0, -0.35, 1]);
  }
});

export const shock = defineComponent({
  use: 'shock',
  also: ['coilover', 'damper', 'spring'],
  label: 'Shock',
  about: 'a coil-over shock absorber standing on its lower eye at the origin, along +Z. Port: top.',
  params: { length: N(300, 30, 1500, 'eye to eye'), diameter: N(70, 8, 300, 'over the spring'), turns: N(6, 3, 9, ''), reservoir: B(true, 'a side reservoir'), color: K(TONE.red, 'the spring'), accent: K(TONE.gold, 'the body') },
  build: ({ n, s, b }, k) => {
    const L = n.length;
    const r = n.diameter / 2;
    const wire = r * 0.16;
    const lo = L * 0.16;
    const hi = L * 0.78;
    const turns = Math.round(n.turns);
    const path: Vec3[] = Array.from({ length: turns * 8 + 1 }, (_, i) => {
      const a = (i / 8) * Math.PI * 2;
      return [(r - wire) * Math.cos(a), (r - wire) * Math.sin(a), lo + wire + ((hi - lo - wire * 2) * i) / (turns * 8)];
    });
    k.add('spring', 'spring', { kind: 'pipe', path, smooth: true, radius: wire, material: 'steel', color: s.color, note: 'Carries the weight; the damper inside stops it bouncing.' });
    k.bar('rod', 'damper rod', [0, 0, L * 0.05], [0, 0, L * 0.5], r * 0.2, { material: 'stainless' });
    k.bar('body', 'damper body', [0, 0, L * 0.4], [0, 0, L * 0.95], r * 0.5, { material: 'aluminum', color: s.accent });
    k.add('seat-low', 'lower spring seat', { kind: 'cylinder', radius: r * 1.04, height: L * 0.03, position: [0, 0, lo], material: 'aluminum', color: TONE.ink });
    k.add('seat-high', 'preload collar', { kind: 'cylinder', radius: r * 1.04, height: L * 0.045, position: [0, 0, hi], material: 'aluminum', color: TONE.ink });
    for (const [key, z] of [['eye-low', 0], ['eye-high', L]] as [string, number][]) {
      k.add(key, 'mounting eye', { kind: 'tube', radius: r * 0.4, innerRadius: r * 0.17, height: r * 0.8, position: [0, 0, z], rotation: ALONG.x, material: 'aluminum', color: TONE.ink });
      k.bar(`${key}-bolt`, 'mounting bolt', [-r * 0.62, 0, z], [r * 0.62, 0, z], r * 0.17, { material: 'steel' });
    }
    k.bar('neck-low', 'lower neck', [0, 0, r * 0.3], [0, 0, lo], r * 0.3, { material: 'aluminum', color: TONE.ink });
    k.bar('neck-high', 'upper neck', [0, 0, L * 0.9], [0, 0, L - r * 0.25], r * 0.34, { material: 'aluminum', color: TONE.ink });
    if (b.reservoir) {
      k.bar('reservoir', 'reservoir', [r * 1.35, 0, L * 0.5], [r * 1.35, 0, L * 0.92], r * 0.36, { material: 'aluminum', color: s.accent, round: r * 0.1 });
      k.bar('reservoir-link', 'reservoir link', [0, 0, L * 0.88], [r * 1.35, 0, L * 0.88], r * 0.2, { material: 'aluminum', color: TONE.ink });
    }
    k.port('top', [0, 0, L], [0, 0, 1]);
  }
});

export const handlebar = defineComponent({
  use: 'handlebar',
  also: ['handlebars', 'bars'],
  label: 'Handlebar',
  about: 'bars with grips, levers, switches, mirrors and a dash, clamped at the origin; forward is -Y.',
  params: { width: N(740, 80, 1400, ''), rise: N(50, -120, 400, ''), pullback: N(60, -60, 300, ''), mirrors: C(['bar_end', 'stalk', 'none'], ''), dash: B(true, 'a screen in the middle'), color: K(TONE.ink, ''), accent: K(TONE.silver, '') },
  build: ({ n, s, b }, k) => {
    const x = n.width / 2;
    const u = n.width / 740;
    const r = 11 * u;
    const end: Vec3 = [x, n.pullback, n.rise];
    const inner: Vec3 = [x * 0.6, n.pullback * 0.55, n.rise * 0.98];
    k.add('bar', 'bar', { kind: 'pipe', radius: r, path: [[-x, n.pullback, n.rise], [-inner[0], inner[1], inner[2]], [-x * 0.22, 0, 14 * u], [x * 0.22, 0, 14 * u], inner, end], material: 'aluminum', color: s.color });
    const pair = { type: 'mirror', axis: 'x' } as const;
    k.add('riser', 'bar clamp', { kind: 'box', size: [34 * u, 40 * u, 34 * u], round: 7 * u, position: [x * 0.13, 0, 14 * u], material: 'aluminum', color: s.accent, repeat: pair });
    const dir: Vec3 = [end[0] - inner[0], end[1] - inner[1], end[2] - inner[2]];
    const on = (t: number): Vec3 => [inner[0] + dir[0] * t, inner[1] + dir[1] * t, inner[2] + dir[2] * t];
    k.bar('grip', 'grip', on(0.42), on(0.97), r * 1.45, { material: 'rubber', repeat: pair });
    k.add('grip-rings', 'grip ribs', { kind: 'torus', radius: r * 1.45, tubeRadius: r * 0.13, position: on(0.5), rotation: aim(dir), material: 'rubber', color: '#101114', repeat: pair });
    k.add('switch', 'switch block', { kind: 'box', size: [r * 2.6, r * 3.2, r * 3.4], round: r * 0.5, position: on(0.3), material: 'abs', color: s.color, repeat: pair });
    k.add('button', 'button', { kind: 'cylinder', radius: r * 0.5, height: r * 0.5, position: [on(0.3)[0], on(0.3)[1] + r * 1.7, on(0.3)[2] + r * 0.4], rotation: ALONG.y, material: 'abs', color: TONE.red, repeat: pair });
    k.add('lever', 'lever', { kind: 'pipe', path: [[on(0.2)[0], on(0.2)[1] - r * 2.4, on(0.2)[2] - r * 0.3], [on(0.5)[0], on(0.5)[1] - r * 4.6, on(0.5)[2] - r * 0.6], [on(1)[0], on(1)[1] - r * 3.6, on(1)[2] - r * 0.5]], smooth: true, section: [r * 0.9, r * 0.55], power: 3, scale: [1.3, 1, 0.7], material: 'aluminum', color: s.accent, repeat: pair });
    k.add('perch', 'master cylinder', { kind: 'box', size: [r * 4, r * 3, r * 2.2], round: r * 0.5, position: [on(0.12)[0], on(0.12)[1] - r * 1.6, on(0.12)[2]], material: 'aluminum', color: s.color, repeat: pair });
    k.add('cup', 'fluid cup', { kind: 'cylinder', radius: r * 1.1, height: r * 2.2, position: [on(0.1)[0], on(0.1)[1] - r * 1.8, on(0.1)[2] + r * 2.1], material: 'polycarbonate', color: '#d9b45a', repeat: pair });
    if (s.mirrors !== 'none') {
      const base = s.mirrors === 'bar_end' ? end : on(0.16);
      const face: Vec3 = s.mirrors === 'bar_end' ? [end[0] + 34 * u, end[1] - 14 * u, end[2] + 62 * u] : [base[0] + 60 * u, base[1] - 50 * u, base[2] + 130 * u];
      k.add('mirror-arm', 'mirror arm', { kind: 'pipe', radius: 4.5 * u, smooth: true, path: [base, [(base[0] + face[0]) / 2 + 8 * u, (base[1] + face[1]) / 2, (base[2] + face[2]) / 2], face], material: 'aluminum', color: s.color, repeat: pair });
      k.add('mirror', 'mirror', { kind: 'loft', sections: [{ z: -5 * u, size: [70 * u, 34 * u], power: 3 }, { z: 5 * u, size: [92 * u, 48 * u], power: 3 }], position: face, rotation: aim([0, 1, 0.05]), material: 'abs', color: s.color, repeat: pair });
      k.add('mirror-glass', 'mirror glass', { kind: 'loft', sections: [{ z: 0, size: [84 * u, 41 * u], power: 3 }, { z: 1.4 * u, size: [84 * u, 41 * u], power: 3 }], position: [face[0], face[1] + 5.4 * u, face[2]], rotation: aim([0, 1, 0.05]), material: 'stainless', color: '#dfe6ee', repeat: pair });
    }
    if (b.dash) {
      k.add('dash', 'dash', { kind: 'box', size: [136 * u, 14 * u, 82 * u], round: 6 * u, position: [0, -24 * u, 66 * u], rotation: [330, 0, 0], material: 'abs', color: TONE.ink, note: 'Shows speed, charge and range.' });
      k.add('dash-screen', 'screen', { kind: 'box', size: [122 * u, 2 * u, 68 * u], round: 0.9 * u, position: [0, -17.6 * u, 69.4 * u], rotation: [330, 0, 0], material: 'glass', color: '#5fc9ff', glow: 0.55, opacity: 1, specs: { powerW: 5, voltage: 12, massG: 60 } });
      k.bar('dash-mount', 'dash mount', [0, 0, 14 * u], [0, -24 * u, 60 * u], 8 * u, { material: 'aluminum', color: s.color });
    }
    k.port('left', [-x, n.pullback, n.rise], [-1, 0, 0]);
    k.port('right', end, [1, 0, 0]);
  }
});

export const headlight = defineComponent({
  use: 'headlight',
  also: ['headlamp', 'lamp', 'light'],
  label: 'Headlight',
  about: 'a lamp that shines along its +Z (mount it on a "lamp" port): bowl, lens, reflector or light blade.',
  params: { width: N(190, 10, 900, ''), height: N(130, 8, 600, ''), style: C(['ring', 'slit', 'twin', 'classic'], 'slit is a thin futuristic light blade'), color: K(TONE.ink, ''), light: K(TONE.lamp, ''), power: N(0, 0, 400, 'W; 0 picks one') },
  build: ({ n, s }, k) => {
    const w = n.width;
    const h = n.height;
    const d = Math.min(w, h) * 0.75;
    const watts = n.power || Math.max(0.5, Math.min(55, w * h * 0.0014));
    const specs = { powerW: watts, voltage: 12, heatW: watts * 0.5, massG: w * h * 0.011, cooling: 'air' as const };
    const slit = s.style === 'slit';
    k.add('bowl', 'housing', { kind: 'loft', sections: [{ z: 0, size: [w * 0.5, h * 0.5], power: 3 }, { z: d * 0.35, size: [w * 0.86, h * 0.86], power: slit ? 4 : 2.6 }, { z: d * 0.92, size: [w, h], power: slit ? 4 : 2.6 }, { z: d, size: [w * 0.97, h * 0.96], power: slit ? 4 : 2.6 }], material: 'abs', color: s.color });
    k.add('face', 'lens', { kind: 'loft', sections: [{ z: d * 0.99, size: [w * 0.9, h * 0.88], power: slit ? 4 : 2.6 }, { z: d * 1.07, size: [w * 0.8, h * 0.76], power: slit ? 4 : 2.6 }], material: 'glass', color: '#0c1016', opacity: 1 });
    const z = d * 1.08;
    if (slit) {
      for (const [i, y] of [0.2, -0.2].entries()) k.add(`blade${i ? '-low' : ''}`, 'light blade', { kind: 'pipe', path: [[-w * 0.4, y * h * 1.35, z - d * 0.05], [-w * 0.18, y * h * 0.8, z], [w * 0.18, y * h * 0.8, z], [w * 0.4, y * h * 1.35, z - d * 0.05]], smooth: true, section: [h * 0.055, h * 0.055], material: 'acrylic', color: s.light, glow: 1, specs: i ? { massG: 20 } : specs });
      k.add('beam', 'projector', { kind: 'sphere', radius: h * 0.11, position: [w * 0.12, 0, z - h * 0.05], material: 'glass', color: s.light, glow: 0.8, opacity: 1, repeat: { type: 'mirror', axis: 'x' } });
    } else if (s.style === 'twin') {
      k.add('beam', 'projector', { kind: 'cylinder', radius: h * 0.27, height: d * 0.1, position: [w * 0.24, 0, z], material: 'glass', color: s.light, glow: 0.9, opacity: 1, repeat: { type: 'mirror', axis: 'x' }, specs: { ...specs, powerW: watts / 2, heatW: watts / 4 } });
      k.add('ring', 'halo', { kind: 'torus', radius: h * 0.33, tubeRadius: h * 0.022, position: [w * 0.24, 0, z], material: 'acrylic', color: s.light, glow: 1, repeat: { type: 'mirror', axis: 'x' } });
    } else {
      const r = Math.min(w, h) / 2;
      k.add('beam', 'projector', { kind: 'cylinder', radius: r * 0.36, height: d * 0.1, position: [0, 0, z], material: 'glass', color: s.light, glow: 0.9, opacity: 1, specs });
      k.add('ring', 'daytime ring', { kind: 'torus', radius: r * 0.72, tubeRadius: r * 0.05, position: [0, 0, z - d * 0.02], material: 'acrylic', color: s.light, glow: 1 });
      k.add('bar', 'centre bar', { kind: 'box', size: [w * 0.82, h * 0.07, d * 0.06], round: h * 0.03, position: [0, 0, z - d * 0.02], material: 'abs', color: TONE.gunmetal });
    }
    k.port('back', [0, 0, 0], [0, 0, -1]);
  }
});

export const seat = defineComponent({
  use: 'seat',
  also: ['saddle'],
  label: 'Seat',
  about: 'a stitched saddle on its base, lying along Y with the nose at -Y; its underside is at the origin.',
  params: { length: N(420, 50, 1600, ''), width: N(280, 40, 900, 'at the back'), nose: N(130, 20, 700, 'width at the front'), thickness: N(70, 8, 300, ''), kick: N(40, -100, 300, 'how far the back rises'), color: K('#1b1c20', ''), accent: K('#8c1c2c', 'stitching') },
  build: ({ n, s }, k) => {
    const L = n.length;
    const t = n.thickness;
    const at = (f: number, w: number, h: number, lift: number) => ({ z: (0.5 - f) * L, size: [w, h] as [number, number], power: 3.4, offset: [0, lift + h / 2] as [number, number] });
    const kick = n.kick;
    k.add('pad', 'saddle', { kind: 'loft', sections: [at(1, n.width * 0.72, t * 0.5, kick * 1.05), at(0.93, n.width * 0.93, t, kick), at(0.7, n.width, t * 1.05, kick * 0.25), at(0.4, n.width * 0.78, t, 0), at(0.12, n.nose, t * 0.95, kick * 0.12), at(0, n.nose * 0.66, t * 0.45, kick * 0.3)], rotation: [90, 0, 0], material: 'fabric', color: s.color, specs: { massG: L * n.width * t * 9e-5 }, note: 'Foam saddle, narrow at the front so feet reach the ground.' });
    k.add('base', 'seat pan', { kind: 'loft', sections: [at(0.98, n.width * 0.7, t * 0.2, kick - t * 0.12), at(0.7, n.width * 0.9, t * 0.2, kick * 0.25 - t * 0.12), at(0.4, n.width * 0.7, t * 0.2, -t * 0.12), at(0.02, n.nose * 0.7, t * 0.2, kick * 0.2 - t * 0.12)], rotation: [90, 0, 0], material: 'abs', color: TONE.ink });
    for (const side of [1, -1] as const) {
      const p = (f: number, w: number, lift: number): Vec3 => [side * w * 0.36, (f - 0.5) * L, lift];
      k.add(`seam-${side > 0 ? 'right' : 'left'}`, 'stitching', { kind: 'pipe', radius: Math.max(0.8, t * 0.022), smooth: true, path: [p(0.08, n.nose, kick * 0.14 + t * 0.89), p(0.4, n.width * 0.78, t * 0.94), p(0.7, n.width, kick * 0.25 + t * 0.99), p(0.9, n.width * 0.95, kick * 0.96 + t * 0.94)], material: 'fabric', color: s.accent });
    }
  }
});

/** A toothed wheel's outline. */
const teeth = (count: number, root: number, tip: number, sharp: number): [number, number][] => {
  const out: [number, number][] = [];
  const n = Math.min(count, 60);
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * Math.PI * 2;
    const p = (Math.PI * 2) / n;
    for (const [f, r] of [[0, root], [0.22, root], [0.5 - sharp, tip], [0.5 + sharp, tip]] as [number, number][]) out.push([r * Math.cos(a + (f - 0.5) * p), r * Math.sin(a + (f - 0.5) * p)]);
  }
  return out;
};

export const gear = defineComponent({
  use: 'gear',
  also: ['spur_gear', 'cog', 'sprocket'],
  label: 'Gear',
  about: 'a toothed wheel with a bored hub, turning about Z. Two gears with the same module mesh when their centres are module × (teeth1 + teeth2) / 2 apart.',
  params: { teeth: N(24, 6, 60, ''), module: N(4, 0.3, 60, 'pitch diameter ÷ teeth'), width: N(16, 1, 400, ''), bore: N(0, 0, 900, '0 picks one'), holes: N(5, 0, 12, 'lightening holes'), color: K('#a9afb8', '') },
  build: ({ n, s }, k) => {
    const pitch = (n.module * Math.round(n.teeth)) / 2;
    const root = pitch - n.module * 1.2;
    const bore = n.bore ? n.bore / 2 : root * 0.22;
    const holes = [{ x: 0, y: 0, d: bore * 2 }];
    const count = root > bore * 3 ? Math.round(n.holes) : 0;
    for (let i = 0; i < count; i += 1) holes.push({ x: root * 0.62 * Math.cos((i / count) * Math.PI * 2), y: root * 0.62 * Math.sin((i / count) * Math.PI * 2), d: root * 0.32 });
    k.add('teeth', 'toothed wheel', { kind: 'extrude', profile: teeth(Math.round(n.teeth), root, pitch + n.module, 0.12), holes, height: n.width, position: [0, 0, n.width / 2], material: 'steel', color: s.color, note: `${Math.round(n.teeth)} teeth, module ${n.module}.` });
    k.add('hub', 'hub', { kind: 'tube', radius: bore * 1.7, innerRadius: bore, height: n.width * 1.5, position: [0, 0, n.width * 0.75], material: 'steel', color: s.color });
    k.port('bore', [0, 0, n.width / 2], [0, 0, 1]);
    k.sweep({ at: [0, 0, n.width / 2], radius: pitch - n.module, half: n.width / 2, what: 'the turning gear' });
  }
});

export const chainDrive = defineComponent({
  use: 'chain_drive',
  also: ['chain', 'belt', 'belt_drive'],
  label: 'Chain drive',
  about: 'two sprockets and their chain or belt in a plane across X. The driving sprocket is at the origin, the driven one at [0, distance, drop].',
  params: { distance: N(590, 40, 3000, ''), drop: N(-60, -900, 900, ''), front: N(90, 10, 600, 'driving sprocket diameter'), rear: N(220, 10, 900, 'driven sprocket diameter'), width: N(16, 2, 120, ''), style: C(['chain', 'belt'], ''), guard: B(true, 'an upper guard'), color: K('#3b3f46', '') },
  build: ({ n, s, b }, k) => {
    const far: Vec3 = [0, n.distance, n.drop];
    const ends: [string, string, Vec3, number][] = [['front', 'drive sprocket', [0, 0, 0], n.front / 2], ['rear', 'rear sprocket', far, n.rear / 2]];
    for (const [key, label, at, r] of ends) {
      const tooth = Math.max(1.5, n.width * 0.4);
      const holes = [{ x: 0, y: 0, d: r * 0.5 }];
      if (r > 45) for (let i = 0; i < 6; i += 1) holes.push({ x: r * 0.62 * Math.cos((i / 6) * Math.PI * 2), y: r * 0.62 * Math.sin((i / 6) * Math.PI * 2), d: r * 0.28 });
      k.add(key, label, { kind: 'extrude', profile: teeth(Math.max(11, Math.min(52, Math.round((r * 2 * Math.PI) / (n.width * 1.1)))), r - tooth, r + tooth * 0.4, 0.09), holes, height: n.width * 0.4, position: at, rotation: ALONG.x, material: 'aluminum', color: key === 'rear' ? TONE.gold : '#8f959d' });
    }
    // The loop: over the tangent points of the two circles, round each one.
    const run = Math.hypot(n.distance, n.drop);
    const lean = Math.atan2(n.drop, n.distance);
    const wrap = Math.asin(Math.max(-0.95, Math.min(0.95, (n.rear - n.front) / 2 / run)));
    const on = (c: Vec3, r: number, a: number): Vec3 => [0, c[1] + r * Math.cos(a + lean), c[2] + r * Math.sin(a + lean)];
    const loop: Vec3[] = [];
    const [rf, rr] = [n.front / 2, n.rear / 2];
    const quarter = Math.PI / 2;
    for (let i = 0; i <= 6; i += 1) loop.push(on(far, rr, quarter + wrap - (i / 6) * (Math.PI + 2 * wrap)));
    for (let i = 0; i <= 6; i += 1) loop.push(on([0, 0, 0], rf, -quarter - wrap - (i / 6) * (Math.PI - 2 * wrap)));
    loop.push(loop[0]);
    k.add('loop', s.style === 'belt' ? 'drive belt' : 'chain', { kind: 'pipe', path: loop, section: [n.width * 0.72, n.width * 0.62], material: s.style === 'belt' ? 'rubber' : 'steel', color: s.color, note: 'Carries the drive to the rear wheel.' });
    if (b.guard) {
      const c = rr * 1.16;
      const f = rf * 1.35;
      k.add('guard', 'chain guard', { kind: 'pipe', path: [on([0, 0, 0], f, quarter + 0.4), on([0, 0, 0], f, quarter - 0.3), on(far, c, quarter + wrap + 0.35), on(far, c, quarter + wrap - 0.4)], smooth: true, section: [n.width * 1.7, Math.max(1.6, n.width * 0.14)], material: 'abs', color: TONE.ink });
      // It is carried by a bracket from a boss on the drive shaft's cover.
      const out = n.width * 1.05;
      const lip = on([0, 0, 0], f, quarter - 0.05);
      k.add('guard-bracket', 'guard bracket', { kind: 'pipe', path: [[n.width * 0.5, lip[1], lip[2]], [out, lip[1], lip[2] - rf * 0.16], [out, 0, 0]], section: [Math.max(2, n.width * 0.2), rf * 0.34], material: 'aluminum', color: '#8f959d' });
      k.add('boss', 'shaft boss', { kind: 'cylinder', radius: rf * 0.4, height: out + n.width * 0.5, round: rf * 0.04, position: [out * 0.5, 0, 0], rotation: ALONG.x, material: 'aluminum', color: '#8f959d' });
    }
    k.port('front', [0, 0, 0], [1, 0, 0]);
    k.port('rear', far, [1, 0, 0]);
  }
});

export const VEHICLE = [wheel, fork, swingarm, shock, handlebar, headlight, seat, gear, chainDrive];
