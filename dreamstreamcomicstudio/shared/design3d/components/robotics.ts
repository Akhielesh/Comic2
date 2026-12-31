// Joints, limbs, hands and rams, and the small mechanical parts that go with them.

import type { Vec3 } from '../spec.js';
import { ALONG, B, C, K, N, TONE, defineComponent } from './kit.js';

export const joint = defineComponent({
  use: 'robot_joint',
  also: ['actuator', 'joint', 'rotary_actuator', 'servo_joint'],
  label: 'Joint',
  about: 'a powered rotary joint standing on its base at the origin, turning about +Z: gearbox housing, output flange, status ring, connector. Port: output.',
  params: { diameter: N(110, 10, 1200, ''), height: N(0, 0, 1500, '0 picks one'), power: N(200, 1, 60000, 'W'), voltage: N(48, 1, 900, ''), color: K(TONE.white, ''), accent: K(TONE.graphite, ''), glow: K('#4fd8ff', '') },
  build: ({ n, s }, k) => {
    const r = n.diameter / 2;
    const H = n.height || n.diameter * 0.95;
    const mass = Math.PI * r * r * H * 0.0026;
    k.add('base', 'base flange', { kind: 'cylinder', radius: r * 0.92, height: H * 0.08, position: [0, 0, H * 0.04], material: 'aluminum', color: s.accent, specs: { massG: mass * 0.08 } });
    k.bolts('base-bolts', 'flange bolts', { circle: r * 1.62, count: 8, size: Math.max(1.2, r * 0.07), at: [0, 0, H * 0.08] });
    k.add('housing', 'gearbox housing', { kind: 'lathe', profile: [[0, H * 0.08], [r * 0.84, H * 0.08], [r, H * 0.2], [r, H * 0.74], [r * 0.9, H * 0.84], [0, H * 0.84]], material: 'aluminum', color: s.color, specs: { massG: mass * 0.76, powerW: n.power, voltage: n.voltage, duty: 0.3, heatW: n.power * 0.2, maxTempC: 90, cooling: 'air' }, note: 'A motor and a strain-wave gearbox in one: strong, precise and without slack.' });
    k.add('band', 'cooling band', { kind: 'torus', radius: r * 0.995, tubeRadius: r * 0.03, position: [0, 0, H * 0.36], material: 'aluminum', color: s.accent, repeat: { type: 'linear', count: 3, step: [0, 0, H * 0.085] }, specs: { massG: mass * 0.005 } });
    k.add('light', 'status ring', { kind: 'torus', radius: r * 0.955, tubeRadius: r * 0.026, position: [0, 0, H * 0.79], material: 'acrylic', color: s.glow, glow: 1, specs: { massG: 3 } });
    k.add('output', 'output flange', { kind: 'cylinder', radius: r * 0.8, height: H * 0.16, position: [0, 0, H * 0.92], material: 'aluminum', color: s.accent, specs: { massG: mass * 0.14 } });
    k.bolts('output-bolts', 'output bolts', { circle: r * 1.22, count: 6, size: Math.max(1.2, r * 0.075), at: [0, 0, H] });
    k.add('plug', 'connector', { kind: 'cylinder', radius: r * 0.16, height: r * 0.3, position: [0, r * 1.06, H * 0.3], rotation: ALONG.y, material: 'nylon', color: TONE.ink, specs: { massG: 6 } });
    k.port('output', [0, 0, H], [0, 0, 1]);
    k.port('base', [0, 0, 0], [0, 0, -1]);
    k.port('side', [0, -r, H * 0.47], [0, -1, 0]);
  }
});

