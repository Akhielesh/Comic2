// Power, sensing and control: battery packs, cameras and gimbals, boards, heat sinks, aerials, screens and vents.

import type { Vec3 } from '../spec.js';
import { ALONG, B, C, K, N, TONE, defineComponent } from './kit.js';

export const batteryPack = defineComponent({
  use: 'battery_pack',
  also: ['battery', 'lipo', 'pack'],
  label: 'Battery pack',
  about: 'a battery lying with its underside at the origin. style lipo is a soft wrapped pack with leads (small craft); case is a ribbed hard case (vehicles).',
  params: { width: N(60, 5, 2500, 'X'), length: N(130, 5, 4000, 'Y'), height: N(40, 3, 1500, 'Z'), voltage: N(22.2, 1, 900, ''), capacity: N(0, 0, 4000000, 'mAh; 0 works it out from the size'), amps: N(0, 0, 20000, 'most current; 0 picks one'), style: C(['lipo', 'case'], ''), color: K('#23303f', ''), accent: K('#ff8a1e', 'label') },
  build: ({ n, s }, k) => {
    const [w, l, h] = [n.width, n.length, n.height];
    const litres = (w * l * h) / 1e6;
    // Packs hold about 330 Wh a litre as soft cells and 210 in a hard case, and weigh about 2.1 kg a litre.
    const wh = n.capacity ? (n.capacity / 1000) * n.voltage : litres * (s.style === 'lipo' ? 330 : 210);
    const mah = n.capacity || (wh / n.voltage) * 1000;
    const amps = n.amps || (mah / 1000) * (s.style === 'lipo' ? 50 : 10);
    const specs = { massG: Math.max(litres * 1900, wh * 5.4), voltage: n.voltage, capacityMah: Math.round(mah), maxCurrentA: Math.round(amps) };
    const e = Math.min(w, l, h);
    if (s.style === 'lipo') {
      k.add('pack', 'cells', { kind: 'box', size: [w, l, h], round: e * 0.12, position: [0, 0, h / 2], material: 'battery', color: s.color, specs, note: `${Math.round(n.voltage * 10) / 10} V, ${Math.round(wh)} Wh.` });
      k.add('label', 'label', { kind: 'box', size: [w * 0.82, l * 0.62, h * 0.02 + 0.3], round: 0.1, position: [0, -l * 0.04, h], material: 'abs', color: s.accent, specs: { massG: 1 } });
      k.add('stripe', 'label stripe', { kind: 'box', size: [w * 0.82, l * 0.08, h * 0.02 + 0.6], round: 0.1, position: [0, l * 0.14, h], material: 'abs', color: TONE.white, specs: { massG: 1 } });
      k.add('strap', 'strap', { kind: 'box', size: [w * 1.03, l * 0.13, h * 1.03], round: e * 0.1, position: [0, -l * 0.28, h / 2], material: 'fabric', color: TONE.ink, specs: { massG: 6 } });
      for (const [i, x] of [w * 0.16, -w * 0.16].entries()) k.add(`lead-${i ? 'black' : 'red'}`, 'power lead', { kind: 'pipe', radius: e * 0.075, smooth: true, path: [[x, l * 0.48, h * 0.55], [x * 0.8, l * 0.6, h * 0.62], [x * 0.45, l * 0.72, h * 0.52]], material: 'silicone', color: i ? TONE.ink : TONE.red, specs: { massG: 5 } });
      k.add('plug', 'connector', { kind: 'box', size: [e * 0.5, e * 0.42, e * 0.24], round: e * 0.03, position: [0, l * 0.72 + e * 0.17, h * 0.52], material: 'nylon', color: '#e7b81f', specs: { massG: 6 } });
    } else {
      k.add('case', 'battery case', { kind: 'box', size: [w, l, h * 0.82], round: e * 0.06, position: [0, 0, h * 0.41], material: 'aluminum', color: s.color, specs, note: `${Math.round(n.voltage * 10) / 10} V, ${Math.round((wh / 1000) * 100) / 100} kWh, in a sealed ribbed case.` });
      k.add('lid', 'lid', { kind: 'box', size: [w * 1.03, l * 1.02, h * 0.16], round: e * 0.05, position: [0, 0, h * 0.89], material: 'aluminum', color: TONE.ink, specs: { massG: litres * 60 } });
      k.add('gasket', 'seal', { kind: 'box', size: [w * 1.012, l * 1.008, h * 0.02], round: h * 0.006, position: [0, 0, h * 0.81], material: 'silicone', color: s.accent, specs: { massG: 10 } });
      const ribs = Math.max(3, Math.min(12, Math.round(l / (h * 0.16))));
      k.add('ribs', 'cooling ribs', { kind: 'box', size: [e * 0.035, l * 0.018, h * 0.6], round: e * 0.008, position: [w / 2, (-l * 0.42 * (ribs - 1)) / ribs, h * 0.4], material: 'aluminum', color: s.color, repeat: { type: 'linear', count: ribs, step: [0, (l * 0.84) / ribs, 0] } });
      k.add('ribs-left', 'cooling ribs', { kind: 'box', size: [e * 0.035, l * 0.018, h * 0.6], round: e * 0.008, position: [-w / 2, (-l * 0.42 * (ribs - 1)) / ribs, h * 0.4], material: 'aluminum', color: s.color, repeat: { type: 'linear', count: ribs, step: [0, (l * 0.84) / ribs, 0] } });
      for (const [i, y] of [-1, 1].entries()) k.add(`bolts-${i ? 'back' : 'front'}`, 'lid bolts', { kind: 'cylinder', radius: e * 0.022, height: e * 0.03, sides: 6, position: [w * 0.44, y * l * 0.45, h * 0.975], material: 'stainless', repeat: { type: 'mirror', axis: 'x' } });
      k.add('plug', 'power connector', { kind: 'cylinder', radius: e * 0.075, height: e * 0.12, position: [w * 0.2, l * 0.51, h * 0.6], rotation: ALONG.y, material: 'nylon', color: '#e0701c' });
      k.add('plug-2', 'signal connector', { kind: 'cylinder', radius: e * 0.045, height: e * 0.1, position: [-w * 0.05, l * 0.51, h * 0.6], rotation: ALONG.y, material: 'nylon', color: TONE.ink });
    }
    k.port('top', [0, 0, h], [0, 0, 1]);
    k.port('back', [0, l / 2, h / 2], [0, 1, 0]);
    k.port('front', [0, -l / 2, h / 2], [0, -1, 0]);
  }
});

