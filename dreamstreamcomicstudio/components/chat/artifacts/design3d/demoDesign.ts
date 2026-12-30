import type { Design3DData } from '../../../../shared/design3d/spec';

// A realistic design for the Gallery, the tests and the QA scene: a five-inch quadcopter written the way the
// chat model writes one. One arm, one motor and one propeller are described once; the solver makes four of each.

export const DRONE_DESIGN_DEMO: Design3DData = {
  title: 'Five-inch camera quadcopter',
  summary: 'A 220 mm carbon frame with four brushless motors, the battery on top and a tilted action camera.',
  units: 'mm',
  version: 3,
  parts: [
    {
      id: 'bottom-plate',
      name: 'Bottom plate',
      kind: 'box',
      size: [42, 110, 3],
      round: 1,
      material: 'carbon_fiber',
      group: 'Frame',
      note: 'The main structural plate. The arms bolt to it and the electronics sit on it.'
    },
    {
      id: 'arm',
      name: 'Arm',
      kind: 'box',
      size: [110, 16, 4],
      round: 1.5,
      parent: 'bottom-plate',
      position: [70, 0, 0],
      repeat: { type: 'radial', count: 4, axis: 'z', start: 45 },
      material: 'carbon_fiber',
      group: 'Frame',
      note: 'Carries a motor at its tip. Four arms in an X give even lift and a clear camera view.'
    },
    {
      id: 'standoff-front',
      name: 'Front standoff',
      kind: 'cylinder',
      radius: 2.5,
      height: 25,
      sides: 6,
      attach: { to: 'bottom-plate', face: 'top', offset: [16, -45, 0] },
      repeat: { type: 'mirror', axis: 'x' },
      material: 'aluminum',
      color: '#c2410c',
      group: 'Frame',
      note: 'Holds the top plate 25 mm above the bottom plate.'
    },
    {
      id: 'standoff-rear',
      name: 'Rear standoff',
      kind: 'cylinder',
      radius: 2.5,
      height: 25,
      sides: 6,
      attach: { to: 'bottom-plate', face: 'top', offset: [16, 45, 0] },
      repeat: { type: 'mirror', axis: 'x' },
      material: 'aluminum',
      color: '#c2410c',
      group: 'Frame',
      note: 'Holds the top plate 25 mm above the bottom plate.'
    },
    {
      id: 'top-plate',
      name: 'Top plate',
      kind: 'box',
      size: [42, 110, 2],
      round: 1,
      attach: { to: 'bottom-plate', face: 'top', gap: 25 },
      material: 'carbon_fiber',
      group: 'Frame',
      note: 'Closes the frame and carries the battery.'
    },
    {
      id: 'motor',
      name: 'Motor',
      kind: 'cylinder',
      radius: 14,
      height: 18,
      attach: { to: 'arm', face: 'top', offset: [45, 0, 0] },
      material: 'aluminum',
      color: '#3f3f46',
      group: 'Propulsion',
      note: 'A 2306-size brushless motor. One per arm, wired to the speed controller in the stack.',
      specs: { massG: 33, thrustG: 1400, powerW: 600, duty: 0.15 }
    },
    {
      id: 'propeller',
      name: 'Propeller',
      kind: 'cylinder',
      radius: 63.5,
      height: 1.5,
      attach: { to: 'motor', face: 'top', gap: 3 },
      material: 'polycarbonate',
      color: '#38bdf8',
      opacity: 0.35,
      group: 'Propulsion',
      note: 'The swept disc of a five-inch propeller, shown to check that the discs clear each other and the frame.',
      specs: { massG: 4 }
    },
    {
      id: 'stack',
      name: 'Flight controller stack',
      kind: 'box',
      size: [36, 36, 14],
      attach: { to: 'bottom-plate', face: 'top', gap: 2 },
      material: 'pcb',
      group: 'Electronics',
      note: 'The flight controller above a four-in-one speed controller, on soft mounts.',
      specs: { massG: 20, powerW: 4, heatW: 2.5, maxTempC: 100 }
    },
    {
      id: 'battery',
      name: 'Battery',
      kind: 'box',
      size: [35, 75, 30],
      round: 3,
      attach: { to: 'top-plate', face: 'top', offset: [0, 8, 0] },
      material: 'battery',
      group: 'Electronics',
      note: 'A six-cell 1300 mAh pack, the heaviest part. It sits a little behind centre to balance the camera.',
      specs: { massG: 210, voltage: 22.2, capacityMah: 1300, maxCurrentA: 130 }
    },
    {
      id: 'camera',
      name: 'Camera',
      kind: 'box',
      size: [28, 24, 26],
      round: 3,
      attach: { to: 'bottom-plate', face: 'top', offset: [0, -42, 0] },
      rotation: [-20, 0, 0],
      material: 'abs',
      color: '#27272a',
      group: 'Electronics',
      note: 'Tilted up 20 degrees so the view stays level when the drone leans forward at speed.',
      specs: { massG: 65, powerW: 4 }
    },
    {
      id: 'lens',
      name: 'Lens',
      kind: 'cylinder',
      radius: 8,
      height: 5,
      rotation: [90, 0, 0],
      attach: { to: 'camera', face: 'front' },
      material: 'glass',
      group: 'Electronics',
      note: 'A wide lens, about 150 degrees across.'
    },
    {
      id: 'antenna',
      name: 'Video antenna',
      kind: 'pipe',
      path: [
        [0, 0, 0],
        [0, 14, 22],
        [0, 20, 58]
      ],
      radius: 1.6,
      parent: 'top-plate',
      position: [12, 50, 1],
      material: 'rubber',
      group: 'Electronics',
      note: 'Kept behind and above the frame so the carbon does not block the signal.'
    },
    {
      id: 'landing-pad',
      name: 'Landing pad',
      kind: 'box',
      size: [14, 14, 6],
      round: 2,
      attach: { to: 'arm', face: 'bottom', offset: [45, 0, 0] },
      material: 'foam',
      group: 'Frame',
      note: 'Soft feet under each motor that take the knock of landing.'
    }
  ],
  changed: ['landing-pad', 'camera'],
  callouts: [
    { part: 'motor', text: 'One motor written once, placed on every arm' },
    { part: 'battery', text: 'Heaviest part, set back to balance the camera' }
  ]
};
