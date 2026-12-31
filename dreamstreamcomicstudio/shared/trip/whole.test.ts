import { describe, expect, it } from 'vitest';
import { sampleTripBoard } from './sample';
import type { TripBoardData } from './types';
import { wholeTrip } from './whole';

type Rec = Record<string, unknown>;
const broken = (cut: (b: Record<string, Rec & Rec[]>) => void): TripBoardData => {
  const b = JSON.parse(JSON.stringify(sampleTripBoard()));
  cut(b);
  return wholeTrip(b)!;
};

describe('a board that comes back damaged', () => {
  it('is the very same object when nothing is missing, so nothing is drawn again for it', () => {
    const b = sampleTripBoard();
    expect(wholeTrip(b)).toBe(b);
  });

  it('gives every missing list back empty, however deep it lies', () => {
    const b = broken((x) => {
      delete x.legs[0].options;
      delete x.days[0].items;
      delete x.climate[0].weeks;
      for (const k of ['pros', 'cons', 'links', 'src']) delete x.stays[0][k];
      delete (x.budget as Rec).missing;
      for (const k of ['assumed', 'mustDo', 'interests', 'diet', 'avoid']) delete (x.brief as Rec)[k];
      delete (x as Rec).news;
    });
    expect([b.legs[0].options, b.days[0].items, b.climate[0].weeks, b.budget!.missing, b.news]).toEqual([[], [], [], [], []]);
    expect(b.stays[0]).toMatchObject({ name: sampleTripBoard().stays[0].name, pros: [], cons: [], links: [], src: [] });
    expect(b.brief).toMatchObject({ assumed: [], mustDo: [], interests: [], diet: [], avoid: [] });
    // What was whole is still the same.
    expect(b.sights).toEqual(sampleTripBoard().sights);
  });

  it('leaves out what cannot be read, and never puts a figure or a name in its place', () => {
    const full = sampleTripBoard();
    const b = broken((x) => {
      delete x.stays[0].name;
      delete (x.sights[0].price as Rec | undefined)?.low;
      delete (x.legs[0].options as Rec[])[0].name;
      (x.legs[1].options as Rec[])[0].price = { low: 40, currency: 'EUR', per: 'person', src: [] };
      (x.legs[1].options as Rec[])[0].mode = 'balloon';
      x.food[0].price = { low: 40, currency: 'EUR', per: 'person', src: [] };
      x.events[0].from = 'soon';
      (x as Rec).phrase = { language: 'Portuguese' };
    });
    expect(b.stays).toHaveLength(full.stays.length - 1);
    expect(b.sights[0]).not.toHaveProperty('price');
    expect(b.legs[0].options.map((o) => o.name)).toEqual(full.legs[0].options.slice(1).map((o) => o.name));
    expect(b.legs[1].options).toHaveLength(full.legs[1].options.length - 1);
    // How a price is known is part of it.
    expect(b.food[0]).not.toHaveProperty('price');
    expect(b.events).toHaveLength(full.events.length - 1);
    expect(b).not.toHaveProperty('phrase');
  });

  it('is no board without a brief', () => {
    expect(wholeTrip({ v: 1 })).toBeNull();
    expect(wholeTrip({ v: 1, brief: null })).toBeNull();
  });
});
