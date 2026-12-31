// A two-wheeler laid out the way a chassis designer starts: wheels on a wheelbase, a steering axis set by rake and
// trail, a swingarm pivot, a battery as low and as far forward as the front wheel allows, and the rider's three
// points (bars, seat, pegs) placed round it. The model styles it from there.
//
// Origin: on the ground, midway between the axles. Forward is -Y.

import type { Vec3 } from '../spec.js';
import { ALONG, B, C, K, N, TONE, aim } from '../components/kit.js';
import { defineBase } from './kit.js';

const RAD = Math.PI / 180;

export const motorcycle = defineBase({
  use: 'motorcycle',
  also: ['motorbike', 'bike', 'electric_motorcycle', 'motor_bike', 'two_wheeler', 'scooter'],
  label: 'Electric motorcycle',
  object: 'motorcycle',
  about: 'a complete electric motorcycle on real chassis geometry (rake, trail, wheelbase, ground clearance): about 45 components and body parts.',
  params: {
    style: C(['street', 'futuristic', 'cafe', 'sport', 'adventure'], 'sets wheels, forks, bars, lamps and bodywork'),
    wheelbase: N(1430, 700, 2200, ''),
    rake: N(24.5, 15, 45, 'steering angle from upright'),
    trail: N(100, 20, 220, ''),
    front_wheel: N(600, 200, 900, 'over the tyre'),
    rear_wheel: N(632, 200, 900, 'over the tyre'),
    seat_height: N(810, 400, 1000, ''),
    battery_kwh: N(8, 0.5, 30, ''),
    power: N(35000, 500, 250000, 'peak W'),
    voltage: N(96, 24, 900, ''),
    color: K('', 'bodywork'),
    accent: K('', ''),
    glow: K('', 'light accents'),
    lights: B(true, '')
  },
  make: ({ n, s }) => {
    const style = s.style;
    const future = style === 'futuristic';
    const sport = style === 'sport';
    const adv = style === 'adventure';
    const cafe = style === 'cafe';
    const body = s.color || (future ? '#e9edf2' : sport ? '#c3162c' : cafe ? '#1f4a3d' : adv ? '#d9c39a' : '#1d2f4f');
    const accent = s.accent || (future ? '#16191e' : cafe ? '#c99a4b' : TONE.gold);
    const glow = s.glow || '#4fd8ff';

    const Rf = n.front_wheel / 2;
    const Rr = n.rear_wheel / 2;
    const yF = -n.wheelbase / 2;
    const yR = n.wheelbase / 2;
    const k = n.wheelbase / 1430;
    const rake = n.rake * RAD;
    // Trail is how far the tyre's contact trails the steering axis: the fork carries the axle ahead of that axis.
    const offset = Math.max(8, Math.min(90, Rf * Math.sin(rake) - n.trail * Math.cos(rake)));
    const forkLong = (adv ? 790 : 690) * k;
    const onFork = (up: number, back = 0): Vec3 => [0, yF + up * Math.sin(rake) + back * Math.cos(rake), Rf + up * Math.cos(rake) - back * Math.sin(rake)];
    const head = onFork(forkLong * 0.86, offset);
    const front = future ? 130 : 120;
    const rear = future ? 200 : adv ? 150 : 180;
    // The chain runs just outside the rear tyre and inside the swingarm.
    const drive = rear / 2 + 17;

    // The swingarm pivots just above the motor shaft, so the chain keeps its length as the wheel moves.
    const armLong = 585 * k;
    const pivot: Vec3 = [0, yR - armLong, Rr + 72 * k];
    const shaft: Vec3 = [0, pivot[1] - 62 * k, pivot[2] - 58 * k];

    // The battery fills the space from behind the front tyre to the motor, up from the ground clearance.
    const clearance = (adv ? 235 : 165) * k;
    const packFront = yF + Rf + 72 * k;
    const packBack = shaft[1] - 108 * k;
    const packLong = Math.max(180, packBack - packFront);
    const packWide = 205;
    const packTop = Math.min(720 * k, clearance + Math.max(200, (((n.battery_kwh * 1000) / 210) * 1e6) / (packWide * packLong)));
    const packHigh = packTop - clearance;
    const packY = (packFront + packBack) / 2;
    const seatZ = n.seat_height - 70;
    const seatY = pivot[1] + 190 * k;

    const wheelStyle = future ? 'aero' : sport ? 'twin' : cafe || adv ? 'wire' : 'spoke';
    const tread = adv ? 'block' : 'road';
    const components: Record<string, unknown>[] = [
      { id: 'fork', name: 'Front fork', use: 'fork', length: forkLong, lead: offset, spacing: front + 82, leg: 53, style: future ? 'blade' : cafe ? 'classic' : 'inverted', color: future ? accent : cafe ? TONE.silver : TONE.gold, disc: 320, position: [0, yF, Rf], rotation: [-n.rake, 0, 0] },
      { id: 'front-wheel', name: 'Front wheel', use: 'wheel', diameter: n.front_wheel, width: front, style: wheelStyle, tread, discs: 2, disc: 320, hub: front + 16, on: 'fork.axle', accent, ...(future ? { glow, color: '#1a1e25' } : {}) },
      { id: 'bars', name: 'Handlebar', use: 'handlebar', width: sport ? 660 : adv ? 860 : future ? 700 : 760, rise: sport ? -20 : adv ? 95 : cafe ? -10 : 45, pullback: sport ? 40 : 70, mirrors: future ? 'none' : 'bar_end', on: 'fork.clamp' },
      { id: 'headlight', name: 'Headlight', use: 'headlight', style: future ? 'slit' : sport ? 'twin' : 'ring', width: future ? 230 : sport ? 250 : 180, height: future ? 96 : sport ? 110 : 172, on: 'fork.lamp' },
      { id: 'swingarm', name: 'Swingarm', use: 'swingarm', length: armLong, width: rear + 92, drop: pivot[2] - Rr, style: adv || cafe ? 'trellis' : 'twin', beam: 66, color: future ? '#22262d' : TONE.silver, position: pivot },
      { id: 'rear-wheel', name: 'Rear wheel', use: 'wheel', diameter: n.rear_wheel, width: rear, style: wheelStyle, tread, discs: 1, disc: 240, hub: rear + 40, accent, position: [0, yR, Rr], rotation: [0, 0, 180], ...(future ? { glow, color: '#1a1e25' } : {}) },
      { id: 'battery', name: 'Battery', use: 'battery_pack', style: 'case', width: packWide, length: packLong, height: packHigh, voltage: n.voltage, capacity: (n.battery_kwh * 1e6) / n.voltage, amps: Math.max((n.power / n.voltage) * 1.25, 100), color: '#1b1f26', accent: future ? glow : '#ff8a1e', position: [0, packY, clearance] },
      { id: 'motor', name: 'Drive motor', use: 'drive_motor', diameter: 206 * k, length: (drive + 6) / 0.6, fins: 22, power: n.power, voltage: n.voltage, box: false, color: '#3d434c', position: shaft },
      { id: 'chain', name: future ? 'Belt drive' : 'Chain drive', use: 'chain_drive', distance: yR - shaft[1], drop: Rr - shaft[2], front: 86, rear: 218, width: future ? 20 : 15, style: future ? 'belt' : 'chain', position: [drive, shaft[1], shaft[2]] },
      { id: 'seat', name: 'Seat', use: 'seat', length: (sport ? 380 : cafe ? 520 : 460) * k, width: cafe ? 230 : 270, nose: 130, thickness: 66, kick: sport ? 70 : cafe ? 14 : 44, accent: future ? glow : accent, position: [0, seatY, seatZ] },
      { id: 'converter', name: '12 V converter', use: 'circuit_board', width: 90, length: 70, power: 20, voltage: n.voltage, regulator: 12, position: [0, seatY + 40, seatZ - 92] },
      { id: 'controller', name: 'Motor controller', use: 'heatsink', width: 170, length: 150, height: 52, fins: 14, position: [0, packBack - 92 * k, packTop + 16] }
    ];
    // The shock spans from the swingarm's bridge to the frame, whatever their positions are.
    const low: Vec3 = [0, pivot[1] + armLong * 0.3, pivot[2] - (pivot[2] - Rr) * 0.26 + 34];
    const high: Vec3 = [0, pivot[1] + 62 * k, seatZ - 118];
    const lean: Vec3 = [high[0] - low[0], high[1] - low[1], high[2] - low[2]];
    components.push({ id: 'shock', name: 'Rear shock', use: 'shock', length: Math.hypot(...lean), diameter: 72, color: future ? glow : TONE.red, position: low, rotation: aim(lean) });

    const pair = { type: 'mirror', axis: 'x' };
    const tube = future ? '#22262d' : cafe ? '#15171a' : '#8c929b';
    const parts: Record<string, unknown>[] = [];
    const add = (id: string, name: string, group: string, shape: Record<string, unknown>): void => void parts.push({ id, name, group, ...shape });
    const spar = packWide / 2 + 26;
    add('head-tube', 'Steering head', 'Frame', { kind: 'tube', radius: 38, innerRadius: 20, height: forkLong * 0.17, position: head, rotation: [-n.rake, 0, 0], material: 'aluminum', color: tube, note: 'Holds the steering bearings; the whole front end turns in it.' });
    add('main-spar', 'Main spar', 'Frame', { kind: 'pipe', path: [[24, head[1] + 14, head[2] - 4], [spar * 0.72, head[1] + 110 * k, head[2] - 46 * k], [spar, packY + 10, packTop - 26 * k], [spar + 4, pivot[1] - 60 * k, pivot[2] + 130 * k], [spar - 6, pivot[1], pivot[2] + 10]], smooth: true, section: [30, 92], power: 5, scale: [0.72, 1, 1, 0.92, 0.72], material: 'aluminum', color: tube, fill: 0.2, repeat: pair, note: 'A stiff twin-spar frame wrapped round the battery.' });
    add('down-tube', 'Down tube', 'Frame', { kind: 'pipe', path: [[30, head[1] + 24, head[2] - 60], [spar * 0.9, packFront + 6, packTop - 110 * k], [spar, packFront + 22, clearance + 40], [spar, packBack - 40, clearance + 16], [spar - 8, pivot[1] - 6, pivot[2] - 40]], radius: 14, material: 'steel', color: tube, repeat: pair });
    add('pivot-plate', 'Pivot plate', 'Frame', { kind: 'extrude', smooth: true, profile: [[-62, 92], [18, 120], [58, 40], [46, -70], [12, -128], [-50, -110], [-78, -20]], holes: [{ x: 14, y: 78, d: 26 }, { x: -34, y: -44, d: 34 }], height: 16, round: 3, position: [spar + 5, pivot[1], pivot[2]], rotation: aim([1, 0, 0]), material: 'aluminum', color: '#aeb4bc', repeat: pair });
    add('subframe', 'Seat rail', 'Frame', { kind: 'pipe', path: [[spar - 30, pivot[1] - 40, pivot[2] + 190 * k], [86, seatY - 130 * k, seatZ - 26], [78, seatY + 120 * k, seatZ - 14], [44, seatY + 330 * k, seatZ + 52]], smooth: true, radius: 11, material: 'steel', color: tube, repeat: pair });
    add('subframe-stay', 'Seat stay', 'Frame', { kind: 'pipe', path: [[spar - 14, pivot[1] + 6, pivot[2] + 84], [82, seatY + 110 * k, seatZ - 20]], radius: 9, material: 'steel', color: tube, repeat: pair });
    add('shock-mount', 'Shock mount', 'Frame', { kind: 'cylinder', radius: 13, height: spar * 2 - 40, position: high, rotation: ALONG.x, material: 'steel', color: tube });
    add('shock-tab', 'Mount bracket', 'Frame', { kind: 'pipe', path: [[spar - 24, high[1], high[2]], [82, seatY - 100 * k, seatZ - 24]], section: [10, 46], material: 'steel', color: tube, repeat: pair });
    add('cradle', 'Battery cradle', 'Frame', { kind: 'pipe', path: [[-spar, packY - packLong * 0.24, clearance + 18], [spar, packY - packLong * 0.24, clearance + 18]], section: [36, 12], material: 'aluminum', color: tube, repeat: { type: 'linear', count: 2, step: [0, packLong * 0.48, 0] } });
    add('motor-mount', 'Motor mount', 'Frame', { kind: 'pipe', path: [[92, shaft[1] + 20, shaft[2] + 60 * k], [spar + 4, pivot[1] - 6, pivot[2] + 26]], section: [20, 54], material: 'aluminum', color: '#aeb4bc', repeat: pair });

    // Mudguards follow the tyres at an even gap.
    const arc = (y: number, z: number, r: number, from: number, to: number): Vec3[] => Array.from({ length: 7 }, (_, i) => [0, y + r * Math.sin((from + ((to - from) * i) / 6) * RAD), z + r * Math.cos((from + ((to - from) * i) / 6) * RAD)] as Vec3);
    const lift = adv ? 60 : 17;
    add('front-guard', 'Front mudguard', 'Bodywork', { kind: 'pipe', path: arc(yF, Rf, Rf + lift, future ? -62 : -44, future ? 74 : 82), smooth: true, section: [front + 26, 5], power: 3, scale: [0.52, 0.86, 1, 1, 1, 0.96, 0.78], material: 'carbon_fiber', color: body });
    add('front-guard-stay', 'Mudguard stay', 'Bodywork', { kind: 'pipe', path: [[(front + 82) / 2, onFork(forkLong * 0.4)[1], onFork(forkLong * 0.4)[2]], [front / 2 + 12, yF + (Rf + lift) * Math.sin(16 * RAD), Rf + (Rf + lift) * Math.cos(16 * RAD)]], section: [8, 26], material: 'aluminum', color: accent, repeat: pair });
    add('hugger', 'Rear hugger', 'Bodywork', { kind: 'pipe', path: arc(yR, Rr, Rr + 19, -78, 26), smooth: true, section: [rear + 22, 5], power: 3, scale: [0.72, 1, 1, 1, 1, 0.9, 0.6], material: 'carbon_fiber', color: '#191c21' });
    add('hugger-stay', 'Hugger stay', 'Bodywork', { kind: 'pipe', path: [[(rear + 92) / 2, pivot[1] + armLong * 0.34, pivot[2] - 10], [rear / 2 + 6, yR + (Rr + 19) * Math.sin(-58 * RAD), Rr + (Rr + 19) * Math.cos(-58 * RAD)]], section: [8, 22], material: 'aluminum', color: accent, repeat: pair });

    // The upper body: a cowl over the electronics where a petrol bike has its tank.
    const cowlFront = head[1] + 26 * k;
    const cowlBack = seatY - (sport ? 150 : cafe ? 210 : 170) * k;
    const cowlLong = cowlBack - cowlFront;
    const cowlZ = seatZ + 92 * k;
    const cy = (cowlFront + cowlBack) / 2;
    const wide = future ? 268 : sport ? 300 : 286;
    const cowl = future
      ? [{ z: -0.5, size: [120, 66], offset: [0, -44], power: 3 }, { z: -0.28, size: [184, 128], offset: [0, -22], power: 2.6 }, { z: 0.02, size: [wide, 176], offset: [0, 6], power: 2.2 }, { z: 0.3, size: [wide * 0.92, 164], offset: [0, 16], power: 2 }, { z: 0.5, size: [120, 74], offset: [0, 4], power: 2.4 }]
      : [{ z: -0.5, size: [112, 78], offset: [0, -40], power: 3 }, { z: -0.24, size: [196, 158], offset: [0, -14], power: 3 }, { z: 0.08, size: [wide, 196], offset: [0, 4], power: 3 }, { z: 0.36, size: [wide * 0.86, 176], offset: [0, 6], power: 3 }, { z: 0.5, size: [150, 108], offset: [0, -4], power: 3 }];
    const cowlAt = (f: number): number => cy - f * cowlLong;
    add('cowl', 'Upper cowl', 'Bodywork', { kind: 'loft', sections: cowl.map((q) => ({ ...q, z: q.z * cowlLong })), position: [0, cy, cowlZ], rotation: ALONG['-y'], material: 'abs', color: body, note: 'Covers the controller and charger; the rider grips it with their knees.' });
    add('cowl-spine', 'Cowl spine', 'Bodywork', { kind: 'pipe', path: [[0, cowlAt(0.4), cowlZ + 90], [0, cowlAt(0.16), cowlZ + 97], [0, cowlAt(-0.14), cowlZ + 74], [0, cowlAt(-0.42), cowlZ + 4]], smooth: true, section: [future ? 34 : 46, 8], power: 3, scale: [0.6, 1, 1, 0.5], material: 'carbon_fiber', color: accent });
    add('charge-door', 'Charge port', 'Bodywork', { kind: 'cylinder', radius: 31, height: 12, position: [0, cowlAt(0.12), cowlZ + 100], rotation: [6, 0, 0], material: 'aluminum', color: '#cfd5dc', specs: { massG: 140 } });
    add('charge-ring', 'Charge light', 'Bodywork', { kind: 'torus', radius: 26, tubeRadius: 2.4, position: [0, cowlAt(0.12), cowlZ + 106], rotation: [6, 0, 0], material: 'acrylic', color: glow, glow: 0.9, specs: { massG: 5 } });
    add('cowl-stay', 'Cowl mount', 'Frame', { kind: 'pipe', path: [[spar - 8, packY + 6, packTop - 6], [70, cy + 10, cowlZ - 60]], section: [12, 40], material: 'aluminum', color: tube, repeat: pair });
    // Side panels between the cowl and the battery, each following the frame.
    add('side-panel', 'Side panel', 'Bodywork', { kind: 'pipe', path: [[wide * 0.36, cowlAt(0.38), cowlZ - 34], [spar + 22, packY - packLong * 0.16, packTop + 16], [spar + 26, packY + packLong * 0.22, packTop - 78 * k], [spar + 16, packBack + 26, packTop - 160 * k]], smooth: true, section: [9, 128 * k], power: 4, scale: [0.55, 1, 0.9, 0.34], material: 'abs', color: body, repeat: pair });
    add('side-panel-trim', 'Panel trim', 'Bodywork', { kind: 'pipe', path: [[wide * 0.36 + 6, cowlAt(0.38), cowlZ - 36], [spar + 29, packY - packLong * 0.16, packTop + 12], [spar + 33, packY + packLong * 0.22, packTop - 82 * k], [spar + 21, packBack + 26, packTop - 162 * k]], smooth: true, section: [4, future ? 9 : 14], scale: [0.6, 1, 1, 0.5], material: future ? 'acrylic' : 'aluminum', color: future ? glow : accent, ...(future ? { glow: 0.95, specs: { massG: 30, powerW: 4, voltage: 12 } } : {}), repeat: pair });
    add('knee-pad', 'Knee pad', 'Bodywork', { kind: 'loft', sections: [{ z: -78, size: [16, 44], power: 3 }, { z: 0, size: [20, 78], power: 3.4 }, { z: 78, size: [16, 40], power: 3 }], position: [wide * 0.47, cowlAt(-0.1), cowlZ - 8], rotation: [90, 0, 6], material: 'rubber', color: '#1a1c20', repeat: pair });
    add('chin', future ? 'Chin fairing' : 'Belly pan', 'Bodywork', { kind: 'loft', sections: [{ z: -packLong * 0.5, size: [150, 40], offset: [0, 24], power: 4 }, { z: -packLong * 0.1, size: [packWide + 34, 92], offset: [0, 10], power: 4 }, { z: packLong * 0.34, size: [packWide + 22, 120], offset: [0, 26], power: 3.4 }, { z: packLong * 0.56, size: [70, 60], offset: [0, 62], power: 3 }], position: [0, packY - 6, clearance - 2], rotation: ALONG['-y'], material: 'carbon_fiber', color: future ? body : '#15181c', fill: 0.05 });
    add('chin-vent', 'Belly vent', 'Bodywork', { kind: 'box', size: [5, 10, 46], round: 2, position: [packWide / 2 + 18, packY - packLong * 0.2, clearance + 12], rotation: [24, 0, 0], material: 'abs', color: '#050608', repeat: { type: 'linear', count: 5, step: [0, 24, 0] } });

    // The tail. The number plate hangs behind the tyre, clear of it.
    const round = (r: number, deg: number): Vec3 => [0, yR + r * Math.sin(deg * RAD), Rr + r * Math.cos(deg * RAD)];
    const tailY = seatY + (sport || future ? 330 : 300) * k;
    const kick = sport ? 96 : future ? 82 : 44;
    add('tail', 'Tail cowl', 'Bodywork', { kind: 'loft', sections: [{ z: -205 * k, size: [future ? 60 : 96, 26], offset: [0, kick * 0.62], power: 3 }, { z: -90 * k, size: [140, 58], offset: [0, kick * 0.4], power: 3.4 }, { z: 60 * k, size: [214, 88], offset: [0, 4], power: 3.6 }, { z: 190 * k, size: [190, 66], offset: [0, -20], power: 4 }], position: [0, tailY, seatZ + 26], rotation: ALONG['-y'], material: 'abs', color: body });
    add('tail-light', 'Tail light', 'Lights', { kind: 'pipe', path: [[-54, tailY + 178 * k, seatZ + 26 + kick * 0.6], [-22, tailY + 206 * k, seatZ + 26 + kick * 0.62], [22, tailY + 206 * k, seatZ + 26 + kick * 0.62], [54, tailY + 178 * k, seatZ + 26 + kick * 0.6]], smooth: true, section: [9, future ? 7 : 16], material: 'acrylic', color: TONE.tail, glow: 1, specs: { massG: 60, powerW: 6, voltage: 12 } });
    if (!future) add('indicator', 'Indicator', 'Lights', { kind: 'capsule', radius: 10, height: 52, position: [70, tailY + 92 * k, seatZ + 26 + kick * 0.34], rotation: [0, 90, 10], material: 'acrylic', color: '#ff9a1f', glow: 0.7, repeat: pair, specs: { massG: 40, powerW: 5, voltage: 12, duty: 0.05 } });
    add('plate-holder', 'Plate holder', 'Bodywork', { kind: 'pipe', path: [[0, tailY + 86 * k, seatZ + 26 + kick * 0.3], [0, tailY + 176 * k, seatZ + 8 + kick * 0.3], round(Rr + 74, 36), round(Rr + 84, 54)], smooth: true, section: [30, 8], material: 'aluminum', color: '#15181c' });
    add('plate', 'Number plate', 'Bodywork', { kind: 'box', size: [170, 3, 120], round: 1.4, position: round(Rr + 90, 53), rotation: [-24, 0, 0], material: 'aluminum', color: '#f1f3f5' });

    if (sport || adv || future) add('screen', 'Windscreen', 'Bodywork', { kind: 'pipe', path: [[0, onFork(forkLong * 0.99)[1] - 96, onFork(forkLong * 0.99)[2] - 20], [0, onFork(forkLong * 1.1)[1] - 66, onFork(forkLong * 1.1)[2] + 6], [0, onFork(forkLong * (adv ? 1.42 : 1.24))[1] - 20, onFork(forkLong * (adv ? 1.42 : 1.24))[2]]], smooth: true, section: [future ? 170 : 232, 4], power: 3, scale: [1, 0.94, 0.55], material: 'polycarbonate', color: '#9fc4de', opacity: 0.42 });
    if (sport || adv || future) add('screen-mount', 'Screen mount', 'Bodywork', { kind: 'pipe', path: [[34, onFork(forkLong * 0.97)[1] - 6, onFork(forkLong * 0.97)[2]], [34, onFork(forkLong * 1.05)[1] - 74, onFork(forkLong * 1.05)[2] - 6]], radius: 6, material: 'aluminum', color: '#15181c', repeat: pair });

    // Where the rider's feet go, and what it stands on when nobody rides it.
    const peg: Vec3 = [spar + 16, pivot[1] - 8, pivot[2] - (sport ? 20 : 74)];
    add('peg-hanger', 'Peg hanger', 'Controls', { kind: 'pipe', path: [[spar + 12, pivot[1] + 14, pivot[2] + 46], [spar + 24, pivot[1] + 16, pivot[2] - 20], peg], smooth: true, section: [10, 30], material: 'aluminum', color: accent, repeat: pair });
    add('peg', 'Footpeg', 'Controls', { kind: 'cylinder', radius: 11, height: 92, position: [peg[0] + 44, peg[1], peg[2]], rotation: ALONG.x, material: 'aluminum', color: '#23272e', repeat: pair });
    add('peg-grip', 'Peg grip', 'Controls', { kind: 'torus', radius: 11, tubeRadius: 1.8, position: [peg[0] + 18, peg[1], peg[2]], rotation: ALONG.x, material: 'rubber', repeat: pair });
    add('brake-pedal', 'Rear brake pedal', 'Controls', { kind: 'pipe', path: [[peg[0] + 6, peg[1], peg[2] - 16], [peg[0] + 12, peg[1] - 70, peg[2] - 24], [peg[0] + 34, peg[1] - 142, peg[2] - 8]], smooth: true, section: [10, 13], material: 'aluminum', color: '#aeb4bc' });
    add('brake-pivot', 'Pedal pivot', 'Controls', { kind: 'cylinder', radius: 9, height: 34, position: [peg[0] + 2, peg[1], peg[2] - 10], rotation: ALONG.x, material: 'steel' });
    add('side-stand', 'Side stand', 'Controls', { kind: 'pipe', path: [[-(spar - 4), packBack - 22, clearance + 22], [-(spar + 46), packBack - 6, clearance * 0.5], [-(spar + 104), packBack + 14, 9]], smooth: true, radius: 10, material: 'steel', color: '#23272e', note: 'It leans on this when parked: a motorcycle balances only when it is moving.' });
    add('stand-foot', 'Stand foot', 'Controls', { kind: 'box', size: [44, 62, 7], round: 3, position: [-(spar + 106), packBack + 14, 4], material: 'steel', color: '#23272e' });
    add('cable-main', 'Main cable', 'Electrics', { kind: 'pipe', radius: 9, smooth: true, path: [[40, packBack - 6, packTop - 60], [46, packBack + 26, packTop - 20], [44, packBack - 30, packTop + 24]], material: 'silicone', color: '#e0701c', repeat: { type: 'linear', count: 3, step: [-24, 0, 0] } });
    add('controller-mount', 'Controller tray', 'Frame', { kind: 'box', size: [spar * 2 - 26, 130, 8], round: 2, position: [0, packBack - 92 * k, packTop + 12], material: 'aluminum', color: tube });
    add('converter-tray', 'Converter tray', 'Frame', { kind: 'box', size: [170, 96, 6], round: 2, position: [0, seatY + 40, seatZ - 94], material: 'aluminum', color: tube });
    add('converter-hanger', 'Tray hanger', 'Frame', { kind: 'pipe', path: [[80, seatY + 40, seatZ - 94], [82, seatY + 40, seatZ - 18]], section: [6, 40], material: 'aluminum', color: tube, repeat: pair });
    return { title: future ? 'Futuristic electric motorcycle' : 'Electric motorcycle', components, parts, environment: { speedKmh: 60 } };
  }
});
