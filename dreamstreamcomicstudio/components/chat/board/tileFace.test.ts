import { describe, expect, it, vi } from 'vitest';
import type { ChatArtifact } from '../../../apiTypes';
import { degrees, summarizeTile, usesFahrenheit } from '../../../shared/board/summarize';
import { DRONE_DESIGN_DEMO } from '../artifacts/design3d/demoDesign';
import { readerOf } from '../artifacts/weather/model';
import { changeBetween, faceOf, sinceWords } from './tileFace';
import { defaultSizeOf } from './tileSizes';

const quote = (price: number) => ({ type: 'stock_quote', data: { symbol: 'AAA', price, currency: 'USD', previousClose: 100 } }) as unknown as ChatArtifact;
const at = '2026-11-26T09:12:00.000Z';
const now = new Date('2026-11-26T10:00:00.000Z');

describe('what moved since the last look', () => {
  it('names the change of a price', () => {
    const change = changeBetween({ artifact: quote(100), asOf: at }, quote(101.2), now);
    expect(change?.text).toMatch(/^Up 1\.2% since /);
  });
  it('says nothing when the price stayed', () => {
    expect(changeBetween({ artifact: quote(100), asOf: at }, quote(100), now)).toBeNull();
  });
  it('has no face for a card it does not know', () => {
    expect(faceOf({ type: 'quiz', data: {} } as unknown as ChatArtifact)).toBeNull();
  });
  it('gives the weather in the units of the weather card, whoever reads it', () => {
    const weather = { type: 'weather', data: { location: 'Sample Bay', current: { tempC: -3, windKph: 30, code: 71, isDay: true, description: 'Snow' }, daily: [{ date: '2026-11-26', minC: -8, maxC: 0, code: 71 }, { date: '2026-11-27', minC: -1, maxC: 10, code: 3 }] } } as unknown as ChatArtifact;
    const seen = (language: string) => {
      vi.spyOn(navigator, 'language', 'get').mockReturnValue(language);
      const face = faceOf(weather)!;
      const card = readerOf(usesFahrenheit() ? 'F' : 'C');
      const said = summarizeTile({ tool: 'get_weather', args: {}, label: 'Weather' }, weather, new Date('2026-11-26T10:00:00'))!.headline;
      vi.restoreAllMocks();
      // The tile, the line in the brief and the card itself give one temperature.
      expect([face.value, said.split(',')[0]]).toEqual([card.temp(-3), card.temp(-3)]);
      return [face.value, face.caption, face.rows![0].value, face.rows![0].meta, card.wind(30)];
    };
    const metric = ['\u22123°', 'Snow, \u22128° to 0°', '10°', '\u22121°'];
    expect(seen('en-US')).toEqual(['27°', 'Snow, 18° to 32°', '50°', '30°', '19 mph']);
    expect(seen('en-GB')).toEqual([...metric, '19 mph']);
    expect(seen('en-IN')).toEqual([...metric, '30 km/h']);
    expect(seen('hi')).toEqual([...metric, '30 km/h']);
    // A language with a script in it, one without a region, and a place that reads Fahrenheit outside the States.
    expect(seen('es-Latn-US')[0]).toBe('27°');
    expect(seen('en')[0]).toBe('27°');
    expect(seen('en-BS')[0]).toBe('27°');
    expect(degrees(-0.4, false)).toBe('0°');
  });
  it('says how each thing in a recall check stands, and a silent list is "Not checked"', () => {
    const check = (product: string, o: Record<string, unknown> = {}) => ({ thing: { product, brand: 'Northbay' }, notices: [], checks: [{ source: 'cpsc', state: 'ok' }], ...o });
    const notice = { id: 'a', source: 'cpsc', title: 'Northbay Recalls Cribs', url: '', strength: 'exact', why: '' };
    const face = (answers: unknown[]) => faceOf({ type: 'recall_watch', data: { answers } } as unknown as ChatArtifact);
    expect(face([check('crib', { notices: [notice] }), check('kettle', { checks: [{ source: 'cpsc', state: 'missed' }] })])).toEqual({ rows: [{ label: 'Northbay crib', meta: 'Recalled' }, { label: 'Northbay kettle', meta: 'Not checked' }] });
    expect(face([check('crib', { notices: [{ ...notice, date: '2026-03-14' }, { ...notice, strength: 'similar' }] })])).toEqual({ rows: [{ label: 'Northbay Recalls Cribs', meta: '14 Mar 2026' }] });
    expect(face([check('kettle')])).toEqual({ rows: [{ label: 'Northbay kettle', meta: 'No match found' }] });
    expect(face([])).toBeNull();
  });
  it('gives a 3D design its parts, its size and its mass, like the card and like the line about it', () => {
    const tile = { tool: 'pinned_artifact', args: {}, label: 'Camera drone' };
    const box = { id: 'body', name: 'Body', kind: 'box', size: [100, 60, 20], material: 'aluminium' };
    const design = { type: 'design_3d', data: { title: 'Sample case', version: 2, parts: [box, { ...box, id: 'slot', name: 'Slot', size: [10, 60, 4], cut: 'body' }] } } as unknown as ChatArtifact;
    const face = faceOf(design)!;
    // The slot is cut out of the body: an opening, not a second part.
    expect(face).toEqual({ value: '1 part', caption: expect.stringMatching(/^100 × 60 × 20 mm, about \d+ g$/) });
    expect(summarizeTile(tile, design, now)).toEqual({ headline: `1 part, ${face.caption}`, subject: 'Sample case', state: 'ok', urgency: 0 });
    const drone = { type: 'design_3d', data: DRONE_DESIGN_DEMO } as unknown as ChatArtifact;
    expect(faceOf(drone)!.value).toBe(`${DRONE_DESIGN_DEMO.parts.length} parts`);
    // A design with nothing to draw says no figure, and the tile falls back to its name.
    const empty = { type: 'design_3d', data: { title: 'Nothing yet', parts: [] } } as unknown as ChatArtifact;
    expect(faceOf(empty)).toBeNull();
    expect(summarizeTile(tile, empty, now).headline).toBe('Camera drone');
    // Pinned from a chat it takes the room every pinned card takes: the whole card, not its small view.
    expect(defaultSizeOf(tile)).toBe('l');
  });
  it('gives a home question its one figure, moved by what was set on the card', () => {
    window.localStorage.clear();
    const figures = { price: 400_000, depositPct: 20, rate: 0, years: 20, taxPct: 1, insurance: 1_800, upkeepPct: 1, dues: 0, buyPct: 3, sellPct: 6, loanCoverPct: 0, rent: 200, rentGrowth: 0, priceGrowth: 0, earn: 5, costGrowth: 0, extra: 0, stay: 8 };
    const face = (asks: string) => faceOf({ type: 'rent_or_buy', data: { id: 'tile-home', asks, currency: 'USD', figures, monthly: 100, cash: 0, from: {} } } as unknown as ChatArtifact);
    expect(face('compare')).toEqual({ value: 'Renting', caption: 'costs less for 30 years' });
    expect(face('loan')).toEqual({ value: '$1,333', caption: 'a month on the loan' });
    expect(face('afford')).toEqual({ value: 'No home', caption: 'reached with $100 a month' });
    window.localStorage.setItem('ds.homes.v1', JSON.stringify({ '|tile-home@': { at: 1, owner: 'device', value: { own: { price: 200_000 }, kept: [] } } }));
    expect(face('loan')).toMatchObject({ value: '$667' });
    window.localStorage.clear();
    // Outside the United States a guessed loan rate leads to no year: the tile says at which rate the answer turns.
    const abroad = (from: Record<string, unknown>) => faceOf({ type: 'rent_or_buy', data: { id: 'tile-abroad', asks: 'compare', currency: 'GBP', country: 'GB', figures: { ...figures, rent: 1_900, rate: 5, years: 25, rentGrowth: 3, priceGrowth: 3 }, monthly: 100, cash: 0, from } } as unknown as ChatArtifact);
    expect(abroad({ rate: { from: 'guess' } })).toEqual({ value: expect.stringMatching(/^\d+(\.\d)?%$/), caption: 'loan rate up to which buying costs less' });
    expect(abroad({ rate: { from: 'person' } })).toMatchObject({ value: expect.stringMatching(/^Year \d+$/) });
  });
  it('gives each game its price and says how it stands', () => {
    const game = (title: string, price: number, lowest?: number) => ({ id: title, title, stores: [{ store: 'Sample Store', price, full: 40, url: 'https://x.example' }], ...(lowest ? { lowest: { price: lowest } } : {}) });
    const face = (games: unknown[]) => faceOf({ type: 'game_deals', data: { id: 'tile-games', asks: 'games', games, state: 'read', checkedAt: '' } } as unknown as ChatArtifact);
    expect(face([game('Emberfall', 10, 10), { id: 'x', title: 'Not sold', stores: [] }])?.rows).toEqual([
      { label: 'Emberfall', value: '$10.00', meta: expect.stringMatching(/lowest/i) },
      { label: 'Not sold', meta: expect.any(String) }
    ]);
    // Without its name a store may be one that has closed, so its price is called nothing.
    const nameless = { ...game('Emberfall', 10, 10), stores: [{ price: 10, full: 40, url: 'https://x.example' }] };
    expect(face([nameless])?.rows).toEqual([{ label: 'Emberfall', value: '$10.00', meta: 'Store not named' }]);
    expect(face([])).toBeNull();
  });
  it('gives each car its official fuel use and its recalls, and never a cost', () => {
    const car = (model: string, o: Record<string, unknown> = {}) => ({ id: model, make: 'Aurelo', model, year: 2024, years: [], checks: [{ source: 'recalls', state: 'ok' }], recalls: [], ...o });
    const face = (cars: unknown[]) => faceOf({ type: 'car_chooser', data: { id: 'c', cars, driving: {}, prices: { fuel: { regular: 3 } }, checkedAt: '' } } as unknown as ChatArtifact);
    expect(face([car('Pilgrim', { use: { id: '1', version: 'v', url: '', fuel: 'regular', mpg: { city: 27, highway: 34, combined: 30 } } }), car('Linden', { checks: [{ source: 'recalls', state: 'missed' }] })])).toEqual({
      rows: [{ label: 'Pilgrim', value: '30 mpg', meta: 'No recalls listed' }, { label: 'Linden', meta: 'Recalls not checked' }]
    });
    expect(face([])).toBeNull();
  });
  it('says where medicine labels name each other, and an unread one is "Not checked"', () => {
    const m = (name: string, labels = true) => ({ asked: name, name, state: labels ? 'found' : 'missed', labels: labels ? [{ id: name, ingredients: [name], groups: [], url: '', parts: [] }] : [] });
    const face = (data: Record<string, unknown>) => faceOf({ type: 'medicine_leaflet', data } as unknown as ChatArtifact);
    const rows = (face({ medicines: [m('Zolprin'), m('Corvanta'), m('Mirelle')], pairs: [{ a: 0, b: 2, shared: [], mentions: [] }, { a: 0, b: 1, shared: ['zolprofen'], mentions: [] }] }) as { rows: { label: string; meta?: string }[] }).rows;
    expect(rows).toEqual([{ label: 'Zolprin, Corvanta', meta: 'Same ingredient' }, { label: 'Zolprin, Mirelle', meta: 'Not mentioned' }]);
    expect(face({ medicines: [m('Zolprin', false)], pairs: [] })).toEqual({ rows: [{ label: 'Zolprin', meta: 'Not checked' }] });
    expect(face({ medicines: [], pairs: [], mine: true })).toBeNull();
  });
  it('counts the separate sources on each side of a claim, and never a withdrawn paper', () => {
    const f = (id: string, side: string, o: Record<string, unknown> = {}) => ({ id, side, quote: 'q', url: `https://${id}.example`, title: id, site: `${id}.example`, readAt: '', kind: 'news', ...o });
    const face = (findings: unknown[]) => faceOf({ type: 'evidence_board', data: { id: 'e', claim: 'c', about: 'event', findings, pages: [], checks: {} } } as unknown as ChatArtifact);
    expect(face([f('a', 'for'), f('b', 'for', { kind: 'official' }), f('c', 'against', { notice: { kind: 'retracted', url: '' } }), f('d', 'against')])).toEqual({
      rows: [{ label: 'For', value: '2', meta: 'Strongest: official body' }, { label: 'Against', value: '1', meta: 'Strongest: news report' }]
    });
    expect(face([])).toBeNull();
  });
  it('says how long a recipe takes, or which one misses the least', () => {
    const r = (title: string, items: string[], o: Record<string, unknown> = {}) => ({ id: title, title, from: 'page', ingredients: items.map((item) => ({ item, raw: item })), steps: [], ...o });
    const face = (data: Record<string, unknown>) => faceOf({ type: 'cook_along', data: { id: 'c', title: 'Cook', ...data } } as unknown as ChatArtifact);
    expect(face({ recipe: r('Soup', ['leeks'], { minutes: 40, servings: 4 }) })).toEqual({ value: '40 min', caption: 'Serves 4' });
    expect(face({ recipe: r('Soup', ['leeks', 'butter']) })).toEqual({ rows: [{ label: 'leeks' }, { label: 'butter' }] });
    expect(face({ have: ['eggs'], ideas: [r('Pie', ['eggs', 'flour']), r('Omelette', ['eggs', 'salt'])] })).toEqual({ rows: [{ label: 'Omelette', meta: 'Nothing missing' }, { label: 'Pie', meta: '1 missing' }] });
    expect(face({})).toBeNull();
  });
  it('names products in the order that fits, with a price only while it may be shown', () => {
    const product = (id: string, price: number) => ({ id, name: `Sample ${id}`, ids: [`gid://shopify/p/${id}`], offers: [{ id: `o-${id}`, seller: 'Example Shop', url: 'https://shop.example/', price, currency: 'USD', condition: 'new' }], specs: [], liked: [], disliked: [], pages: [] });
    const face = (minutes: number) => faceOf({ type: 'product_finder', data: { id: 'tile', currency: 'USD', needs: [], products: [product('A', 90), product('B', 60)], prices: { state: 'read', readAt: new Date(Date.now() - minutes * 60_000).toISOString() } } } as unknown as ChatArtifact);
    expect(face(1)).toEqual({ rows: [{ label: 'Sample B', value: '$60' }, { label: 'Sample A', value: '$90' }] });
    expect(JSON.stringify(face(11))).not.toContain('$');
  });
  it('says when a price is from, and marks it live only while it is', () => {
    const face = (stamp: Record<string, unknown>) => faceOf({ type: 'stock_quote', data: { symbol: 'AAA', price: 100, currency: 'USD', marketState: 'open', stamp: { source: 'Sample exchange', ...stamp } } } as unknown as ChatArtifact);
    const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();
    expect(face({ at: minutesAgo(1), timing: 'live' })).toMatchObject({ live: 'Market open', caption: expect.stringMatching(/^Live, /) });
    expect(face({ at: minutesAgo(30), timing: 'live' })).not.toHaveProperty('live');
    const late = face({ at: minutesAgo(15), timing: 'delayed', delayMin: 15 });
    expect(late).not.toHaveProperty('live');
    expect(late).toMatchObject({ caption: expect.stringMatching(/^Delayed 15 min, /) });
  });
  it('gives the day for a reading that is not from today', () => {
    expect(sinceWords('2026-11-20T09:12:00.000Z', now)).not.toBe(sinceWords(at, now));
  });
});