export const camera = defineComponent({
  use: 'camera',
  also: ['gimbal', 'gimbal_camera', 'turret_camera'],
  label: 'Camera',
  about: 'a stabilised camera hanging from its mount at the origin (it grows down when mounted under a body): style gimbal, ball (turret) or fixed. It looks to its own front.',
  params: { size: N(44, 6, 900, 'width of the camera body'), style: C(['gimbal', 'ball', 'fixed'], ''), lights: B(false, 'an LED ring for dark places'), tilt: N(15, -90, 90, 'degrees looking down'), color: K(TONE.ink, ''), accent: K(TONE.silver, ''), power: N(0, 0, 500, 'W; 0 picks one') },
  build: ({ n, s, b }, k) => {
    const u = n.size;
    const mass = 0.0011 * u ** 3 * Math.min(1, 60 / u);
    const watts = n.power || Math.max(0.5, 8 * (u / 44) ** 2);
    // It hangs along +Z: +Z is away from what it is mounted on. Its own front is -Y.
    const c: Vec3 = [0, 0, s.style === 'fixed' ? u * 0.42 : u * 1.05];
    const specs = { massG: mass, powerW: watts, voltage: 12, heatW: watts * 0.9, cooling: 'air' as const };
    const t = n.tilt;
    const look = (d: number, x = 0, z = 0): Vec3 => {
      const a = (t * Math.PI) / 180;
      return [c[0] + x, c[1] - d * Math.cos(a) + z * Math.sin(a), c[2] + d * Math.sin(a) + z * Math.cos(a)];
    };
    const lay: Vec3 = [90 + t, 0, 0];
    k.add('mount', 'damped mount', { kind: 'cylinder', radius: u * 0.42, height: u * 0.12, position: [0, 0, u * 0.06], material: 'aluminum', color: s.accent, specs: { massG: mass * 0.08 } });
    if (s.style !== 'fixed') k.add('dampers', 'rubber dampers', { kind: 'sphere', radius: u * 0.075, position: [u * 0.3, 0, u * 0.15], material: 'silicone', color: '#d9dde2', repeat: { type: 'radial', count: 4, start: 45 }, specs: { massG: 1 } });
    if (s.style === 'ball') {
      k.add('collar', 'turret collar', { kind: 'lathe', profile: [[0, u * 0.12], [u * 0.44, u * 0.12], [u * 0.58, u * 0.42], [u * 0.58, u * 0.62], [u * 0.4, u * 0.78], [0, u * 0.7]], material: 'aluminum', color: s.color, specs: { massG: mass * 0.25 } });
      k.add('fork', 'turret fork', { kind: 'pipe', path: [[u * 0.56, 0, u * 0.5], [u * 0.62, 0, u * 0.82], [u * 0.6, 0, u * 1.18]], smooth: true, section: [u * 0.5, u * 0.12], power: 4, material: 'aluminum', color: s.color, repeat: { type: 'mirror', axis: 'x' }, specs: { massG: mass * 0.08 } });
      k.add('ball', 'sensor ball', { kind: 'sphere', radius: u * 0.54, position: c, material: 'aluminum', color: s.color, specs, note: 'Turns to keep the picture steady and pointed.' });
      k.add('window', 'main window', { kind: 'cylinder', radius: u * 0.24, height: u * 0.12, position: look(u * 0.49, 0, u * 0.03), rotation: lay, material: 'aluminum', color: s.accent, specs: { massG: mass * 0.02 } });
      k.add('lens', 'lens', { kind: 'sphere', radius: u * 0.2, position: look(u * 0.4, 0, u * 0.03), material: 'glass', color: '#28407a', opacity: 1, specs: { massG: mass * 0.03 } });
      k.add('eye', 'thermal eye', { kind: 'cylinder', radius: u * 0.09, height: u * 0.1, position: look(u * 0.42, u * 0.27, -u * 0.08), rotation: lay, material: 'glass', color: '#7a2f52', opacity: 1, specs: { massG: mass * 0.01 } });
      k.add('eye-2', 'range finder', { kind: 'cylinder', radius: u * 0.07, height: u * 0.1, position: look(u * 0.42, -u * 0.27, -u * 0.08), rotation: lay, material: 'glass', color: '#1f4d3c', opacity: 1, specs: { massG: mass * 0.01 } });
    } else {
      if (s.style === 'gimbal') {
        k.add('yaw', 'pan motor', { kind: 'cylinder', radius: u * 0.24, height: u * 0.2, position: [0, 0, u * 0.24], material: 'aluminum', color: s.color, specs: { massG: mass * 0.12 } });
        k.add('arm', 'gimbal arm', { kind: 'pipe', path: [[0, 0, u * 0.36], [u * 0.5, u * 0.04, u * 0.38], [u * 0.78, u * 0.04, u * 0.6], [u * 0.78, 0, c[2]]], section: [u * 0.22, u * 0.12], power: 5, material: 'aluminum', color: s.accent, specs: { massG: mass * 0.12 } });
        k.add('pitch', 'tilt motor', { kind: 'cylinder', radius: u * 0.2, height: u * 0.32, position: [u * 0.63, 0, c[2]], rotation: ALONG.x, material: 'aluminum', color: s.color, specs: { massG: mass * 0.12 } });
      }
      k.add('body', 'camera body', { kind: 'box', size: [u, u * 0.72, u * 0.72], round: u * 0.12, position: c, rotation: [t, 0, 0], material: 'aluminum', color: s.color, specs });
      k.add('barrel', 'lens barrel', { kind: 'lathe', profile: [[u * 0.16, 0], [u * 0.31, 0], [u * 0.31, u * 0.16], [u * 0.34, u * 0.18], [u * 0.34, u * 0.3], [u * 0.28, u * 0.3], [u * 0.2, u * 0.18], [u * 0.16, u * 0.18]], position: look(u * 0.34), rotation: lay, material: 'aluminum', color: TONE.ink, specs: { massG: mass * 0.08 } });
      k.add('focus', 'focus ring', { kind: 'torus', radius: u * 0.34, tubeRadius: u * 0.018, position: look(u * 0.52), rotation: lay, material: 'aluminum', color: '#d8a13a', specs: { massG: 1 } });
      k.add('lens', 'lens', { kind: 'sphere', radius: u * 0.26, position: look(u * 0.32), material: 'glass', color: '#253c78', opacity: 1, specs: { massG: mass * 0.05 } });
    }
    if (b.lights) {
      const out = s.style === 'ball' ? 0.5 : 0.4;
      const rr = s.style === 'ball' ? u * 0.3 : u * 0.42;
      k.add('leds', 'LED ring', { kind: 'torus', radius: rr, tubeRadius: u * 0.028, position: look(u * out, 0, s.style === 'ball' ? u * 0.03 : 0), rotation: lay, material: 'acrylic', color: TONE.lamp, glow: 1, specs: { massG: u * 0.09, powerW: watts * 0.8, voltage: 12, heatW: watts * 0.45, cooling: 'air' } });
    }
    k.port('mount', [0, 0, 0], [0, 0, -1]);
  }
});

