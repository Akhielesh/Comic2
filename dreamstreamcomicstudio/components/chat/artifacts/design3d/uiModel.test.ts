// The logic behind the 3D design interface (uiModel.ts): filters, the part list's order, what a check colours,
// what Isolate keeps, the scale bar, the axis triad, the cut's position in words and the keyboard shortcuts.
import { describe, expect, it } from 'vitest';
import type { EngineReport } from '../../../../shared/design3d/engines';
import { normalizeDesignData } from '../../../../shared/design3d/normalize';
import { createDesignSession } from '../../../../shared/design3d/session';
import { solveDesign } from '../../../../shared/design3d/solve';
import { DRONE_DESIGN_DEMO } from './demoDesign';
import {
  NO_FILTER,
  assembliesOf,
  filterOn,
  ghostedParts,
  groupFacets,
  hiddenParts,
  knownParts,
  leadingChecks,
  leadingReports,
  lengthWords,
  massOfAll,
  massShare,
  matchingParts,
  materialFacets,
  measureSpans,
  nameWithin,
  namesOf,
  orderedParts,
  partLevels,
  placeOf,
  scaleBar,
  sectionOffset,
  sectionWords,
  shareWords,
  stageKeyAction,
  tintsOf,
  toggled,
  triadAxes,
  turnDegrees,
  withAttached
} from './uiModel';

const data = normalizeDesignData(DRONE_DESIGN_DEMO);
if (!data) throw new Error('the sample design did not pass the gate');
const solved = solveDesign(data);
const ids = (set: Iterable<string>) => [...set].sort();
const ctx = { named: new Set(['stack', 'arm']), changed: new Set(['landing-pad', 'camera']) };

const report = (id: string, checks: EngineReport['checks']): EngineReport => ({ id, label: id, headline: '', metrics: [], checks, assumptions: [] });