export const link = defineComponent({
  use: 'robot_link',
  also: ['arm_link', 'limb', 'boom'],
  label: 'Arm link',
  about: 'a shaped hollow limb from its base at the origin to its end along +Z, with bosses, a side cover and a cable run. Ports: end, end-side (across, for the next joint), base.',
  params: { length: N(320, 15, 6000, ''), width: N(90, 5, 1200, 'at the base'), taper: N(0.75, 0.2, 1.6, 'end width as a share of the base'), bow: N(0, -900, 900, 'how far its middle bows to -Y'), color: K(TONE.white, ''), accent: K(TONE.graphite, '') },
  build: ({ n, s }, k) => {
    const [L, w] = [n.length, n.width];
    const e = w * n.taper;
    k.add('shell', 'arm shell', { kind: 'loft', sections: [{ z: 0, size: [w, w], power: 3 }, { z: L * 0.12, size: [w * 0.94, w * 0.98], power: 3.4, offset: [0, -n.bow * 0.3] }, { z: L * 0.5, size: [(w + e) * 0.4, (w + e) * 0.44], power: 3.4, offset: [0, -n.bow] }, { z: L * 0.88, size: [e * 0.94, e * 0.98], power: 3.4, offset: [0, -n.bow * 0.3] }, { z: L, size: [e, e], power: 3 }], material: 'aluminum', color: s.color, fill: 0.16, note: 'A hollow casting: stiff, light, and the cables run inside.' });
    for (const [i, z, d] of [[0, L * 0.02, w], [1, L * 0.98, e]] as [number, number, number][]) k.add(`collar-${i + 1}`, 'collar', { kind: 'loft', sections: [{ z: -w * 0.05, size: [d * 1.05, d * 1.05], power: 3 }, { z: w * 0.05, size: [d * 1.05, d * 1.05], power: 3 }], position: [0, 0, z], material: 'aluminum', color: s.accent });
    k.add('cover', 'side cover', { kind: 'loft', sections: [{ z: -L * 0.26, size: [w * 0.12, w * 0.3], power: 3 }, { z: 0, size: [w * 0.12, w * 0.46], power: 4, offset: [0, -n.bow * 0.3] }, { z: L * 0.26, size: [w * 0.12, w * 0.3], power: 3 }], position: [(w + e) * 0.2, -n.bow * 0.68, L / 2], material: 'abs', color: s.accent, repeat: { type: 'mirror', axis: 'x' } });
    k.add('cable', 'cable run', { kind: 'pipe', radius: w * 0.07, smooth: true, path: [[0, w * 0.5, L * 0.06], [0, w * 0.58 - n.bow * 0.45, L * 0.2], [0, (w + e) * 0.25 - n.bow, L * 0.5], [0, e * 0.58 - n.bow * 0.45, L * 0.82], [0, e * 0.5, L * 0.95]], material: 'rubber', color: TONE.ink });
    k.port('end', [0, 0, L], [0, 0, 1]);
    k.port('end-side', [0, 0, L - e * 0.1], [1, 0, 0]);
    k.port('base', [0, 0, 0], [0, 0, -1]);
  }
});

export const gripper = defineComponent({
  use: 'gripper',
  also: ['claw', 'end_effector', 'hand'],
  label: 'Gripper',
  about: 'a parallel gripper on its flange at the origin, fingers along +Z. Port: grasp.',
  params: { size: N(90, 6, 900, 'width of its body'), opening: N(60, 1, 900, ''), fingers: C(['two', 'three'], ''), color: K(TONE.graphite, ''), accent: K('#ff6a1f', 'finger pads') },
  build: ({ n, s }, k) => {
    const u = n.size;
    const half = n.opening / 2;
    const three = s.fingers === 'three';
    k.add('flange', 'flange', { kind: 'cylinder', radius: u * 0.36, height: u * 0.12, position: [0, 0, u * 0.06], material: 'aluminum', color: TONE.silver });
    k.add('body', 'gripper body', three ? { kind: 'cylinder', radius: u * 0.48, height: u * 0.5, round: u * 0.06, position: [0, 0, u * 0.37], material: 'aluminum', color: s.color, fill: 0.5 } : { kind: 'box', size: [u, u * 0.56, u * 0.5], round: u * 0.07, position: [0, 0, u * 0.37], material: 'aluminum', color: s.color, fill: 0.5 });
    const rep = three ? ({ type: 'radial', count: 3 } as const) : ({ type: 'mirror', axis: 'x' } as const);
    const x = Math.min(half + u * 0.06, u * 0.46);
    k.add('rail', 'finger carriage', { kind: 'box', size: [u * 0.2, u * 0.32, u * 0.14], round: u * 0.02, position: [x, 0, u * 0.66], material: 'steel', repeat: rep });
    k.add('finger', 'finger', { kind: 'pipe', path: [[x, 0, u * 0.68], [x + u * 0.1, 0, u * 0.95], [half + u * 0.08, 0, u * 1.24], [half + u * 0.05, 0, u * 1.5]], smooth: true, section: [u * 0.24, u * 0.12], power: 4, scale: [1.2, 1, 0.9, 0.7], material: 'aluminum', color: s.color, repeat: rep });
    k.add('pad', 'grip pad', { kind: 'box', size: [u * 0.05, u * 0.2, u * 0.32], round: u * 0.015, position: [half + u * 0.012, 0, u * 1.34], material: 'silicone', color: s.accent, repeat: rep });
    k.port('grasp', [0, 0, u * 1.36], [0, 0, 1]);
  }
});