export const board = defineComponent({
  use: 'circuit_board',
  also: ['pcb', 'electronics', 'flight_controller', 'avionics', 'controller_stack'],
  label: 'Circuit board',
  about: 'a stack of populated boards on standoffs, underside at the origin: chips, capacitors, connectors, status light.',
  params: { width: N(42, 6, 900, ''), length: N(42, 6, 900, ''), layers: N(1, 1, 4, ''), power: N(4, 0, 2000, 'W'), voltage: N(5, 1, 900, ''), regulator: N(0, 0, 60, 'volts it supplies to other parts, when it is also the regulator'), color: K('#17553a', '') },
  build: ({ n, s }, k) => {
    const [w, l] = [n.width, n.length];
    const u = Math.min(w, l);
    const thick = Math.max(0.8, u * 0.035);
    const gap = u * 0.2;
    const count = Math.round(n.layers);
    const mass = w * l * thick * 0.0045 + 2;
    k.add('standoffs', 'standoffs', { kind: 'cylinder', radius: u * 0.05, height: gap * count, sides: 6, position: [w * 0.42, l * 0.42, (gap * count) / 2], material: 'brass', color: TONE.gold, repeat: { type: 'mirror', axis: 'x' }, specs: { massG: 0.6 } });
    k.add('standoffs-front', 'standoffs', { kind: 'cylinder', radius: u * 0.05, height: gap * count, sides: 6, position: [w * 0.42, -l * 0.42, (gap * count) / 2], material: 'brass', color: TONE.gold, repeat: { type: 'mirror', axis: 'x' }, specs: { massG: 0.6 } });
    for (let i = 0; i < count; i += 1) {
      const z = gap * (i + 1) + thick / 2;
      const tag = i ? `-${i + 1}` : '';
      k.add(`board${tag}`, i ? `board ${i + 1}` : 'board', { kind: 'box', size: [w, l, thick], round: thick * 0.2, position: [0, 0, z], material: 'pcb', color: s.color, specs: { massG: mass / count, ...(i === count - 1 ? { powerW: n.power, voltage: n.voltage, heatW: n.power, maxTempC: 85, cooling: 'air' as const, ...(n.regulator ? { outputVoltage: n.regulator } : {}) } : {}) } });
      const top = z + thick / 2;
      k.add(`chip${tag}`, 'processor', { kind: 'box', size: [u * 0.3, u * 0.3, u * 0.05], round: u * 0.006, position: [i % 2 ? w * 0.12 : 0, i % 2 ? -l * 0.1 : 0, top + u * 0.025], material: 'ceramic', color: '#101215', specs: { massG: 1 } });
      k.add(`parts${tag}`, 'small parts', { kind: 'box', size: [u * 0.05, u * 0.09, u * 0.04], position: [-w * 0.34, -l * 0.24, top + u * 0.02], material: 'ceramic', color: '#b89a6a', repeat: { type: 'linear', count: 6, step: [0, l * 0.095, 0] }, specs: { massG: 0.05 } });
      k.add(`caps${tag}`, 'capacitors', { kind: 'cylinder', radius: u * 0.055, height: u * 0.12, position: [w * 0.32, -l * 0.18, top + u * 0.06], material: 'aluminum', color: TONE.silver, repeat: { type: 'linear', count: 3, step: [0, l * 0.16, 0] }, specs: { massG: 0.4 } });
      k.add(`plug${tag}`, 'connector', { kind: 'box', size: [w * 0.34, l * 0.1, u * 0.11], round: u * 0.01, position: [0, (i % 2 ? -1 : 1) * l * 0.44, top + u * 0.055], material: 'nylon', color: TONE.white, specs: { massG: 1 } });
    }
    k.add('led', 'status light', { kind: 'box', size: [u * 0.05, u * 0.05, u * 0.03], position: [w * 0.18, l * 0.3, gap * count + thick + u * 0.015], material: 'acrylic', color: '#4dff9a', glow: 1, specs: { massG: 0.1 } });
    k.port('top', [0, 0, gap * count + thick], [0, 0, 1]);
  }
});