describe('filters', () => {
  it('is off until something is chosen, and a blank search does not count', () => {
    expect(filterOn(NO_FILTER)).toBe(false);
    expect(filterOn({ ...NO_FILTER, query: '   ' })).toBe(false);
    expect(filterOn({ ...NO_FILTER, named: true })).toBe(true);
    expect(ghostedParts(solved, NO_FILTER, ctx).size).toBe(0);
  });

  it('lists the groups in the design order and the materials most used first, counting parts', () => {
    expect(groupFacets(solved)).toEqual([
      { value: 'Frame', label: 'Frame', count: 6 },
      { value: 'Propulsion', label: 'Propulsion', count: 2 },
      { value: 'Electronics', label: 'Electronics', count: 5 }
    ]);
    const materials = materialFacets(solved);
    // Two materials are used three times each: a tie goes by name.
    expect(materials.slice(0, 2)).toEqual([
      { value: 'aluminum', label: 'Aluminium', count: 3 },
      { value: 'carbon_fiber', label: 'Carbon fibre', count: 3 }
    ]);
    expect(materials.reduce((sum, m) => sum + m.count, 0)).toBe(solved.parts.length);
  });

  it('widens inside one kind of filter and narrows across kinds', () => {
    expect(matchingParts(solved, { ...NO_FILTER, groups: ['Propulsion'] }, ctx).size).toBe(2);
    expect(matchingParts(solved, { ...NO_FILTER, groups: ['Propulsion', 'Electronics'] }, ctx).size).toBe(7);
    expect(ids(matchingParts(solved, { ...NO_FILTER, groups: ['Propulsion', 'Electronics'], materials: ['aluminum'] }, ctx))).toEqual(['motor']);
  });

  it('keeps only the parts a check names, or only what this version changed', () => {
    expect(ids(matchingParts(solved, { ...NO_FILTER, named: true }, ctx))).toEqual(['arm', 'stack']);
    expect(ids(matchingParts(solved, { ...NO_FILTER, changed: true }, ctx))).toEqual(['camera', 'landing-pad']);
    expect(matchingParts(solved, { ...NO_FILTER, named: true, changed: true }, ctx).size).toBe(0);
  });

  it('searches the name for every word, in any case', () => {
    expect(ids(matchingParts(solved, { ...NO_FILTER, query: 'STANDOFF' }, ctx))).toEqual(['standoff-front', 'standoff-rear']);
    expect(ids(matchingParts(solved, { ...NO_FILTER, query: 'rear stand' }, ctx))).toEqual(['standoff-rear']);
  });

  it('ghosts exactly the parts the filter leaves out', () => {
    const ghost = ghostedParts(solved, { ...NO_FILTER, groups: ['Frame'] }, ctx);
    expect(ghost.size).toBe(solved.parts.length - 6);
    expect(ghost.has('bottom-plate')).toBe(false);
    expect(ghost.has('battery')).toBe(true);
  });

  it('adds and takes away a choice', () => {
    expect(toggled(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggled(['a', 'b'], 'a')).toEqual(['b']);
  });
});

describe('the part list', () => {
  it('keeps the design groups as designed, each with its own mass', () => {
    const sections = orderedParts(solved, 'design');
    expect(sections.map((s) => s.name)).toEqual(['Frame', 'Propulsion', 'Electronics']);
    expect(sections[1].parts.map((p) => p.part.id)).toEqual(['motor', 'propeller']);
    expect(sections[1].mass).toBeCloseTo(4 * 33 + 4 * 4, 6);
    expect(sections.reduce((sum, s) => sum + s.mass, 0)).toBeCloseTo(solved.mass, 6);
  });

  it('is one list by mass, heaviest first with every copy counted, and one list by name', () => {
    const [byMass] = orderedParts(solved, 'mass');
    expect(byMass.name).toBeNull();
    expect(byMass.parts.slice(0, 2).map((p) => p.part.id)).toEqual(['battery', 'motor']);
    const [byName] = orderedParts(solved, 'name');
    expect(byName.parts[0].part.name).toBe('Arm');
    expect(byName.parts.map((p) => p.part.name)).toEqual([...byName.parts.map((p) => p.part.name)].sort((a, b) => a.localeCompare(b)));
  });

  it('gives each part its share of the whole mass', () => {
    const battery = solved.parts.find((p) => p.part.id === 'battery')!;
    expect(massOfAll(battery)).toBe(210);
    expect(massShare(solved, battery)).toBeCloseTo(210 / solved.mass, 6);
    expect(solved.parts.reduce((sum, p) => sum + massShare(solved, p), 0)).toBeCloseTo(1, 6);
    expect(shareWords(0.248)).toBe('24.8%');
    expect(shareWords(0.004)).toBe('under 1%');
    expect(shareWords(0)).toBe('0%');
  });
});

describe('what sits on what', () => {
  const part = (id: string) => solved.parts.find((p) => p.part.id === id)!;

  it('says what a part is on and what it carries', () => {
    expect(placeOf(solved, part('arm')).carries.map((c) => c.part)).toEqual(['motor', 'landing-pad']);
    expect(placeOf(solved, part('motor')).on).toEqual({ part: 'arm', name: part('arm').part.name });
    expect(placeOf(solved, part('lens')).carries).toEqual([]);
    expect(placeOf(solved, part('arm')).whole).toBeUndefined();
  });

  it('isolates a part with everything attached to it, down the chain', () => {
    expect(ids(withAttached(solved, 'arm'))).toEqual(['arm', 'landing-pad', 'motor', 'propeller']);
    expect(ids(withAttached(solved, 'lens'))).toEqual(['lens']);
  });

  it('hides everything else while a part is isolated, and adds to what was hidden by hand', () => {
    const byHand = new Set(['battery']);
    expect(hiddenParts(solved, byHand, null)).toBe(byHand);
    const hidden = hiddenParts(solved, byHand, 'camera');
    expect(solved.parts.filter((p) => !hidden.has(p.part.id)).map((p) => p.part.id)).toEqual(['camera', 'lens']);
    // A part that is no longer in the design isolates nothing.
    expect(hiddenParts(solved, byHand, 'gone')).toBe(byHand);
  });

  it('drops ids the design does not have', () => {
    expect(knownParts(solved, ['motor', 'gone', 'lens'])).toEqual(['motor', 'lens']);
  });
});

describe('checks', () => {
  const reports = [
    report('a', [{ level: 'ok', text: '', parts: ['motor'] }]),
    report('b', [
      { level: 'note', text: '', parts: ['motor', 'lens'] },
      { level: 'fail', text: '', parts: ['stack'] },
      { level: 'warn', text: '', parts: ['stack', 'arm'] }
    ]),
    report('c', [{ level: 'warn', text: '' }])
  ];

  it('puts the report with the worst finding first and keeps the engines in order otherwise', () => {
    expect(leadingReports(reports).map((r) => r.id)).toEqual(['b', 'c', 'a']);
    expect(leadingChecks(reports[1].checks).map((c) => c.level)).toEqual(['fail', 'warn', 'note']);
  });

  it('gives each named part the worst level any check gave it', () => {
    expect([...partLevels(reports)].sort()).toEqual([
      ['arm', 'warn'],
      ['lens', 'note'],
      ['motor', 'note'],
      ['stack', 'fail']
    ]);
  });

  it('colours parts by their worst verdict, a note as fine', () => {
    expect([...tintsOf(reports[1].checks)].sort()).toEqual([
      ['arm', 'warn'],
      ['lens', 'ok'],
      ['motor', 'ok'],
      ['stack', 'fail']
    ]);
    expect(tintsOf(reports[2].checks).size).toBe(0);
  });
});

describe('lengths, the scale bar and the cut', () => {
  it('writes a length in millimetres, and in metres from a metre up', () => {
    expect(lengthWords(50)).toBe('50 mm');
    expect(lengthWords(0.5)).toBe('0.5 mm');
    expect(lengthWords(1200)).toBe('1.2 m');
  });

  it('names the longest round length that fits the bar', () => {
    expect(scaleBar(1, 96)).toEqual({ mm: 50, px: 50, label: '50 mm' });
    expect(scaleBar(0.37, 96)).toMatchObject({ mm: 20, label: '20 mm' });
    expect(scaleBar(12, 96)).toMatchObject({ mm: 1000, label: '1 m' });
    expect(scaleBar(0.003, 96)).toMatchObject({ mm: 0.2, label: '0.2 mm' });
    for (const scale of [0.004, 0.09, 0.61, 3.3, 47]) {
      const bar = scaleBar(scale, 96)!;
      expect(bar.px).toBeLessThanOrEqual(96);
      // Never shorter than two fifths of the room: the next round length up would not have fitted.
      expect(bar.px).toBeGreaterThan(96 * 0.39);
      expect(bar.px).toBeCloseTo(bar.mm / scale, 6);
    }
  });

  it('shows no bar until the stage has said how big a pixel is', () => {
    expect(scaleBar(0)).toBeNull();
    expect(scaleBar(Number.NaN)).toBeNull();
    expect(scaleBar(-2)).toBeNull();
  });

  it('says where a cut is from the side its axis starts on', () => {
    expect(sectionOffset(solved, { axis: 'x', at: 0.5 })).toBeCloseTo(solved.size[0] / 2, 6);
    expect(sectionWords(solved, { axis: 'x', at: 0.5 })).toBe('171 mm from the left');
    expect(sectionWords(solved, { axis: 'y', at: 0 })).toBe('0 mm from the front');
    expect(sectionWords(solved, { axis: 'z', at: 2 })).toBe(`${lengthWords(solved.size[2])} from the bottom`);
  });

  it('splits a measured distance along the three axes', () => {
    expect(measureSpans({ distance: 13, from: [1, 2, 3], to: [4, -2, 15] })).toEqual([3, 4, 12]);
  });
});

describe('the view', () => {
  const at = (azimuth: number, elevation: number) => Object.fromEntries(triadAxes(azimuth, elevation).map((a) => [a.axis, a]));

  it('from the front: X to the right, Z up, Y pointing away', () => {
    const { x, y, z } = at(0, 0);
    expect([x.x, x.y]).toEqual([1, expect.closeTo(0, 6)]);
    expect([z.x, z.y]).toEqual([0, 1]);
    expect(Math.hypot(y.x, y.y)).toBeCloseTo(0, 6);
    expect(y.toward).toBeCloseTo(-1, 6);
  });

  it('from the right: Y to the right, X pointing at the eye', () => {
    const { x, y } = at(90, 0);
    expect(y.x).toBeCloseTo(1, 6);
    expect(Math.hypot(x.x, x.y)).toBeCloseTo(0, 6);
    expect(x.toward).toBeCloseTo(1, 6);
  });

  it('from above: X to the right, Y up the screen, Z pointing at the eye', () => {
    const { x, y, z } = at(0, 90);
    expect(x.x).toBeCloseTo(1, 6);
    expect(y.y).toBeCloseTo(1, 6);
    expect(z.toward).toBeCloseTo(1, 6);
  });

  it('draws the farthest axis first', () => {
    const order = triadAxes(37, 25).map((a) => a.toward);
    expect(order).toEqual([...order].sort((p, q) => p - q));
  });

  it('reads a turn as 0 to 359', () => {
    expect(turnDegrees(-30)).toBe(330);
    expect(turnDegrees(360)).toBe(0);
    expect(turnDegrees(37.4)).toBe(37);
  });
});

describe('the keyboard', () => {
  it('maps the keys of the 3D view', () => {
    expect(stageKeyAction('1')).toEqual({ type: 'look', look: 'hologram' });
    expect(stageKeyAction('4')).toEqual({ type: 'look', look: 'blueprint' });
    expect(stageKeyAction('f')).toEqual({ type: 'fit' });
    expect(stageKeyAction('F')).toEqual({ type: 'fit' });
    expect(stageKeyAction('m')).toEqual({ type: 'measure' });
    expect(stageKeyAction('x')).toEqual({ type: 'section' });
    expect(stageKeyAction('l')).toEqual({ type: 'labels' });
    expect(stageKeyAction('[')).toEqual({ type: 'nudge', by: -0.02 });
    expect(stageKeyAction(']')).toEqual({ type: 'nudge', by: 0.02 });
    expect(stageKeyAction('Escape')).toEqual({ type: 'clear' });
  });

  it('leaves every other key alone', () => {
    for (const key of ['5', '0', 'a', 'Enter', 'ArrowLeft', 'Tab', ' ', 'F5']) expect(stageKeyAction(key)).toBeNull();
  });
});

describe('components', () => {
  // A bike's front end, as the server sends it: a fork, a wheel and bars mounted on it, and one hand-written part.
  const made = createDesignSession(null).apply({
    components: [
      { id: 'fork', name: 'Fork', use: 'fork' },
      { id: 'wheel', name: 'Front wheel', use: 'wheel', on: 'fork.axle' },
      { id: 'bars', name: 'Bars', use: 'handlebar', on: 'fork.clamp' }
    ],
    parts: [{ id: 'plate', name: 'Name plate', kind: 'box', size: [60, 4, 30], parent: 'fork', position: [0, -20, 40], material: 'aluminum' }]
  }).data!;
  const bike = solveDesign(normalizeDesignData(JSON.parse(JSON.stringify(made)))!);
  const tyre = bike.parts.find((p) => p.part.id === 'wheel-tyre')!;

  it('gathers every part under the component it belongs to', () => {
    const whole = assembliesOf(bike);
    expect([...whole.keys()].sort()).toEqual(['bars', 'fork', 'wheel']);
    expect([...whole.values()].reduce((n, a) => n + a.parts.length, 0)).toBe(bike.parts.length - 1);
    expect(nameWithin(tyre, whole.get('wheel'))).toBe('Tyre');
    expect(nameWithin(tyre, undefined)).toBe(tyre.part.name);
  });

  it('names a component once, however many of its parts changed', () => {
    expect(namesOf(bike, [...assembliesOf(bike).get('wheel')!.parts.map((p) => p.part.id), 'plate', 'gone'])).toEqual(['Front wheel', 'Name plate']);
  });

  it('says what a component is mounted on and what it carries', () => {
    expect(placeOf(bike, tyre).whole?.name).toBe('Front wheel');
    expect(placeOf(bike, tyre).on?.name).toBe('Fork');
    const fork = bike.parts.find((p) => p.part.of === 'fork')!;
    expect(placeOf(bike, fork).on).toBeUndefined();
    expect(placeOf(bike, fork).carries.map((c) => c.name).sort()).toEqual(['Bars', 'Front wheel', 'Name plate']);
  });

  it('isolates the whole component with what is mounted on it', () => {
    expect([...withAttached(bike, 'wheel-tyre')].every((id) => id.startsWith('wheel-'))).toBe(true);
    expect(withAttached(bike, 'wheel-tyre').size).toBe(assembliesOf(bike).get('wheel')!.parts.length);
    expect(withAttached(bike, bike.parts.find((p) => p.part.of === 'fork')!.part.id).size).toBe(bike.parts.length);
  });
});