export const servo = defineComponent({
  use: 'servo',
  label: 'Servo',
  about: 'a hobby servo lying on its base at the origin with its horn on top (+Z). Port: horn.',
  params: { length: N(40, 6, 300, ''), color: K(TONE.ink, ''), accent: K(TONE.white, 'horn') },
  build: ({ n, s }, k) => {
    const u = n.length;
    const mass = u ** 3 * 0.00072;
    k.add('case', 'servo case', { kind: 'box', size: [u, u * 0.5, u * 0.9], round: u * 0.03, position: [0, 0, u * 0.45], material: 'abs', color: s.color, specs: { massG: mass, powerW: u * 0.25, voltage: 5, duty: 0.15 } });
    k.add('ears', 'mounting ears', { kind: 'extrude', profile: [[-u * 0.68, -u * 0.25], [u * 0.68, -u * 0.25], [u * 0.68, u * 0.25], [-u * 0.68, u * 0.25]], holes: [[-0.6, -0.13], [-0.6, 0.13], [0.6, -0.13], [0.6, 0.13]].map(([x, y]) => ({ x: x * u, y: y * u, d: u * 0.1 })), height: u * 0.06, position: [0, 0, u * 0.66], material: 'abs', color: s.color });
    k.add('tower', 'gear tower', { kind: 'cylinder', radius: u * 0.22, height: u * 0.1, position: [u * 0.24, 0, u * 0.95], material: 'abs', color: s.color });
    k.add('horn', 'horn', { kind: 'extrude', profile: [[-u * 0.1, -u * 0.09], [u * 0.36, -u * 0.05], [u * 0.36, u * 0.05], [-u * 0.1, u * 0.09]], holes: [{ x: u * 0.2, y: 0, d: u * 0.035 }, { x: u * 0.29, y: 0, d: u * 0.035 }], height: u * 0.06, position: [u * 0.24, 0, u * 1.03], material: 'nylon', color: s.accent });
    k.add('screw', 'horn screw', { kind: 'cylinder', radius: u * 0.045, height: u * 0.05, position: [u * 0.24, 0, u * 1.08], material: 'stainless' });
    k.add('lead', 'lead', { kind: 'pipe', path: [[-u * 0.48, 0, u * 0.12], [-u * 0.7, 0, u * 0.1], [-u * 0.95, u * 0.1, u * 0.04]], smooth: true, section: [u * 0.12, u * 0.035], material: 'silicone', color: '#a8431f' });
    k.port('horn', [u * 0.24, 0, u * 1.06], [0, 0, 1]);
  }
});

export const ram = defineComponent({
  use: 'hydraulic_cylinder',
  also: ['ram', 'piston', 'linear_actuator', 'hydraulic'],
  label: 'Ram',
  about: 'a hydraulic ram or linear actuator along +Z from its lower eye at the origin. Port: top. Give it the distance between the two pins as length.',
  params: { length: N(300, 20, 9000, 'pin to pin'), diameter: N(46, 4, 900, ''), extension: N(0.4, 0.05, 0.9, 'how far out the rod is'), color: K('#e0a21c', ''), accent: K(TONE.ink, '') },
  build: ({ n, s }, k) => {
    const [L, r] = [n.length, n.diameter / 2];
    const barrel = L * (0.88 - 0.42 * n.extension);
    k.bar('barrel', 'barrel', [0, 0, r * 0.9], [0, 0, barrel], r, { material: 'steel', color: s.color, fill: 0.45, round: r * 0.1 });
    k.add('gland', 'end gland', { kind: 'cylinder', radius: r * 1.14, height: r * 0.7, position: [0, 0, barrel - r * 0.2], material: 'steel', color: s.accent });
    k.bar('rod', 'chrome rod', [0, 0, barrel - r], [0, 0, L - r * 0.6], r * 0.52, { material: 'stainless' });
    for (const [key, z] of [['eye-low', 0], ['eye-high', L]] as [string, number][]) {
      k.add(key, 'clevis eye', { kind: 'tube', radius: r * 0.95, innerRadius: r * 0.42, height: r * 1.2, position: [0, 0, z], rotation: ALONG.x, material: 'steel', color: s.accent });
      k.bar(`${key}-pin`, 'pin', [-r * 0.95, 0, z], [r * 0.95, 0, z], r * 0.42, { material: 'steel' });
    }
    k.add('hose', 'hose', { kind: 'pipe', radius: r * 0.17, smooth: true, path: [[0, r * 0.98, barrel * 0.86], [0, r * 1.7, barrel * 0.74], [0, r * 1.75, barrel * 0.4], [0, r * 1.02, barrel * 0.24]], material: 'rubber' });
    k.port('top', [0, 0, L], [0, 0, 1]);
  }
});