export const heatsink = defineComponent({
  use: 'heatsink',
  also: ['heat_sink', 'radiator', 'cooler'],
  label: 'Heat sink',
  about: 'a finned block with its flat side at the origin, fins up +Z. Attach it to what gets hot: it is counted as cooling surface for the part it touches.',
  params: { width: N(60, 4, 1500, ''), length: N(60, 4, 1500, ''), height: N(25, 2, 500, ''), fins: N(0, 0, 60, '0 picks one'), color: K('#30353c', '') },
  build: ({ n, s }, k) => {
    const [w, l, h] = [n.width, n.length, n.height];
    const fins = Math.round(n.fins) || Math.max(4, Math.min(28, Math.round(w / Math.max(3, h * 0.2))));
    k.add('base', 'base plate', { kind: 'box', size: [w, l, h * 0.2], round: h * 0.02, position: [0, 0, h * 0.1], material: 'aluminum', color: s.color });
    const t = Math.max(0.6, (w / fins) * 0.32);
    k.add('fins', 'fins', { kind: 'box', size: [t, l, h * 0.82], round: t * 0.2, position: [-w / 2 + t / 2, 0, h * 0.59], material: 'aluminum', color: s.color, repeat: { type: 'linear', count: fins, step: [(w - t) / (fins - 1), 0, 0] } });
    k.port('top', [0, 0, h], [0, 0, 1]);
  }
});

