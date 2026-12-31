// An unmanned aircraft laid out the way one is sized: the span and length asked for, a wing whose lift acts where it
// can be balanced, thrust to match the weight, and the battery slid along the body until the balance point sits a
// little ahead of the neutral point. That last step is solved from the real masses of every part, not guessed.
//
// Origin: the middle of the body. The nose is at -Y.

import { solveDesign } from '../solve.js';
import type { Vec3 } from '../spec.js';
import { wingPlanform } from '../shapes.js';
import { ALONG, B, C, K, N, TONE } from '../components/kit.js';
import { assemble } from '../components/index.js';
import { defineBase } from './kit.js';

export const aircraft = defineBase({
  use: 'aircraft',
  also: ['delta_aircraft', 'fixed_wing', 'delta_drone', 'delta_wing_drone', 'plane', 'airplane', 'uav', 'jet', 'flying_wing_drone', 'glider'],
  label: 'Fixed-wing drone',
  object: 'fixed_wing',
  about: 'a complete electric aircraft, trimmed to balance: body, true airfoil wing with elevons, fins, propulsion, battery, avionics, camera, landing gear.',
  params: {
    span: N(900, 120, 20000, 'overall width, tip to tip'),
    length: N(0, 100, 20000, 'overall, nose to tail; 0 picks one'),
    plan: C(['delta', 'cranked', 'ogive', 'flying_wing', 'swept', 'straight'], 'wing outline'),
    drive: C(['twin_jet', 'jet', 'pusher', 'twin_pusher', 'tractor'], 'ducted fans or propellers'),
    altitude: N(120, 0, 30000, 'metres it flies at'),
    camera: B(true, ''),
    lights: B(false, 'a bright light ring round the camera'),
    gear: C(['auto', 'tricycle', 'skids', 'none'], ''),
    style: C(['sleek', 'stealth', 'survey'], 'stealth is flat-sided and dark, survey is rounded and light'),
    color: K('', 'body'),
    wing_color: K('', ''),
    accent: K('', ''),
    glow: K('#4fd8ff', '')
  },
  fit: { span: 0, length: 1 },
  make: ({ n, s, b, given }) => {
    const S = n.span;
    const tailless = s.plan === 'delta' || s.plan === 'cranked' || s.plan === 'ogive' || s.plan === 'flying_wing';
    const total = given.has('length') && n.length ? n.length : S * (s.plan === 'flying_wing' ? 0.52 : tailless ? 0.95 : 0.8);
    const jet = s.drive === 'jet' || s.drive === 'twin_jet';
    const twin = s.drive.startsWith('twin');
    // The body, less what sticks out behind it.
    const L = total * (jet ? 0.97 : s.drive === 'tractor' ? 0.94 : 0.93);
    const w = Math.max(28, Math.min(L * (tailless ? 0.24 : 0.15), S * (s.plan === 'flying_wing' ? 0.12 : tailless ? 0.15 : 0.1)));
    const h = w * (s.style === 'stealth' ? 0.66 : 0.8);
    const root = s.plan === 'flying_wing' ? L * 0.66 : tailless ? L * 0.7 : L * 0.26;
    const body = s.color || (s.style === 'stealth' ? '#2a2f37' : s.style === 'survey' ? '#f1f3f5' : '#dfe4ea');
    const skin = s.wing_color || (s.style === 'survey' ? '#e6e9ed' : '#262b33');
    const accent = s.accent || (s.style === 'stealth' ? '#6f7885' : '#ff6a1f');
    const wingZ = -h * 0.12;
    const glow = s.glow;

    const stance = L * 0.46;
    const make = (wingY: number, packY: number, gearY: number): { components: Record<string, unknown>[]; parts: Record<string, unknown>[] } => {
      const components: Record<string, unknown>[] = [
        { id: 'body', name: 'Fuselage', use: 'fuselage', length: L, width: w, height: h, nose: s.style === 'survey' ? 'rounded' : s.style === 'stealth' ? 'chined' : 'sharp', hump: s.style === 'survey' ? 'sensor' : 'canopy', intakes: jet ? (twin ? 'side' : 'top') : 'none', tail: jet && !twin ? 'open' : 'boat', color: body, accent },
        { id: 'wing', name: 'Wing', use: 'aircraft_wing', span: S * (tailless ? 0.985 : 1), root, plan: s.plan, thickness: tailless ? 0.075 : 0.11, tips: tailless ? 'winglet' : 'raked', color: skin, accent: s.style === 'stealth' ? '#59626e' : '#cfd5dc', position: [0, wingY, wingZ] }
      ];
      const parts: Record<string, unknown>[] = [];
      const add = (id: string, name: string, group: string, shape: Record<string, unknown>): void => void parts.push({ id, name, group, ...shape });
      const pair = { type: 'mirror', axis: 'x' };
      const wingEnd = wingY + root / 2;

      if (jet) {
        const d = twin ? w * 0.62 : Math.min(w * 0.74, h * 0.82);
        const at = twin ? w * 0.62 : 0;
        const y = L * 0.5 - d * 0.6;
        components.push({ id: 'jet', name: twin ? 'Ducted fans' : 'Ducted fan', use: 'ducted_fan', diameter: d, length: d * 1.9, nozzle: 'petal', voltage: 22.2, glow, position: [at, y, twin ? h * 0.32 : h * 0.1], rotation: ALONG['-y'], ...(twin ? { repeat: pair } : {}) });
        if (twin) add('nacelle', 'Nacelle fairing', 'Fuselage', { kind: 'loft', sections: [{ z: -d * 0.72, size: [d * 1.12, d * 1.1], power: 2.4 }, { z: d * 0.2, size: [d * 1.24, d * 1.2], power: 2.8 }, { z: d * 1.5, size: [d * 0.86, d * 0.9], power: 3.4 }, { z: L * 0.34, size: [d * 0.24, d * 0.5], power: 3 }], position: [at * 0.96, y, h * 0.3], rotation: ALONG['-y'], material: 'carbon_fiber', color: body, fill: 0.05, repeat: pair, note: 'Leads air from the side intakes to the fans.' });
      } else {
        // Propeller sizes are set by the disc they need: about a third of the span for one, a quarter for two.
        const d = S * (twin ? 0.24 : 0.3);
        const m = Math.max(14, 28 * (d / 127) ** 0.6);
        const thrust = 960 * (d / 127) ** 1.3;
        const pull = s.drive === 'tractor';
        const x = twin ? S * 0.24 : 0;
        // Behind the wing's own trailing edge where the motor sits, which on a swept wing is behind the root's.
        const t = x / (S / 2);
        const slope = s.plan === 'flying_wing' ? 33 : s.plan === 'swept' ? 28 : s.plan === 'straight' ? 3 : 0;
        const late = slope ? Math.tan((slope * Math.PI) / 180) * (S / 2) * t - root * t * (s.plan === 'flying_wing' ? 0.55 : 0.45) : 0;
        const y = pull ? -L / 2 : twin ? wingEnd + Math.max(0, late) + m * 0.5 : L / 2;
        const z = twin ? wingZ + root * 0.03 : pull ? -h * 0.11 : h * 0.06;
        components.push({ id: 'motor', name: twin ? 'Motors' : 'Motor', use: 'motor', diameter: m, thrust, voltage: 14.8, position: [x, y, z], rotation: pull ? ALONG['-y'] : ALONG.y, ...(twin ? { repeat: pair } : {}) });
        components.push({ id: 'prop', name: twin ? 'Propellers' : 'Propeller', use: 'propeller', diameter: d, blades: twin ? 3 : 2, rake: 0.7, spinner: true, accent, on: 'motor.shaft' });
        if (twin) add('pod', 'Motor pod', 'Wing', { kind: 'loft', sections: [{ z: 0, size: [m * 1.04, m * 1.04] }, { z: m * 1.6, size: [m * 1.3, m * 1.24] }, { z: m * 4.4, size: [m * 0.9, m * 0.8] }, { z: m * 6.6, size: [m * 0.1, m * 0.1] }], position: [x, y, z], rotation: ALONG['-y'], material: 'carbon_fiber', color: body, fill: 0.1, repeat: pair });
        else add('mount', 'Motor mount', 'Fuselage', { kind: 'cylinder', radius: m * 0.62, height: L * 0.05, position: [0, y + (pull ? L * 0.02 : -L * 0.02), z], rotation: ALONG.y, material: 'aluminum', color: TONE.gunmetal, fill: 0.2 });
      }

      const fh = S * (tailless ? 0.13 : 0.16);
      if (tailless) {
        if (s.plan !== 'flying_wing') components.push({ id: 'fin', name: 'Tail fins', use: 'tail_fin', height: fh, root: L * 0.2, cant: s.style === 'stealth' ? 34 : 22, sweep: 44, color: skin, accent, position: [w * (twin && jet ? 0.62 : 0.26), Math.min(L * 0.36, wingEnd - L * 0.09), twin && jet ? h * 0.32 + w * 0.37 : h * 0.3], repeat: pair });
      } else {
        const ty = L * 0.5 - L * 0.075;
        components.push({ id: 'fin', name: 'Tail fin', use: 'tail_fin', height: fh, root: L * 0.16, sweep: 32, color: skin, accent, position: [0, ty, h * 0.16] });
        components.push({ id: 'tailplane', name: 'Tailplane', use: 'aircraft_wing', span: S * 0.34, root: L * 0.13, tip: L * 0.075, plan: 'straight', sweep: 14, thickness: 0.08, tips: 'none', lights: false, color: skin, accent, position: [0, ty + L * 0.01, h * 0.14] });
      }

      // Inside: the battery first, because the craft is balanced with it.
      // It weighs about a third of a craft loaded as models of its kind are (45 to 55 g for each dm² of wing).
      const packWide = w * 0.52;
      const packHigh = h * 0.42;
      const packGrams = ((S * root * 0.6) / 1e4) * (tailless ? 50 : 55) * 0.36;
      const packLong = Math.max(packWide * 1.1, Math.min(L * 0.34, (packGrams * 1000) / 1.95 / (packWide * packHigh)));
      components.push({ id: 'battery', name: 'Battery', use: 'battery_pack', style: 'lipo', width: packWide, length: packLong, height: packHigh, voltage: jet ? 22.2 : 14.8, position: [0, packY, -h * 0.34] });
      const u = Math.min(w * 0.5, L * 0.1);
      components.push({ id: 'avionics', name: 'Flight computer', use: 'circuit_board', width: u, length: u, layers: 2, regulator: 12, voltage: jet ? 22.2 : 14.8, power: 5, position: [0, L * 0.14, -h * 0.26] });
      add('tray', 'Equipment tray', 'Fuselage', { kind: 'box', size: [w * 0.62, L * 0.56, Math.max(1, h * 0.035)], position: [0, -L * 0.04, -h * 0.355], material: 'plywood', color: '#1a1d22', fill: 0.5, note: 'The battery and electronics are strapped to it; it slides to set the balance.' });
      add('tray-former', 'Body former', 'Fuselage', { kind: 'box', size: [w * 0.6, Math.max(1.2, L * 0.006), h * 0.3], position: [0, -L * 0.2, -h * 0.24], material: 'plywood', repeat: { type: 'linear', count: 3, step: [0, L * 0.18, 0] } });
      components.push({ id: 'gps', name: 'GPS', use: 'antenna', style: 'puck', size: Math.max(12, w * 0.3), position: [0, L * 0.16, h * 0.46] });
      components.push({ id: 'aerial', name: 'Radio aerial', use: 'antenna', style: 'blade', size: Math.max(12, h * 0.42), position: [0, L * 0.27, h * 0.38] });
      if (b.camera) components.push({ id: 'camera', name: 'Camera', use: 'camera', style: 'ball', size: Math.max(14, w * 0.36), lights: b.lights, tilt: 25, on: 'body.chin' });
      if (b.lights) components.push({ id: 'floodlight', name: 'Search light', use: 'headlight', style: 'twin', width: w * 0.5, height: h * 0.26, position: [0, -L * 0.36, -h * 0.34], rotation: [108, 0, 0] });
      add('probe', 'Airspeed probe', 'Fuselage', { kind: 'cylinder', radius: Math.max(0.8, w * 0.012), radiusTop: Math.max(0.5, w * 0.006), height: L * 0.075, position: [w * 0.24, -L * 0.42, -h * 0.02], rotation: ALONG['-y'], material: 'stainless' });
      const gear = s.gear === 'auto' ? (S > 1100 ? 'tricycle' : 'none') : s.gear;
      if (gear !== 'none') components.push({ id: 'gear', name: 'Landing gear', use: 'landing_gear', style: gear, height: Math.max(h * 0.9, jet ? 0 : S * (twin ? 0.12 : 0.15) * 1.18) + h * 0.2, track: gear === 'skids' ? w * 1.7 : S * 0.24, mount: w * 0.4, base: stance, position: [0, s.drive === 'tractor' ? Math.max(gearY, -L * 0.5 + stance * 0.53 + S * 0.05) : gearY, -h * 0.2], rotation: [180, 0, 0] });
      else add('skid', 'Belly skid', 'Fuselage', { kind: 'pipe', path: [[0, -L * 0.2, -h * 0.46], [0, -L * 0.08, -h * 0.55], [0, L * 0.14, -h * 0.55], [0, L * 0.28, -h * 0.4]], smooth: true, section: [w * 0.09, h * 0.06], material: 'nylon', color: '#15171b', note: 'It is launched by hand and lands on this.' });
      if (glow && s.style !== 'survey') components.push({ id: 'spine-light', name: 'Spine light', use: 'light_strip', length: L * 0.16, width: Math.max(1.5, w * 0.03), power: 1.5, color: glow, position: [0, L * 0.3, h * 0.46], rotation: [5, 0, 90] });
      return { components, parts };
    };

    // Balance it. The wing starts where its lift acts at the middle of the body; the battery is then moved until the
    // craft balances 8% of the mean chord ahead of the neutral point, and what the battery cannot reach the wing does.
    let wingY = tailless ? L * 0.5 - root / 2 - L * (jet ? (twin ? 0.045 : 0.13) : 0.03) : -L * 0.06;
    let packY = -L * 0.12;
    let gearY = L * 0.02;
    const reach: [number, number] = [-L * 0.27, L * 0.02];
    for (let step = 0; step < 4; step += 1) {
      const trial = make(wingY, packY, gearY);
      const made = assemble(trial.components, trial.parts);
      const solved = solveDesign(made);
      const wing = made.parts.find((p) => p.id === 'wing-skin');
      if (!wing || !solved.balance) break;
      // The main wheels (0.3 of the wheelbase behind the gear's middle) stand a little behind the balance point.
      gearY = solved.balance[1] - stance * 0.2;
      const plan = wingPlanform(wing);
      // A tail behind the wing carries the neutral point back a fifth of a chord or so.
      const neutral = wingY + plan.center[1] + (tailless ? 0 : plan.mac * 0.22);
      const goal = neutral - plan.mac * 0.08;
      const pack = solved.parts.filter((p) => p.of === 'battery').reduce((sum, p) => sum + p.mass * p.instances.length, 0);
      const miss = goal - solved.balance[1];
      if (Math.abs(miss) < plan.mac * 0.004) break;
      const wanted = packY + (miss * solved.mass) / Math.max(1, pack);
      const moved = Math.max(reach[0], Math.min(reach[1], wanted));
      const left = miss - ((moved - packY) * pack) / solved.mass;
      packY = moved;
      // Moving the wing back moves the goal with it, and carries only the wing's own mass.
      if (Math.abs(left) > plan.mac * 0.004) wingY -= left * 1.12;
    }
    const done = make(wingY, packY, gearY);
    const title = `${s.plan === 'flying_wing' ? 'Flying-wing' : s.plan === 'delta' ? 'Delta-wing' : s.plan === 'cranked' ? 'Double-delta' : s.plan === 'ogive' ? 'Ogival-delta' : 'Fixed-wing'} drone`;
    return { title, ...done, environment: { altitudeM: n.altitude || undefined, ambientC: Math.round(15 - (n.altitude || 0) * 0.0065), speedKmh: 70 } };
  }
});

export type { Vec3 };
