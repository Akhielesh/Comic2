// A multicopter laid out from its propellers: arms long enough that the discs clear each other and the body, motors
// sized to lift about twice the weight, and the battery on the thrust centre.

import { ALONG, B, C, K, N, TONE } from '../components/kit.js';
import { defineBase } from './kit.js';

export const multicopter = defineBase({
  use: 'multicopter',
  also: ['quadcopter', 'quad', 'drone', 'hexacopter', 'octocopter', 'fpv_drone', 'camera_drone'],
  label: 'Multicopter',
  object: 'quadcopter',
  about: 'a complete quad-, hexa- or octocopter: carbon frame or moulded shell, arms, motors, propellers, battery, flight stack, gimbal camera, legs.',
  params: {
    rotors: C(['four', 'six', 'eight'], ''),
    propeller: N(127, 30, 1200, 'propeller diameter'),
    style: C(['racer', 'shell', 'heavy'], 'racer is bare carbon, shell a moulded camera drone, heavy an industrial lifter'),
    camera: B(true, ''),
    guards: B(false, 'rings round the propellers'),
    color: K('', ''),
    accent: K(TONE.red, ''),
    glow: K('#4fd8ff', '')
  },
  make: ({ n, s, b }) => {
    const count = s.rotors === 'eight' ? 8 : s.rotors === 'six' ? 6 : 4;
    const d = n.propeller;
    const start = 180 / count;
    // Neighbouring discs keep a tenth of a propeller between them; the body stays out of the wash.
    const heavy = s.style === 'heavy';
    const racer = s.style === 'racer';
    const arm = Math.max((d * 1.1) / (2 * Math.sin(Math.PI / count)), d * (racer ? 0.92 : 0.78));
    const u = d / 127;
    const w = racer ? d * 0.34 : Math.max(34 * u, Math.min(arm * (heavy ? 0.42 : 0.62), 84 * u));
    const tubeR = d * 0.03;
    const m = Math.max(12, 28 * (d / 127) ** 0.6);
    const thick = 2.4 + Math.max(0, d - 60) * 0.0085;
    const shell = s.style === 'shell';
    const color = s.color || (shell ? '#e9ecef' : '#1c1f24');
    // A five-inch propeller gives a little under a kilogram; bigger ones turn slower, so thrust grows less than their disc.
    const thrust = 960 * (d / 127) ** 1.3;
    const radial = { type: 'radial', count, start };
    const parts: Record<string, unknown>[] = [];
    const add = (id: string, name: string, group: string, shape: Record<string, unknown>): void => void parts.push({ id, name, group, ...shape });
    const components: Record<string, unknown>[] = [];
    const high = shell ? w * 0.62 : heavy ? w * 0.5 : w * 0.62;

    if (shell) {
      add('shell', 'Body shell', 'Body', { kind: 'loft', sections: [{ z: -w * 1.05, size: [w * 0.5, high * 0.4], power: 3 }, { z: -w * 0.6, size: [w * 1.02, high * 0.9], power: 3 }, { z: w * 0.1, size: [w * 1.12, high], power: 3 }, { z: w * 0.8, size: [w * 0.84, high * 0.72], power: 2.6 }, { z: w * 1.15, size: [w * 0.4, high * 0.34], power: 2.4 }], rotation: ALONG['-y'], material: 'abs', color, note: 'A moulded shell that keeps rain and fingers out.' });
      add('canopy', 'Top cover', 'Body', { kind: 'loft', sections: [{ z: -w * 0.85, size: [w * 0.3, high * 0.1] }, { z: -w * 0.2, size: [w * 0.74, high * 0.42] }, { z: w * 0.5, size: [w * 0.6, high * 0.36] }, { z: w * 0.9, size: [w * 0.16, high * 0.08] }], position: [0, 0, high * 0.42], rotation: ALONG['-y'], material: 'abs', color: '#2a2e35' });
      add('eye', 'Vision sensor', 'Body', { kind: 'capsule', radius: high * 0.1, height: w * 0.42, position: [0, -w * 1.08, high * 0.04], rotation: ALONG.x, material: 'glass', color: '#0d1118', opacity: 1, specs: { massG: 6 } });
    } else {
      const plate = (id: string, name: string, z: number, k: number): void =>
        add(id, name, 'Frame', { kind: 'extrude', profile: (racer ? [[-0.3, -1.6], [0.3, -1.6], [0.4, -1], [0.36, 0], [0.4, 1], [0.3, 1.6], [-0.3, 1.6], [-0.4, 1], [-0.36, 0], [-0.4, -1]] : [[-0.34, -1.25], [0.34, -1.25], [0.62, -0.72], [0.5, 0], [0.62, 0.72], [0.34, 1.25], [-0.34, 1.25], [-0.62, 0.72], [-0.5, 0], [-0.62, -0.72]]).map(([x, y]) => [x * w * k, y * w * k]), holes: [{ x: 0, y: -w * 0.72 * k, w: w * 0.34, h: w * 0.3 }, { x: 0, y: w * 0.72 * k, w: w * 0.34, h: w * 0.3 }, { x: 0, y: 0, d: w * 0.3 }], height: thick * 0.8, position: [0, 0, z], material: 'carbon_fiber', color });
      plate('plate-low', 'Bottom plate', 0, 1);
      plate('plate-top', 'Top plate', high, 0.96);
      add('posts', 'Standoffs', 'Frame', { kind: 'cylinder', radius: thick * 0.7, height: high, sides: 6, position: [w * (racer ? 0.31 : 0.48), w * (racer ? 0.98 : 0.72), high / 2], material: 'aluminum', color: s.accent, repeat: { type: 'mirror', axis: 'x' } });
      add('posts-front', 'Standoffs', 'Frame', { kind: 'cylinder', radius: thick * 0.7, height: high, sides: 6, position: [w * (racer ? 0.31 : 0.48), -w * (racer ? 0.98 : 0.72), high / 2], material: 'aluminum', color: s.accent, repeat: { type: 'mirror', axis: 'x' } });
    }
    const armZ = shell ? high * 0.06 : 0;
    if (heavy) {
      add('arm', 'Arm tube', 'Frame', { kind: 'pipe', path: [[w * 0.2, 0, tubeR], [arm, 0, tubeR]], radius: tubeR, material: 'carbon_fiber', color: '#23272d', fill: 0.24, repeat: radial });
      add('arm-clamp', 'Folding clamp', 'Frame', { kind: 'box', size: [w * 0.3, tubeR * 3, tubeR * 2.8], round: tubeR * 0.4, fill: 0.35, position: [w * 0.66, 0, tubeR], material: 'aluminum', color: s.accent, repeat: { ...radial, about: [0, 0, 0] } });
      add('motor-seat', 'Motor seat', 'Frame', { kind: 'cylinder', radius: m * 0.56, height: tubeR * 1.6, fill: 0.4, position: [arm, 0, tubeR * 1.7], material: 'aluminum', color: '#3a4048', repeat: { ...radial, about: [0, 0, 0] } });
    } else {
      add('arm', 'Arm', 'Frame', { kind: 'pipe', path: shell ? [[w * 0.3, 0, armZ], [arm * 0.6, 0, armZ + high * 0.12], [arm, 0, armZ + high * 0.02]] : [[w * 0.16, 0, 0], [arm * 0.62, 0, 0], [arm + m * 0.5, 0, 0]], smooth: true, section: shell ? [w * 0.26, high * 0.24] : [w * 0.24, thick * 1.5], power: shell ? 2.6 : 7, scale: shell ? [1.5, 0.92, 0.86] : [1.4, 0.86, 1.15], material: shell ? 'abs' : 'carbon_fiber', color, repeat: radial, ...(shell ? { fill: 0.25 } : {}) });
      if (shell) add('motor-seat', 'Motor nacelle', 'Frame', { kind: 'lathe', profile: [[0, -high * 0.2], [m * 0.4, -high * 0.2], [m * 0.6, 0], [m * 0.6, high * 0.18], [0, high * 0.18]], position: [arm, 0, armZ], material: 'abs', color, repeat: { ...radial, about: [0, 0, 0] } });
    }
    const seat = heavy ? tubeR * 2.5 : shell ? armZ + high * 0.18 : thick * 0.75;
    const half = { type: 'radial', count: count / 2, about: [0, 0, 0] };
    const at = (deg: number): number[] => [arm * Math.cos((deg * Math.PI) / 180), arm * Math.sin((deg * Math.PI) / 180), seat];
    // Neighbours turn opposite ways, so their twist on the frame cancels.
    for (const [i, spin] of ['ccw', 'cw'].entries()) {
      const id = i ? 'b' : 'a';
      components.push({ id: `motor-${id}`, name: i ? 'Motors (clockwise)' : 'Motors', use: 'motor', diameter: m, thrust, voltage: 14.8, accent: s.accent, position: at(start + (360 / count) * i), repeat: half });
      components.push({ id: `prop-${id}`, name: i ? 'Propellers (clockwise)' : 'Propellers', use: 'propeller', diameter: d, blades: shell || heavy ? 2 : 3, spin, rake: shell ? 0.9 : 0.35, guard: b.guards, accent: s.accent, color: shell ? '#2a2e35' : i ? '#3a4048' : s.accent, on: `motor-${id}.shaft` });
    }
    const packHigh = high * (shell ? 0.44 : 0.95);
    const packWide = w * (racer ? 0.82 : 0.62);
    const packL = Math.max(w * 0.7, Math.min(w * (racer ? 2.4 : 1.7), (thrust * count * 0.055 * 1000) / 1.95 / (packWide * packHigh)));
    components.push({ id: 'battery', name: 'Battery', use: 'battery_pack', style: 'lipo', width: packWide, length: packL, height: packHigh, voltage: 14.8, ...(shell ? { position: [0, w * 0.1, -high * 0.3] } : { position: [0, 0, high + thick * 0.4] }) });
    components.push({ id: 'stack', name: 'Flight stack', use: 'circuit_board', width: w * 0.62, length: w * 0.62, layers: shell ? 1 : 2, regulator: 12, voltage: 14.8, power: 4, position: [0, 0, shell ? high * 0.12 : thick * 0.4] });
    components.push({ id: 'gps', name: 'GPS', use: 'antenna', style: 'puck', size: w * 0.34, position: shell ? [0, w * 0.35, high * 0.53] : [0, w * (racer ? 1.38 : 1.02), high + thick * 0.4] });
    if (b.camera) {
      if (shell || heavy) components.push({ id: 'camera', name: 'Gimbal camera', use: 'camera', style: 'gimbal', size: w * (heavy ? 0.4 : 0.46), position: [0, -w * 0.72, shell ? -high * 0.36 : -thick * 0.4], rotation: [180, 0, 180] });
      else {
        components.push({ id: 'camera', name: 'Pilot camera', use: 'camera', style: 'fixed', size: w * 0.42, tilt: 0, position: [0, -w * 1.34, high * 0.5 - w * 0.17] });
        add('camera-cage', 'Camera cage', 'Frame', { kind: 'box', size: [thick * 0.6, w * 0.5, high * 0.96], round: thick * 0.1, position: [w * 0.22, -w * 1.32, high / 2], material: 'carbon_fiber', color, repeat: { type: 'mirror', axis: 'x' } });
      }
    }
    if (shell || heavy) components.push({ id: 'legs', name: 'Landing legs', use: 'landing_gear', style: heavy ? 'skids' : 'legs', height: heavy ? w * 1.35 : w * 0.72, track: w * (heavy ? 2 : 1.5), base: w * (heavy ? 2.2 : 1.7), position: [0, 0, shell ? -high * 0.4 : -thick * 0.4], rotation: [180, 0, 0] });
    else add('feet', 'Landing pads', 'Frame', { kind: 'cylinder', radius: m * 0.3, radiusTop: m * 0.42, height: high * 0.4, position: [arm, 0, -thick * 0.75 - high * 0.2], material: 'rubber', repeat: { ...radial, about: [0, 0, 0] } });
    add('light', 'Arm light', 'Lights', { kind: 'pipe', path: [[arm * 0.42, 0, (shell ? armZ + high * 0.18 : heavy ? tubeR * 2.02 : thick * 0.82)], [arm * 0.74, 0, (shell ? armZ + high * 0.17 : heavy ? tubeR * 2.02 : thick * 0.82)]], section: [Math.max(1.4, w * 0.05), Math.max(1, thick * 0.34)], material: 'acrylic', color: s.glow, glow: 1, repeat: radial, specs: { massG: 1, powerW: 0.6, voltage: 12 } });
    return { title: `${count === 4 ? 'Quadcopter' : count === 6 ? 'Hexacopter' : 'Octocopter'}`, components, parts, environment: { speedKmh: 40 } };
  }
});