export const antenna = defineComponent({
  use: 'antenna',
  also: ['aerial', 'gps', 'gnss'],
  label: 'Antenna',
  about: 'an aerial standing on its base: puck (GPS), whip, or blade (aircraft).',
  params: { style: C(['puck', 'whip', 'blade'], ''), size: N(40, 4, 2000, 'height of a whip or blade, width of a puck'), color: K(TONE.ink, ''), accent: K(TONE.silver, '') },
  build: ({ n, s }, k) => {
    const u = n.size;
    if (s.style === 'puck') {
      k.add('puck', 'GPS puck', { kind: 'lathe', profile: [[0, 0], [u * 0.5, 0], [u * 0.5, u * 0.16], [u * 0.44, u * 0.26], [u * 0.3, u * 0.3], [0, u * 0.31]], material: 'abs', color: s.color, specs: { massG: u * 0.7, powerW: 0.4, voltage: 5 } });
      k.add('mark', 'arrow', { kind: 'extrude', profile: [[0, -u * 0.26], [u * 0.12, u * 0.04], [0, -u * 0.03], [-u * 0.12, u * 0.04]], height: u * 0.03, position: [0, 0, u * 0.31], material: 'abs', color: s.accent, specs: { massG: 0.2 } });
    } else if (s.style === 'whip') {
      k.add('base', 'base', { kind: 'cylinder', radius: u * 0.05, height: u * 0.1, sides: 6, position: [0, 0, u * 0.05], material: 'brass', color: TONE.gold, specs: { massG: 3 } });
      k.add('whip', 'whip', { kind: 'cylinder', radius: u * 0.034, radiusTop: u * 0.024, height: u * 0.92, position: [0, 0, u * 0.55], material: 'rubber', color: s.color, specs: { massG: u * 0.08, powerW: 1.5, voltage: 5 } });
    } else {
      k.add('blade', 'blade aerial', { kind: 'wing', span: u, rootChord: u * 0.62, tipChord: u * 0.34, sweep: 32, thickness: 0.1, camber: 0, side: 'right', rotation: [0, 270, 0], material: 'abs', color: s.color, specs: { massG: u * 0.4, powerW: 1.5, voltage: 5 } });
      k.add('foot', 'foot', { kind: 'loft', sections: [{ z: 0, size: [u * 0.2, u * 0.72], power: 2 }, { z: u * 0.05, size: [u * 0.14, u * 0.64], power: 2 }], material: 'aluminum', color: s.accent, specs: { massG: u * 0.2 } });
    }
    k.port('base', [0, 0, 0], [0, 0, -1]);
  }
});

