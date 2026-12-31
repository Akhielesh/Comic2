import { describe, expect, it } from 'vitest';
import { canSplit, fitNames, groupPins, hits, placeLabels, splitCore, type LabelInput, type ShrinkingName } from './layout';

const at = (key: string, lat: number, lng: number, more = {}) => ({ key, lat, lng, ...more });
const lisbon = at('lisbon', 38.72, -9.14, { anchor: true });
const chiado = [at('a', 38.711, -9.142), at('b', 38.7112, -9.1424), at('c', 38.6916, -9.216)];

describe('groups', () => {
  it('put places that cover each other into one mark, and take them apart closer in', () => {
    const far = groupPins(chiado, 13);
    expect(far.map((g) => g.pins.map((p) => p.key))).toEqual([['a', 'b'], ['c']]);
    expect(far[0].key).toBe('group:a');
    expect(groupPins(chiado, 18).every((g) => g.pins.length === 1)).toBe(true);
  });
  it('from far away a town stands for its places, and is not drawn among them', () => {
    const country = groupPins([lisbon, ...chiado], 6);
    expect(country).toHaveLength(1);
    expect(country[0].anchor?.key).toBe('lisbon');
    expect(country[0].pins).toHaveLength(3);
    expect(groupPins([lisbon, ...chiado], 13).some((g) => g.anchor)).toBe(false);
    // A town with nothing on the board is always there.
    expect(groupPins([lisbon], 14)[0].anchor?.key).toBe('lisbon');
  });
  it('never hide the place somebody is looking at', () => {
    const groups = groupPins([lisbon, { ...chiado[0], solo: true }, ...chiado.slice(1)], 6);
    expect(groups.some((g) => g.key === 'a' && g.pins.length === 1)).toBe(true);
  });
  it('know when zooming in would not help', () => {
    expect(canSplit([at('a', 1, 1), at('b', 1, 1)])).toBe(false);
    expect(canSplit([at('a', 1, 1), at('b', 1.01, 1)])).toBe(true);
  });
});

describe('the first look', () => {
  const city = Array.from({ length: 7 }, (_, i) => at(`p${i}`, 38.71 + i * 0.002, -9.14));
  it('leaves a day trip far outside the city for the edge of the map', () => {
    const { core, beyond } = splitCore([...city, at('sintra', 38.7876, -9.3906)]);
    expect(beyond.map((p) => p.key)).toEqual(['sintra']);
    expect(core).toHaveLength(7);
  });
  it('keeps everything when the far places are many, or near enough', () => {
    expect(splitCore([...city, at('belem', 38.6916, -9.216)]).beyond).toEqual([]);
    expect(splitCore([...city.slice(0, 4), at('x', 39.5, -9), at('y', 39.6, -9), at('z', 39.7, -9)]).beyond).toEqual([]);
    expect(splitCore(city.slice(0, 3)).beyond).toEqual([]);
  });
});

