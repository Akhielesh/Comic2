// A jointed arm and a wheeled rover.

import type { Vec3 } from '../spec.js';
import { ALONG, C, K, N, TONE, aim } from '../components/kit.js';
import { defineBase } from './kit.js';

const RAD = Math.PI / 180;

export const robotArm = defineBase({
  use: 'robot_arm',
  also: ['arm', 'manipulator', 'cobot', 'robotic_arm'],
  label: 'Robot arm',
  object: 'robot_arm',
  about: 'a six-axis arm standing on a plinth in a working pose: joints sized down along it, hollow links, wrist, gripper.',
  params: {
    reach: N(850, 100, 6000, 'shoulder to wrist, stretched out'),
    shoulder: N(28, -60, 90, 'degrees the upper arm leans forward'),
    elbow: N(82, -150, 150, 'degrees the forearm bends down from the upper arm'),
    fingers: C(['two', 'three'], ''),
    color: K(TONE.white, ''),
    accent: K(TONE.graphite, ''),
    glow: K('#4fd8ff', '')
  },
  make: ({ n, s }) => {
    const R = n.reach;
    const d1 = R * 0.19;
    const d2 = d1 * 0.78;
    const d3 = d1 * 0.56;
    const h = (d: number): number => d * 0.95;
    const plinth = R * 0.12;
    const z = plinth + h(d1) + d1 * 0.62;
    const upper = R * 0.5;
    const fore = R * 0.44;
    // The arm works in the plane ahead of it (-Y): an angle is how far a limb leans from upright.
    const toward = (deg: number, len: number): Vec3 => [0, -Math.sin(deg * RAD) * len, Math.cos(deg * RAD) * len];
    const S: Vec3 = [0, 0, z];
    const u = toward(n.shoulder, upper);
    const E: Vec3 = [0, S[1] + u[1], S[2] + u[2]];
    const f = toward(n.shoulder + n.elbow, fore);
    const W: Vec3 = [0, E[1] + f[1], E[2] + f[2]];
    // Joints sit across the arm; each limb hangs on the outside of one and the inside of the next.
    const x1 = h(d1) * 0.5;
    const w1 = d1 * 0.8;
    const limb = x1 + w1 * 0.42;
    const x2 = limb - w1 * 0.36 - h(d2);
    const w2 = d2 * 0.8;
    const limb2 = x2 - w2 * 0.42;
    const J = (id: string, name: string, d: number, position: Vec3, rotation: Vec3): Record<string, unknown> => ({ id, name, use: 'robot_joint', diameter: d, power: 900 * (d / 160) ** 2, color: s.color, accent: s.accent, glow: s.glow, position, rotation });
    const components: Record<string, unknown>[] = [
      J('waist', 'Waist joint', d1, [0, 0, plinth], [0, 0, 0]),
      J('shoulder', 'Shoulder joint', d1, [-x1, S[1], S[2]], ALONG.x),
      { id: 'upper-arm', name: 'Upper arm', use: 'robot_link', length: upper, width: w1, taper: 0.86, color: s.color, accent: s.accent, position: [limb, S[1], S[2]], rotation: aim(u, [0, 0, 1]) },
      J('elbow', 'Elbow joint', d2, [limb - w1 * 0.36, E[1], E[2]], ALONG['-x']),
      { id: 'forearm', name: 'Forearm', use: 'robot_link', length: fore, width: w2, taper: 0.76, color: s.color, accent: s.accent, position: [limb2, E[1], E[2]], rotation: aim(f, [0, 0, 1]) }
    ];
    const x3 = limb2 + w2 * 0.28;
    components.push(J('wrist-1', 'Wrist joint 1', d3, [x3, W[1], W[2]], ALONG.x));
    const x4 = x3 + h(d3) + d3 * 0.42;
    components.push(J('wrist-2', 'Wrist joint 2', d3, [x4, W[1], W[2] + d3 * 0.3], ALONG['-z']));
    components.push({ id: 'gripper', name: 'Gripper', use: 'gripper', size: d3 * 0.9, opening: d3 * 0.5, fingers: s.fingers, on: 'wrist-2.output' });
    const parts: Record<string, unknown>[] = [
      { id: 'plinth', name: 'Plinth', group: 'Base', kind: 'lathe', profile: [[0, 0], [d1 * 0.86, 0], [d1 * 0.86, plinth * 0.16], [d1 * 0.62, plinth * 0.5], [d1 * 0.54, plinth], [0, plinth]], material: 'steel', color: s.accent, fill: 0.4, note: 'Bolted to the bench: it takes the whole overturning load of the arm.' },
      { id: 'plinth-bolts', name: 'Floor bolts', group: 'Base', kind: 'cylinder', radius: d1 * 0.045, height: plinth * 0.14, sides: 6, position: [d1 * 0.76, 0, plinth * 0.22], material: 'stainless', repeat: { type: 'radial', count: 8, about: [0, 0, 0] } },
      { id: 'yoke', name: 'Shoulder yoke', group: 'Shoulder', kind: 'loft', sections: [{ z: 0, size: [d1 * 0.84, d1 * 0.84], power: 2.4 }, { z: d1 * 0.36, size: [h(d1) * 0.94, d1 * 0.94], power: 4 }, { z: d1 * 0.9, size: [h(d1) * 0.9, d1 * 0.9], power: 4 }], position: [0, 0, plinth + h(d1)], material: 'aluminum', color: s.color, fill: 0.25 },
      { id: 'wrist-block', name: 'Wrist block', group: 'Wrist', kind: 'box', size: [d3 * 0.86, d3 * 0.86, d3 * 0.76], round: d3 * 0.14, position: [x4, W[1], W[2]], material: 'aluminum', color: s.color, fill: 0.4 },
      { id: 'panel', name: 'Service panel', group: 'Base', kind: 'box', size: [d1 * 0.5, d1 * 0.06, plinth * 0.4], round: 1.5, position: [0, d1 * 0.62, plinth * 0.42], rotation: [-14, 0, 0], material: 'abs', color: '#15181c' },
      { id: 'cable', name: 'Supply cable', group: 'Base', kind: 'pipe', radius: d1 * 0.05, smooth: true, path: [[0, d1 * 0.6, plinth * 0.34], [0, d1 * 1.0, plinth * 0.26], [d1 * 0.2, d1 * 1.5, d1 * 0.05], [d1 * 0.5, d1 * 2.1, d1 * 0.05]], material: 'rubber' }
    ];
    return { title: 'Six-axis robot arm', components, parts };
  }
});