export const vent = defineComponent({
  use: 'vent',
  also: ['grille', 'louver', 'louvre', 'intake_grille'],
  label: 'Vent',
  about: 'a framed louvre panel lying flat, facing up +Z: surface detail that reads as cooling.',
  params: { width: N(60, 4, 2000, ''), length: N(30, 4, 2000, ''), slats: N(5, 2, 24, ''), color: K(TONE.ink, ''), accent: K(TONE.gunmetal, 'slats') },
  build: ({ n, s }, k) => {
    const [w, l] = [n.width, n.length];
    const t = Math.min(w, l) * 0.08;
    const count = Math.round(n.slats);
    k.add('frame', 'vent frame', { kind: 'extrude', profile: [[-w / 2, -l / 2], [w / 2, -l / 2], [w / 2, l / 2], [-w / 2, l / 2]], holes: [{ x: 0, y: 0, w: w - t * 2, h: l - t * 2 }], height: t * 1.6, round: t * 0.3, position: [0, 0, t * 0.6], material: 'abs', color: s.color });
    k.add('back', 'dark opening', { kind: 'box', size: [w - t, l - t, t * 0.3], position: [0, 0, t * 0.05], material: 'abs', color: '#050607' });
    k.add('slats', 'slats', { kind: 'box', size: [w - t * 1.6, ((l - t * 2) / count) * 0.8, t * 0.28], position: [0, -((l - t * 2) * (count - 1)) / (2 * count), t * 0.75], rotation: [28, 0, 0], material: 'aluminum', color: s.accent, repeat: { type: 'linear', count, step: [0, (l - t * 2) / count, 0] } });
  }
});

