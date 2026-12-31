import { describe, expect, it } from 'vitest';
import { createDesignSession } from './session';

// The faults a real design came back with, each written small: what is put right by itself, and what is sent back.

const apply = (input: Record<string, unknown>, ask?: string) => createDesignSession(null, ask).apply(input);
const musts = (r: ReturnType<typeof apply>): string => r.findings!.filter((f) => f.level === 'must').map((f) => f.text).join('\n');
/** What the review says of how it is put together, leaving the engines out. */
const builtRight = (r: ReturnType<typeof apply>): string => r.findings!.filter((f) => f.level === 'must' && !/^(Mechanics|Heat|Electricity): /.test(f.text)).map((f) => f.text).join('\n');
const shoulds = (r: ReturnType<typeof apply>): string => r.findings!.filter((f) => f.level === 'should').map((f) => f.text).join('\n');

const hub = { id: 'hub', name: 'Hub', kind: 'cylinder', radius: 40, height: 60, rotation: [0, 90, 0], position: [0, -700, 300], material: 'aluminum' };
const frame = { id: 'frame', name: 'Frame', kind: 'pipe', path: [[0, -700, 300], [0, 0, 600], [0, 700, 300]], radius: 20, material: 'steel' };

describe('what is put right by itself', () => {
  it('a ring of spokes written at a hub turns about the hub, not about the whole design', () => {
    const r = apply({ parts: [frame, hub, { id: 'spokes', name: 'Struts', kind: 'box', size: [20, 260, 20], position: [0, -700, 300], material: 'aluminum', repeat: { type: 'radial', count: 5, axis: 'x' } }] });
    expect(r.solved!.size[2]).toBeLessThan(500);
    expect(r.solved!.parts.find((p) => p.part.id === 'spokes')!.instances.every((i) => Math.hypot(i.center[1] + 700, i.center[2] - 300) < 1)).toBe(true);
    expect(r.content).toMatch(/turning about the design's origin/);
    expect(builtRight(r)).toBe('');
  });

  it('a ring meant to stand round the design is left alone', () => {
    const r = apply({ parts: [{ id: 'disc', name: 'Disc', kind: 'cylinder', radius: 100, height: 10, material: 'aluminum' }, { id: 'legs', name: 'Legs', kind: 'cylinder', radius: 5, height: 60, position: [80, 0, -30], material: 'steel', repeat: { type: 'radial', count: 4 } }] });
    expect(r.solved!.parts.find((p) => p.part.id === 'legs')!.instances).toHaveLength(4);
    expect(Math.round(r.solved!.parts.find((p) => p.part.id === 'legs')!.instances[1].center[1])).toBe(80);
    expect(r.content).not.toMatch(/Put right/);
  });

  it('a fin and its light that hang a little off the wing are brought to it together', () => {
    const wing = { id: 'wing', name: 'Plate', kind: 'box', size: [400, 200, 10], material: 'carbon_fiber' };
    const r = apply({ parts: [wing, { id: 'fin', name: 'Fin', kind: 'box', size: [4, 60, 60], position: [225, 0, 30], material: 'abs' }, { id: 'lamp', name: 'Tip marker', kind: 'box', size: [8, 8, 8], position: [231, 0, 30], material: 'abs' }] });
    expect(r.content).toMatch(/Fin.*hung 2\d(\.\d)? mm off Plate/);
    const [fin, lamp] = ['fin', 'lamp'].map((id) => r.solved!.parts.find((p) => p.part.id === id)!.instances[0].center[0]);
    expect(fin).toBeLessThan(204);
    expect(lamp - fin).toBeCloseTo(6, 1);
    expect(builtRight(r)).toBe('');
  });
});

describe('what is sent back', () => {
  it('a part far off anything, with how far and which way', () => {
    const r = apply({ parts: [{ id: 'a', name: 'Base', kind: 'box', size: [100, 100, 20], material: 'abs' }, { id: 'b', name: 'Knob', kind: 'box', size: [10, 10, 10], position: [0, 0, 400], material: 'abs' }] });
    expect(musts(r)).toMatch(/Knob floats in the air, 385 mm from .*Base.*\[0, 0, -385\]/);
    expect(r.content).toMatch(/NOT READY: do not answer yet/);
    expect(r.data!.warnings!.join(' ')).toMatch(/Knob floats/);
  });

  it('a propeller that would hit something, and two that overlap', () => {
    const r = apply({ components: [{ id: 'm', use: 'motor' }, { id: 'p', use: 'propeller', on: 'm.shaft', params: { diameter: 200 } }], parts: [{ id: 'post', name: 'Post', kind: 'box', size: [10, 10, 80], position: [80, 0, 20], material: 'abs' }, { id: 'floor', name: 'Floor', kind: 'box', size: [260, 60, 4], position: [0, 0, -2], material: 'abs' }] });
    expect(musts(r)).toMatch(/Propeller would hit Post as it turns/);
    const two = apply({ parts: [{ id: 'bar', name: 'Bar', kind: 'box', size: [300, 20, 4], position: [0, 0, -2], material: 'abs' }], components: [{ id: 'a', use: 'motor', position: [-60, 0, 0] }, { id: 'b', use: 'motor', position: [60, 0, 0] }, { id: 'pa', use: 'propeller', on: 'a.shaft', params: { diameter: 150 } }, { id: 'pb', use: 'propeller', on: 'b.shaft', params: { diameter: 150 } }] });
    expect(musts(two)).toMatch(/discs overlap: their centres are 120 mm apart and need more than 150 mm/);
  });

  it('a craft built back to front', () => {
    const r = apply({ parts: [{ id: 'b', name: 'Body', kind: 'box', size: [50, 400, 50], material: 'abs' }, { id: 'n', name: 'Nose cone', kind: 'box', size: [40, 20, 40], position: [0, 210, 0], material: 'abs' }, { id: 't', name: 'Tail fin', kind: 'box', size: [4, 40, 60], position: [0, -190, 50], material: 'abs' }] });
    expect(musts(r)).toMatch(/built back to front/);
  });

  it('a thing without the parts or the proportions of what it claims to be', () => {
    const r = apply({ title: 'Electric motorcycle', parts: [{ id: 'b', name: 'Body', kind: 'box', size: [300, 2000, 2000], material: 'abs' }] }, 'build an electric motor bike');
    expect(r.data!.object).toBe('motorcycle');
    expect(musts(r)).toMatch(/A motorcycle needs two wheels, a fork/);
    expect(musts(r)).toMatch(/1 times as tall as it is long; a motorcycle is 0.42 to 0.76/);
  });

  it('a light no one could see, and bare blocks where the library has the real thing', () => {
    const r = apply({ parts: [{ id: 'b', name: 'Case', kind: 'box', size: [100, 100, 60], material: 'abs' }, { id: 'l', name: 'Status light', kind: 'box', size: [8, 8, 8], material: 'acrylic', glow: 1 }, { id: 'w', name: 'Front wheel', kind: 'cylinder', radius: 30, height: 20, position: [60, 0, -20], rotation: [0, 90, 0], material: 'rubber' }] });
    expect(musts(r)).toMatch(/Status light cannot be seen/);
    expect(shoulds(r)).toMatch(/Front wheel → component wheel/);
  });

  it('says to stop after enough calls, and to say what is still wrong', () => {
    const s = createDesignSession(null);
    let last = '';
    for (let i = 0; i < 5; i += 1) last = s.apply({ fresh: true, parts: [{ id: 'a', name: 'Base', kind: 'box', size: [100, 100, 20], material: 'abs' }, { id: 'b', name: 'Knob', kind: 'box', size: [10, 10, 10], position: [0, 0, 400], material: 'abs' }] }).content;
    expect(last).toMatch(/Enough calls for one answer: answer now, and say plainly what is still wrong/);
  });
});