export const rover = defineBase({
  use: 'rover',
  also: ['robot_car', 'ugv', 'buggy', 'mars_rover', 'delivery_robot', 'tank_robot'],
  label: 'Rover',
  object: 'rover',
  about: 'a six- or four-wheeled exploration rover: driven wheels on rocker arms, body with panels and vents, camera mast, solar deck or cargo box, robot-ready front.',
  params: {
    length: N(900, 120, 9000, 'over the wheels'),
    wheels: C(['six', 'four'], ''),
    deck: C(['solar', 'cargo', 'plain'], ''),
    color: K('#e6e9ed', ''),
    accent: K('#e2572b', ''),
    glow: K('#4fd8ff', '')
  },
  make: ({ n, s }) => {
    const L = n.length;
    const six = s.wheels === 'six';
    const D = L * (six ? 0.27 : 0.32);
    const W = D * 0.52;
    const track = L * 0.34;
    const deckZ = D * 1.2;
    const bodyL = L * 0.72;
    const bodyW = L * 0.38;
    const bodyH = L * 0.17;
    const z = deckZ + bodyH / 2;
    const ends = L / 2 - D / 2;
    const ys = six ? [-ends, ends * 0.08, ends] : [-ends, ends];
    const pair = { type: 'mirror', axis: 'x' };
    const pivot: Vec3 = [bodyW / 2 + L * 0.012, L * 0.02, deckZ + bodyH * 0.24];
    const components: Record<string, unknown>[] = [];
    const parts: Record<string, unknown>[] = [];
    const add = (id: string, name: string, group: string, shape: Record<string, unknown>): void => void parts.push({ id, name, group, ...shape });
    ys.forEach((y, i) => {
      const id = `wheel-${i + 1}`;
      components.push({ id, name: `Wheel pair ${i + 1}`, use: 'wheel', diameter: D, width: W, profile: 'square', tread: 'block', style: 'turbine', spokes: 7, color: '#aeb4bc', accent: s.accent, hub: W * 0.96, position: [track + W / 2, y, D / 2], repeat: pair });
      components.push({ id: `drive-${i + 1}`, name: `Hub drive ${i + 1}`, use: 'drive_motor', diameter: D * 0.3, length: W * 0.62, fins: 14, power: 90 * (L / 900) ** 3 + 20, voltage: 36, box: false, position: [track - W * 0.24, y, D / 2], repeat: pair });
      add(`knuckle-${i + 1}`, 'Wheel leg', 'Suspension', { kind: 'pipe', path: [[track - W * 0.24, y, D * 0.6], [track - W * 0.28, y, D * 1.02]], section: [L * 0.03, L * 0.036], power: 5, material: 'aluminum', color: '#8c929b', repeat: pair });
    });
    const top = D * 1.02;
    const xl = track - W * 0.28;
    add('rocker', 'Rocker arm', 'Suspension', { kind: 'pipe', path: six ? [[xl, ys[2], top], [xl, ys[2] - L * 0.1, top + L * 0.012], [pivot[0] + L * 0.012, pivot[1], pivot[2]], [xl, ys[0] * 0.44, top + L * 0.01]] : [[xl, ys[1], top], [pivot[0] + L * 0.012, pivot[1], pivot[2]], [xl, ys[0], top]], section: [L * 0.024, L * 0.04], power: 5, material: 'aluminum', color: '#aeb4bc', repeat: pair, note: 'Rocks as the ground rises, so every wheel stays down.' });
    if (six) add('bogie', 'Bogie arm', 'Suspension', { kind: 'pipe', path: [[xl, ys[0], top], [xl, ys[0] * 0.44, top + L * 0.012], [xl, ys[1], top]], section: [L * 0.026, L * 0.036], power: 5, material: 'aluminum', color: '#aeb4bc', repeat: pair });
    add('pivot', 'Rocker pivot', 'Suspension', { kind: 'cylinder', radius: L * 0.026, height: L * 0.05, position: [pivot[0], pivot[1], pivot[2]], rotation: ALONG.x, material: 'steel', color: s.accent, repeat: pair });
    add('body', 'Body', 'Body', { kind: 'loft', sections: [{ z: -bodyL / 2, size: [bodyW * 0.9, bodyH * 0.78], power: 8 }, { z: -bodyL * 0.4, size: [bodyW, bodyH], power: 8 }, { z: bodyL * 0.36, size: [bodyW, bodyH], power: 8 }, { z: bodyL / 2, size: [bodyW * 0.8, bodyH * 0.6], power: 7, offset: [0, -bodyH * 0.1] }], smooth: false, position: [0, 0, z], rotation: ALONG['-y'], material: 'aluminum', color: s.color, note: 'An insulated box that keeps the electronics warm and the dust out.' });
    add('stripe', 'Colour band', 'Body', { kind: 'box', size: [bodyW * 1.012, bodyL * 0.6, bodyH * 0.09], round: 1, position: [0, 0, z + bodyH * 0.2], material: 'abs', color: s.accent, specs: { massG: 60 } });
    components.push({ id: 'vent', name: 'Side vent', use: 'vent', width: bodyL * 0.2, length: bodyH * 0.38, slats: 5, position: [bodyW / 2, bodyL * 0.24, z - bodyH * 0.12], rotation: [90, 0, 90], repeat: pair });
    add('hatch', 'Side hatch', 'Body', { kind: 'extrude', profile: [[-bodyL * 0.12, -bodyH * 0.2], [bodyL * 0.12, -bodyH * 0.2], [bodyL * 0.12, bodyH * 0.12], [bodyL * 0.08, bodyH * 0.2], [-bodyL * 0.12, bodyH * 0.2]], height: L * 0.008, position: [bodyW / 2, -bodyL * 0.16, z - bodyH * 0.12], rotation: [90, 0, 90], material: 'aluminum', color: '#cfd4da', repeat: pair });
    const deck = deckZ + bodyH;
    if (s.deck === 'solar') {
      add('panel', 'Solar deck', 'Power', { kind: 'box', size: [bodyW * 1.5, bodyL * 0.8, L * 0.012], round: L * 0.003, position: [0, bodyL * 0.08, deck + L * 0.012], material: 'glass', color: '#16264d', opacity: 1, note: 'Charges the battery while it works or waits.' });
      add('panel-lines', 'Cell lines', 'Power', { kind: 'box', size: [bodyW * 1.5, L * 0.0022, L * 0.0135], position: [0, -bodyL * 0.24, deck + L * 0.012], material: 'aluminum', color: '#c9ced6', repeat: { type: 'linear', count: 9, step: [0, bodyL * 0.08, 0] } });
      add('panel-lines-long', 'Cell lines', 'Power', { kind: 'box', size: [L * 0.0022, bodyL * 0.8, L * 0.0135], position: [-bodyW * 0.6, bodyL * 0.08, deck + L * 0.012], material: 'aluminum', color: '#c9ced6', repeat: { type: 'linear', count: 7, step: [bodyW * 0.2, 0, 0] } });
      add('panel-rib', 'Deck brace', 'Power', { kind: 'pipe', path: [[bodyW * 0.44, bodyL * 0.08, deck - L * 0.01], [bodyW * 0.72, bodyL * 0.08, deck + L * 0.006]], section: [L * 0.02, L * 0.008], material: 'aluminum', color: '#8c929b', repeat: pair });
    } else if (s.deck === 'cargo') {
      add('box', 'Cargo box', 'Cargo', { kind: 'box', size: [bodyW * 1.02, bodyL * 0.72, bodyH * 1.3], round: L * 0.02, position: [0, bodyL * 0.1, deck + bodyH * 0.65], material: 'abs', color: s.color });
      add('lid', 'Cargo lid', 'Cargo', { kind: 'box', size: [bodyW * 1.05, bodyL * 0.74, bodyH * 0.2], round: L * 0.016, position: [0, bodyL * 0.1, deck + bodyH * 1.36], material: 'abs', color: '#2a2e35' });
      add('latch', 'Lid latch', 'Cargo', { kind: 'box', size: [bodyW * 0.16, L * 0.016, bodyH * 0.26], round: 2, position: [0, bodyL * 0.1 - bodyL * 0.37, deck + bodyH * 1.24], material: 'aluminum', color: s.accent });
    }
    const mastY = -bodyL * 0.36;
    const mast = L * 0.34;
    add('mast', 'Camera mast', 'Mast', { kind: 'cylinder', radius: L * 0.016, radiusTop: L * 0.012, height: mast, position: [bodyW * 0.24, mastY, deck + mast / 2 - L * 0.008], material: 'carbon_fiber', color: '#23272d' });
    add('mast-foot', 'Mast foot', 'Mast', { kind: 'cylinder', radius: L * 0.034, height: L * 0.024, position: [bodyW * 0.24, mastY, deck + L * 0.01], material: 'aluminum', color: s.accent });
    add('mast-head', 'Stereo head', 'Mast', { kind: 'box', size: [L * 0.17, L * 0.06, L * 0.062], round: L * 0.012, position: [bodyW * 0.24, mastY, deck + mast + L * 0.015], material: 'aluminum', color: s.color });
    add('mast-lens', 'Stereo lens', 'Mast', { kind: 'cylinder', radius: L * 0.02, height: L * 0.02, position: [bodyW * 0.24 + L * 0.05, mastY - L * 0.034, deck + mast + L * 0.015], rotation: ALONG['-y'], material: 'glass', color: '#1d2f66', opacity: 1, repeat: { type: 'linear', count: 2, step: [-L * 0.1, 0, 0] } });
    components.push({ id: 'aerial', name: 'Aerial', use: 'antenna', style: 'whip', size: L * 0.26, position: [-bodyW * 0.38, bodyL * 0.4, deck - L * 0.004] });
    components.push({ id: 'battery', name: 'Battery', use: 'battery_pack', style: 'case', width: bodyW * 0.62, length: bodyL * 0.42, height: bodyH * 0.56, voltage: 36, position: [0, bodyL * 0.1, deckZ + bodyH * 0.06] });
    components.push({ id: 'computer', name: 'Computer', use: 'circuit_board', width: bodyW * 0.42, length: bodyW * 0.42, layers: 2, regulator: 12, voltage: 36, power: 25, position: [0, -bodyL * 0.24, deckZ + bodyH * 0.06] });
    components.push({ id: 'lights', name: 'Headlights', use: 'headlight', style: 'slit', width: bodyW * 0.5, height: bodyH * 0.24, position: [0, -bodyL * 0.49, z - bodyH * 0.1], rotation: ALONG['-y'], light: s.glow });
    add('bumper', 'Front bumper', 'Body', { kind: 'pipe', path: [[-bodyW * 0.42, -bodyL * 0.44, deckZ + bodyH * 0.16], [-bodyW * 0.36, -bodyL * 0.56, deckZ + bodyH * 0.1], [bodyW * 0.36, -bodyL * 0.56, deckZ + bodyH * 0.1], [bodyW * 0.42, -bodyL * 0.44, deckZ + bodyH * 0.16]], radius: L * 0.011, material: 'steel', color: '#2a2e35' });
    return { title: `${six ? 'Six' : 'Four'}-wheeled rover`, components, parts, environment: { speedKmh: 5 } };
  }
});