export const screen = defineComponent({
  use: 'screen',
  also: ['display', 'monitor', 'panel'],
  label: 'Screen',
  about: 'a lit display lying flat on its back, facing up +Z, with a bezel, camera dot and buttons.',
  params: { width: N(150, 6, 3000, ''), height: N(80, 6, 2000, 'its other side'), thickness: N(9, 1, 200, ''), color: K(TONE.ink, ''), light: K('#58c8ff', '') },
  build: ({ n, s }, k) => {
    const [w, l, t] = [n.width, n.height, n.thickness];
    const e = Math.min(w, l);
    k.add('case', 'case', { kind: 'extrude', profile: [[-w / 2 + e * 0.06, -l / 2], [w / 2 - e * 0.06, -l / 2], [w / 2, -l / 2 + e * 0.06], [w / 2, l / 2 - e * 0.06], [w / 2 - e * 0.06, l / 2], [-w / 2 + e * 0.06, l / 2], [-w / 2, l / 2 - e * 0.06], [-w / 2, -l / 2 + e * 0.06]], height: t, round: t * 0.2, position: [0, 0, t / 2], material: 'aluminum', color: s.color });
    k.add('glass', 'screen', { kind: 'box', size: [w - e * 0.1, l - e * 0.14, t * 0.08], round: t * 0.03, position: [0, 0, t * 1.02], material: 'glass', color: s.light, glow: 0.45, opacity: 1, specs: { massG: w * l * 0.004, powerW: Math.max(0.5, w * l * 3e-4), voltage: 5 } });
    for (const [i, f] of [0.24, 0.02, -0.2].entries()) k.add(`line-${i + 1}`, 'screen readout', { kind: 'box', size: [w * (0.34 - i * 0.07), l * 0.045, t * 0.05], position: [-w * (0.22 - i * -0.035) + 0, l * f, t * 1.08], material: 'acrylic', color: TONE.white, glow: 0.9, specs: { massG: 0.1 } });
    k.add('dial', 'screen dial', { kind: 'torus', radius: l * 0.24, tubeRadius: l * 0.022, position: [w * 0.24, 0, t * 1.07], material: 'acrylic', color: TONE.white, glow: 0.9, specs: { massG: 0.1 } });
    k.port('back', [0, 0, 0], [0, 0, -1]);
  }
});

export const lightStrip = defineComponent({
  use: 'light_strip',
  also: ['led_strip', 'light_bar', 'light_blade'],
  label: 'Light strip',
  about: 'a glowing bar in a dark channel lying along X on its back at the origin, facing up +Z.',
  params: { length: N(200, 5, 6000, ''), width: N(8, 1, 200, ''), curve: N(0, -900, 900, 'how far its ends drop back along Y'), color: K('#4fd8ff', ''), power: N(6, 0, 500, 'W') },
  build: ({ n, s }, k) => {
    const x = n.length / 2;
    const w = n.width;
    const line = (z: number): Vec3[] => [[-x, n.curve, z], [-x * 0.5, n.curve * 0.25, z], [0, 0, z], [x * 0.5, n.curve * 0.25, z], [x, n.curve, z]];
    k.add('channel', 'channel', { kind: 'pipe', path: line(w * 0.3), smooth: true, section: [w * 1.5, w * 0.7], power: 5, material: 'aluminum', color: TONE.ink });
    k.add('light', 'light', { kind: 'pipe', path: line(w * 0.62), smooth: true, section: [w * 0.8, w * 0.36], power: 4, scale: [0.6, 1, 1, 1, 0.6], material: 'acrylic', color: s.color, glow: 1, specs: { massG: n.length * 0.02, powerW: n.power, voltage: 12, heatW: n.power * 0.6, cooling: 'air' } });
  }
});

export const ELECTRONICS = [batteryPack, camera, board, heatsink, antenna, vent, screen, lightStrip];