export const fan = defineComponent({
  use: 'cooling_fan',
  also: ['fan', 'case_fan', 'blower'],
  label: 'Cooling fan',
  about: 'a square frame fan lying flat on the origin, blowing up +Z.',
  params: { size: N(40, 8, 600, ''), depth: N(0, 0, 300, '0 picks one'), blades: N(7, 3, 15, ''), light: B(false, ''), color: K(TONE.ink, ''), accent: K('#3a4048', 'blades') },
  build: ({ n, s, b }, k) => {
    const u = n.size;
    const h = n.depth || u * 0.24;
    const e = u / 2;
    k.add('frame', 'fan frame', { kind: 'extrude', profile: [[-e, -e], [e, -e], [e, e], [-e, e]], holes: [{ x: 0, y: 0, d: u * 0.93 }, ...[[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([x, y]) => ({ x: x * u * 0.42, y: y * u * 0.42, d: u * 0.075 }))], height: h, round: h * 0.04, position: [0, 0, h / 2], material: 'abs', color: s.color });
    k.add('hub', 'fan hub', { kind: 'cylinder', radius: u * 0.17, height: h * 0.8, round: h * 0.06, position: [0, 0, h * 0.52], material: 'abs', color: s.accent, specs: { massG: u * 0.4, powerW: u * 0.03, voltage: 12 } });
    k.add('blades', 'fan blades', { kind: 'wing', side: 'left', span: u * 0.3, rootChord: u * 0.2, stations: [{ at: 0, chord: u * 0.17, twist: 40, thickness: 0.09 }, { at: 1, chord: u * 0.29, back: -u * 0.03, twist: 27, thickness: 0.05 }], position: [u * 0.155, 0, h * 0.5], rotation: [0, 0, 180], material: 'abs', color: s.accent, repeat: { type: 'radial', count: Math.round(n.blades), about: [0, 0, 0] } });
    k.add('struts', 'motor struts', { kind: 'box', size: [u * 0.36, u * 0.035, h * 0.14], position: [u * 0.3, 0, h * 0.08], material: 'abs', color: s.color, repeat: { type: 'radial', count: 4, start: 45, about: [0, 0, 0] } });
    k.add('seat', 'motor seat', { kind: 'cylinder', radius: u * 0.17, height: h * 0.16, position: [0, 0, h * 0.08], material: 'abs', color: s.color });
    if (b.light) k.add('light', 'light ring', { kind: 'torus', radius: u * 0.462, tubeRadius: u * 0.01, position: [0, 0, h * 0.97], material: 'acrylic', color: '#4fd8ff', glow: 1 });
  }
});

export const wheelFoot = defineComponent({
  use: 'caster',
  also: ['castor', 'foot', 'levelling_foot'],
  label: 'Caster',
  about: 'a swivel caster or levelling foot under a piece of furniture or a machine: it hangs down from its stem at the origin (mount it on a bottom face).',
  params: { height: N(70, 8, 600, ''), style: C(['caster', 'foot'], ''), color: K(TONE.ink, '') },
  build: ({ n, s }, k) => {
    // It hangs along +Z, away from what it is mounted on.
    const H = n.height;
    if (s.style === 'foot') {
      k.add('stem', 'threaded stem', { kind: 'cylinder', radius: H * 0.09, height: H * 0.7, position: [0, 0, H * 0.35], material: 'steel' });
      k.add('nut', 'lock nut', { kind: 'cylinder', radius: H * 0.2, height: H * 0.14, sides: 6, position: [0, 0, H * 0.24], material: 'steel' });
      k.add('pad', 'foot pad', { kind: 'lathe', profile: [[0, H], [H * 0.46, H], [H * 0.44, H * 0.84], [H * 0.18, H * 0.7], [0, H * 0.7]], material: 'rubber', color: s.color });
    } else {
      const r = H * 0.36;
      const back: Vec3 = [0, H * 0.16, H - r];
      k.add('plate', 'swivel plate', { kind: 'cylinder', radius: H * 0.26, height: H * 0.08, position: [0, 0, H * 0.04], material: 'steel' });
      k.add('swivel', 'swivel bearing', { kind: 'cylinder', radius: H * 0.18, height: H * 0.12, position: [0, 0, H * 0.13], material: 'steel' });
      k.add('fork', 'fork', { kind: 'pipe', path: [[0, 0, H * 0.18], [H * 0.17, H * 0.03, H * 0.22], [H * 0.19, H * 0.12, H * 0.44], [H * 0.19, back[1], back[2]]], section: [H * 0.2, H * 0.04], power: 4, material: 'steel', color: s.color, repeat: { type: 'mirror', axis: 'x' } });
      k.add('tyre', 'wheel', { kind: 'cylinder', radius: r, height: H * 0.26, round: H * 0.05, position: back, rotation: ALONG.x, material: 'rubber', color: '#30343a' });
      k.bar('axle', 'axle', [-H * 0.23, back[1], back[2]], [H * 0.23, back[1], back[2]], H * 0.05, { material: 'steel' });
    }
    k.port('stem', [0, 0, 0], [0, 0, -1]);
  }
});

export const ROBOTICS = [joint, link, gripper, servo, ram, fan, wheelFoot];
