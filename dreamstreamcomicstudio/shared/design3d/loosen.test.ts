import { describe, expect, it } from 'vitest';
import { loosen, numberIn } from './loosen';
import { createDesignSession } from './session';

// The right design in the wrong clothes: how smaller models write a call.

const apply = (input: unknown) => createDesignSession(null).apply(input as Record<string, unknown>);

describe('a figure with its unit', () => {
  it('is read in the unit the field is in', () => {
    const cases: [string, string, number][] = [
      ['1400', 'length', 1400], ['1400mm', 'length', 1400], ['60 cm', 'width', 600], ['2.5 ft', 'span', 762], ['5in', 'diameter', 127], ['1,200 mm', 'height', 1200],
      ['6,000 ft', 'altitude', 1828.8], ['1200 m', 'altitudeM', 1200], ['35 kW', 'power', 35000], ['8 kWh', 'battery_kwh', 8], ['1.2kWh', 'capacityWh', 1200],
      ['48V', 'voltage', 48], ['-20', 'offset', -20], ['25 kg', 'massG', 25000], ['90°', 'sweep', 90]
    ];
    for (const [text, key, n] of cases) expect(numberIn(text, key), `${key}: ${text}`).toBeCloseTo(n, 4);
  });

  it('is left alone when it is words', () => {
    for (const text of ['matte black', 'M5 x 20 bolt', '', '#112233', '2026 edition', 'fork.axle', '1.2.3']) expect(numberIn(text, 'x'), text).toBeUndefined();
  });
});

describe('a call written loosely', () => {
  const whole = apply({ base: { use: 'motorcycle', params: { style: 'sport', wheelbase: 1400 } } }).data!;

  it.each([
    ['the base in a string', { base: '{"use":"motorcycle","params":{"style":"sport","wheelbase":1400}}' }],
    ['its figures beside its name, with units', { base: { use: 'motorcycle', style: 'sport', wheelbase: '1400mm' } }],
    ['another word for it', { base: { type: 'motorbike', style: 'sport', wheelbase: '1.4 m' } }],
    ['the whole call in a string', '{"base":{"use":"motorcycle","style":"sport","wheelbase":"140 cm"}}']
  ])('reads %s as the same design', (_name, input) => {
    expect(apply(input).data!.parts).toEqual(whole.parts);
  });

  it('reads components in a string, keyed by id, or alone', () => {
    const want = apply({ components: [{ id: 'w', use: 'wheel', params: { diameter: 600 } }] }).data!.parts;
    for (const components of ['[{"id":"w","use":"wheel","params":{"diameter":"600"}}]', { w: { use: 'wheel', diameter: '60cm' } }, { id: 'w', use: 'wheel', diameter: 600 }]) expect(apply({ components }).data!.parts).toEqual(want);
  });

  it('reads a size and a place however the three numbers are written', () => {
    const want = apply({ parts: [{ id: 'a', name: 'A', kind: 'box', size: [100, 50, 20], position: [0, 0, 10] }] }).data!.parts;
    for (const part of [
      { size: '100, 50, 20', position: '[0,0,10]' },
      { size: '100 x 50 x 20 mm', position: { x: 0, y: 0, z: 10 } },
      { size: '10cm x 5cm x 2cm', position: { z: '10mm' } },
      { size: '10 x 5 x 2 cm', position: '0 0 10' },
      { size: '100x50x20', position: '(0, 0, 10mm)' },
      { size: '100mm×50mm×20mm', position: '0,0,10.0' },
      { size: ['100mm', '50', 20], position: ['0', '0', '10'] }
    ])
      expect(apply({ parts: [{ id: 'a', name: 'A', kind: 'box', ...part }] }).data!.parts, JSON.stringify(part)).toEqual(want);
  });

  it('keeps words as words and leaves a well-written call as it was', () => {
    const call = { title: '2026', parts: [{ id: '1', name: '42', kind: 'box', size: [1, 2, 3], note: '[see manual]', group: '7', repeat: { type: 'radial', count: 4, about: 'hub' } }], remove: ['5'], environment: { ambientC: 25 } };
    expect(loosen(call)).toEqual(call);
    expect(loosen({ remove: 'seat, fork' })).toEqual({ remove: ['seat', 'fork'] });
  });

  it('never throws, and says what there is when it cannot be read', () => {
    for (const input of [null, 3, '', '{', [], { base: 7 }, { parts: 'none' }, { parts: [null, 3, 'x', { id: 'b', kind: 'blob' }] }, { components: [null, { id: 'z' }] }]) expect(apply(input).data).toBeNull();
    expect(apply({ base: { use: 'hoverbike' } }).content).toMatch(/there is no base "hoverbike".*motorcycle, aircraft, multicopter, robot_arm, rover/);
  });
});