describe('names', () => {
  const pin = (key: string, x: number, y: number, width: number | null = 60): LabelInput => ({ key, at: { x, y }, box: { x: -15, y: -35, w: 30, h: 36 }, width });
  const room = { width: 400, height: 300 };
  it('stand beside the pin, on the other side when that is taken, and nowhere when there is no room', () => {
    expect(placeLabels([pin('a', 100, 100)], room).get('a')).toBe('right');
    expect(placeLabels([pin('a', 390, 100)], room).get('a')).toBe('left');
    expect(placeLabels([pin('a', 100, 100, 500)], room).has('a')).toBe(false);
  });
  it('are given out in order of importance', () => {
    const sides = placeLabels([pin('first', 150, 100, 80), pin('second', 210, 100, 80)], room);
    expect(sides.get('first')).toBe('left');
    expect(sides.has('second')).toBe(true);
  });
  it('are not written under the buttons', () => {
    expect(placeLabels([pin('a', 200, 40)], room, [{ x: 210, y: 0, w: 190, h: 46 }]).get('a')).not.toBe('right');
  });
  it('go to a side the route leaves free, and to the least crossed one where there is none', () => {
    const along = (y: number) => [{ x: 100, y }, { x: 390, y }];
    expect(placeLabels([pin('a', 100, 100)], room, [], [along(80)]).get('a')).toBe('left');
    // A route that ends at the pin's tip does not touch the name beside its head.
    expect(placeLabels([pin('a', 100, 100)], room, [], [along(100)]).get('a')).toBe('right');
    const cross = [{ x: 10, y: 80 }, { x: 390, y: 80 }];
    const upright = [{ x: 100, y: 10 }, { x: 100, y: 290 }];
    expect(placeLabels([pin('a', 100, 100)], room, [], [cross, upright]).get('a')).toBe('bottom');
  });
  it('take the sides they are told to', () => {
    expect(placeLabels([{ ...pin('town', 100, 100), sides: ['top', 'bottom'], height: 28 }], room).get('town')).toBe('top');
    expect(placeLabels([{ ...pin('town', 100, 40), sides: ['top', 'bottom'], height: 28 }], room).get('town')).toBe('bottom');
  });
});

describe('names with details beside them', () => {
  const town = (key: string, x: number, y: number, forms = [230, 120, 70]): ShrinkingName => ({ key, at: { x, y }, box: { x: -7, y: -7, w: 14, h: 14 }, forms, height: 28, sides: ['top', 'bottom', 'right', 'left'] });
  const wide = { width: 800, height: 400 };
  const phone = { width: 340, height: 280 };
  it('say everything where there is room', () => {
    const got = fitNames([town('a', 200, 100), town('b', 500, 300)], wide);
    expect([...got].map(([key, { form, side }]) => [key, form, side])).toEqual([['a', 0, 'top'], ['b', 0, 'top']]);
    expect(got.get('a')!.rect).toEqual({ x: 85, y: 63, w: 230, h: 28 });
  });
  it('lose their details before another town loses its name', () => {
    const towns = [town('tokyo', 280, 90), town('kyoto', 205, 115), town('osaka', 180, 145), town('busan', 95, 130), town('seoul', 60, 70)];
    // In full, one after the other, not all of them fit.
    expect(placeLabels(towns.map((t) => ({ ...t, width: t.forms[0] })), phone).size).toBeLessThan(3);
    const got = fitNames(towns, phone);
    expect([...got.keys()].sort()).toEqual(['busan', 'kyoto', 'osaka', 'seoul', 'tokyo']);
    const rects = [...got.values()].map((x) => x.rect);
    rects.forEach((a, i) => rects.slice(i + 1).forEach((b) => expect(hits(a, b)).toBe(false)));
  });
  it('one that found no room chooses first the next time', () => {
    // The first takes the only place the second could have had.
    const got = fitNames([{ ...town('a', 100, 100, [60]), sides: ['right', 'left'] }, { ...town('b', 178, 60, [90]), sides: ['bottom'] }], { width: 260, height: 200 }, [{ x: 0, y: 0, w: 1, h: 1 }]);
    expect(got.size).toBe(2);
  });
  it('leave their details out for what is written between them', () => {
    const names = [town('a', 70, 100), town('b', 270, 100)];
    expect([...fitNames(names, phone).values()].map((x) => x.form)).toEqual([1, 1]);
    let seen: readonly { x: number; w: number }[] = [];
    const time = { x: 110, y: 0, w: 120, h: 200 };
    const got = fitNames(names, phone, [], (short) => { seen = short; return [time]; });
    expect(seen.map((r) => r.w)).toEqual([70, 70]);
    expect([...got.values()].map((x) => [x.form, hits(x.rect, time)])).toEqual([[2, false], [2, false]]);
  });
  it('are not written under what lies over the map', () => {
    const got = fitNames([town('a', 300, 30, [70])], phone, [{ x: 230, y: 0, w: 110, h: 46 }]);
    expect(got.get('a')?.rect.y ?? 99).toBeGreaterThan(38);
  });
});
