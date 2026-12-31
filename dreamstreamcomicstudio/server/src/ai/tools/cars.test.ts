// @vitest-environment node
// The car chooser: each agency read in the shape it documents, every way it can fail told apart from "none", and a VIN
// that leaves no trace. The owners' reports and the numbers here are made up.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CarChooserArtifact } from '../../../../apiTypes.js';
import { __resetProviderUsage, getConfiguredProviderBudget, providerForUrl } from '../../lib/providerUsage.js';
import { __resetCarSources, readCrash, readDecoded, readFuelPrices, readMenu, readReports, readStatePower, readTested, readVehicle, readVin, safetyMatches, stateOf } from './carSources.js';
import { makeCarTool, takeVin, yearsAround } from './cars.js';
import { __resetRecallSources } from './recallSources.js';

const NOW = new Date('2026-12-30T12:00:00Z');
/** A made-up VIN that passes the check of its ninth character. */
const VIN = '1M8GDM9AXKP042788';

const vehicle = (over: Record<string, unknown> = {}) => ({ id: '43401', model: 'CR-V AWD', trany: 'Automatic (AV-S7)', cylinders: '4', displ: '1.5', city08: '27', highway08: '32', comb08: '29', city08U: '27.1234', highway08U: '0.0', comb08U: '29.0', cityE: '0.0', fuelType: 'Regular', fuelType1: 'Regular Gasoline', fuelType2: '', range: '0', VClass: 'Small Sport Utility Vehicle 4WD', ...over });

describe('FuelEconomy.gov', () => {
  it('reads a menu, also when its one entry is not in a list', () => {
    expect(readMenu({ menuItem: [{ text: 'A', value: '1' }, { text: 'B', value: '2' }] })).toHaveLength(2);
    expect(readMenu({ menuItem: { text: 'Auto, 4 cyl', value: '43401' } })).toEqual([{ text: 'Auto, 4 cyl', value: '43401' }]);
    expect([readMenu(null), readMenu({}), readMenu({ menuItem: null }), readMenu('x')]).toEqual([[], [], [], []]);
  });
  it('reads a gas car, with decimals where it has them', () => {
    expect(readVehicle(vehicle(), 'Auto (AV-S7), 4 cyl, 1.5 L, Turbo')).toMatchObject({ id: '43401', version: 'CR-V AWD, Auto (AV-S7), 4 cyl, 1.5 L, Turbo', fuel: 'regular', mpg: { city: 27.1234, highway: 32, combined: 29 }, size: 'Small Sport Utility Vehicle 4WD' });
    expect(readVehicle(vehicle())!.version).toBe('CR-V AWD, Auto (AV-S7), 4 cyl, 1.5 L');
    expect(readVehicle(vehicle())!.kwh).toBeUndefined();
  });
  it('reads an electric car in kWh, and works them out from MPGe by its definition when they are missing', () => {
    const ev = { id: '1', model: 'Model Y', city08: '127', highway08: '117', comb08: '122', cityE: '26.5', highwayE: '28.8', combE: '27.6', fuelType: 'Electricity', fuelType1: 'Electricity', range: '330' };
    expect(readVehicle(ev)).toMatchObject({ kwh: { city: 26.5, highway: 28.8, combined: 27.6 }, range: 330 });
    expect(readVehicle(ev)!.mpg).toBeUndefined();
    expect(readVehicle({ ...ev, cityE: '0', highwayE: '0', combE: '0' })!.kwh!.combined).toBeCloseTo(27.63, 2);
  });
  it('reads a plug-in hybrid as both', () => {
    const plug = readVehicle(vehicle({ fuelType: 'Regular Gas and Electricity', fuelType2: 'Electricity', cityA08: '100', highwayA08: '90', combA08: '94', cityE: '33', highwayE: '38', combE: '36', combinedUF: '0.69', rangeA: '42' }))!;
    expect(plug).toMatchObject({ fuel: 'regular', electricShare: 0.69, electricMiles: 42, kwh: { combined: 36 }, mpg: { combined: 29 } });
  });
  it('knows a plug-in hybrid that burns gas on its electric miles', () => {
    const blended = vehicle({ fuelType: 'Regular Gas and Electricity', fuelType2: 'Electricity', cityA08: '95', combA08: '95', combE: '29', combinedUF: '0.29', rangeA: '11', phevBlended: 'true', cityCD: '0.2', highwayCD: '0.3', combinedCD: '0.2452' });
    expect(readVehicle(blended)).toMatchObject({ mixes: true, electricGas: { city: 0.2, highway: 0.3, combined: 0.2452 } });
    expect(readVehicle({ ...blended as object, cityCD: '0.0', highwayCD: '0.0', combinedCD: '0.0' })).toMatchObject({ mixes: true });
    const pure = readVehicle({ ...blended as object, phevBlended: 'false', cityCD: '0.0', highwayCD: '0.0', combinedCD: '0.0' })!;
    expect([pure.mixes, pure.electricGas]).toEqual([undefined, undefined]);
  });
  it('takes a flex-fuel car as a gas car, and nothing for something else', () => {
    expect(readVehicle(vehicle({ fuelType: 'Gasoline or E85', fuelType2: 'E85', cityA08: '20', combA08: '22' }))).toMatchObject({ fuel: 'regular', mpg: { combined: 29 } });
    expect(readVehicle(vehicle({ fuelType: 'Gasoline or E85', fuelType2: 'E85' }))!.kwh).toBeUndefined();
    expect([readVehicle(null), readVehicle({ error: 'x' }), readVehicle([])]).toEqual([null, null, null]);
    expect(readVehicle(vehicle({ comb08: '0', comb08U: '0' }))!.mpg).toBeUndefined();
  });
  it('reads the prices, and leaves out one no pump has', () => {
    expect(readFuelPrices({ regular: '3.12', premium: '3.98', diesel: '0.00', electric: '0.17', e85: '299' })).toEqual({ fuel: { regular: 3.12, premium: 3.98 }, power: 0.17 });
    expect(readFuelPrices(null)).toEqual({ fuel: {} });
  });
});

describe('the EIA', () => {
  it('reads the latest month, in dollars', () => {
    expect(readStatePower({ response: { data: [{ period: '2026-08', price: '15.1' }, { period: '2026-09', price: 15.42 }, { period: '2026-10', price: null }] } })).toEqual({ price: 0.1542, month: '2026-09' });
    expect([readStatePower({}), readStatePower({ response: { data: [] } })]).toEqual([null, null]);
  });
  it('knows a state by name and by code', () => expect([stateOf('Colorado'), stateOf('co'), stateOf('US-CO'), stateOf('Bavaria'), stateOf(undefined)]).toEqual(['CO', 'CO', 'CO', undefined, undefined]));
});

describe('NHTSA', () => {
  const TESTED = { Count: 1, Results: [{ VehicleId: 15135, VehicleDescription: '2021 Honda CR-V SUV AWD', OverallRating: '5', OverallFrontCrashRating: '4', FrontCrashDriversideRating: '5', SidePoleCrashRating: 'Not Rated', RolloverRating: '4', RolloverPossibility: 0.164, NHTSAForwardCollisionWarning: 'Standard', NHTSALaneDepartureWarning: 'No', InvestigationCount: 0, VehiclePicture: 'http://www.nhtsa.gov/x.jpg' }] };
  it('reads a crash test, and "Not Rated" is no stars at all', () => {
    const c = readCrash(TESTED)!;
    expect(c).toMatchObject({ overall: 5, front: 4, rollover: 4, rolloverRisk: 16.4, photo: 'https://www.nhtsa.gov/x.jpg', seats: [{ label: 'Front crash, driver', stars: 5 }], aids: [{ label: 'Forward collision warning', fit: 'standard' }] });
    expect([c.side, c.investigations]).toEqual([undefined, undefined]);
    expect(readCrash({ Results: [{ ...TESTED.Results[0], RolloverPossibility: 16.4, VehiclePicture: 'https://elsewhere.example/x.jpg' }] })).toMatchObject({ rolloverRisk: 16.4 });
    expect(readCrash({ Results: [{ ...TESTED.Results[0], VehiclePicture: 'https://nhtsa.gov.elsewhere.example/x.jpg' }] })!.photo).toBeUndefined();
    expect([readCrash({ Results: [] }), readCrash(null)]).toEqual([null, null]);
  });
  it('reads what was tested', () => expect(readTested({ Results: [{ VehicleId: 1, VehicleDescription: 'A' }, { VehicleId: 0, Model: 'x' }] })).toEqual([{ id: '1', name: 'A' }]));
  it('keeps the hybrid apart', () => {
    const known = ['CR-V', 'CR-V HYBRID', 'ACCORD'];
    expect(safetyMatches({ make: 'Honda', model: 'CR-V' }, known)).toEqual(['CR-V']);
    expect(safetyMatches({ make: 'Honda', model: 'CR-V', version: 'hybrid AWD' }, known)).toEqual(['CR-V HYBRID']);
    expect(safetyMatches({ make: 'Honda', model: 'Accord', version: 'hybrid' }, known)).toEqual(['ACCORD']);
  });

  const report = (id: number, components: string, more: Record<string, unknown> = {}) => ({ odiNumber: id, components, summary: `The example part made a noise at low speed and the dealer replaced it, report ${id}.`, crash: false, fire: false, numberOfInjuries: 0, dateComplaintFiled: `0${(id % 8) + 1}/15/2022`, vin: '1HGCM82633A', ...more });
  it('adds up owners’ reports by part, and keeps a few to read', () => {
    const y = readReports(2021, JSON.stringify({ count: 3, results: [report(1, 'ENGINE'), report(2, 'ENGINE,SERVICE BRAKES, HYDRAULIC', { crash: 'Yes', numberOfInjuries: 2 }), report(3, 'STEERING', { fire: true }), report(3, 'STEERING')] }), false)!;
    expect(y).toMatchObject({ year: 2021, state: 'ok', total: 3, parts: { engine: 2, brakes: 1, steering: 1 }, crashes: 1, fires: 1, hurt: 2 });
    expect(y.reports.map((r) => r.id).sort()).toEqual(['1', '2', '3']);
    expect(y.reports[0].url).toMatch(/^https:\/\/www\.nhtsa\.gov\/\?nhtsaId=\d$/);
    expect(JSON.stringify(y)).not.toContain('1HGCM');
  });
  it('is not kept busy by a very long report', () => {
    const from = Date.now();
    const [r] = readReports(2020, JSON.stringify({ results: [report(1, 'ENGINE', { summary: 'A'.repeat(100_000) })] }), false)!.reports;
    expect(r.text.length).toBeLessThan(500);
    expect(Date.now() - from).toBeLessThan(1_000);
  });
  it('takes out what could lead to a person, and calms capitals', () => {
    const text = `THE EXAMPLE ENGINE STOPPED ON THE ROAD. CALL ME AT 303-555-0100 OR me@example.com. MY VIN IS ${VIN}. INFORMATION REDACTED PURSUANT TO THE FREEDOM OF INFORMATION ACT (FOIA), 5 U.S.C. 552(B)(6).`;
    const [r] = readReports(2020, JSON.stringify({ results: [report(1, 'ENGINE', { summary: text })] }), false)!.reports;
    expect(r.text).toMatch(/^The example engine stopped on the road\./);
    expect(r.text).not.toMatch(/555|example\.com|1m8gdm/i);
  });
  it('says "at least" of a list that was cut, and still knows how many there are', () => {
    const whole = JSON.stringify({ count: 900, message: 'ok', results: [report(1, 'ENGINE'), report(2, 'ENGINE')] });
    expect(readReports(2020, whole.slice(0, -8), true)).toMatchObject({ state: 'part', total: 900, parts: { engine: 1 } });
    expect(readReports(2020, '<html>', false)).toBeNull();
    expect(readReports(2020, '{"count":0,"results":[]}', false)).toMatchObject({ state: 'ok', total: 0, reports: [] });
  });
});

describe('a VIN', () => {
  it('is cut to the part that names no single car', () => {
    expect(readVin(VIN)).toEqual({ ok: true, front: '1M8GDM9AXKP' });
    expect(readVin(' 1m8gdm9axkp-042788 ')).toEqual({ ok: true, front: '1M8GDM9AXKP' });
    expect(readVin('1M8GDM9AXKP')).toEqual({ ok: true, front: '1M8GDM9AXKP' });
  });
  it('is not looked up with a typing mistake', () => {
    expect(readVin('1M8GDM9A1KP042788')).toMatchObject({ ok: false, why: expect.stringContaining('wrong') });
    expect(readVin('1M8GDM9AXKPO42788')).toMatchObject({ ok: false, why: expect.stringContaining('letters') });
    expect(readVin('1M8')).toMatchObject({ ok: false });
    // The check is a North American one.
    expect(readVin('WVWZZZ1JZXW000001')).toMatchObject({ ok: true });
  });
  it('is taken out of the arguments wherever it was put', () => {
    // One with a mistake in it is a person's own number as well.
    for (const wrong of [VIN.slice(0, 16), `${VIN}7`, '1M8GD M9AX KP042788', `VIN ${VIN}`, `${VIN.slice(0, 11)}-${VIN.slice(11)}`]) {
      const args = { cars: [`check ${wrong} please`] as unknown[] };
      expect(takeVin(args), wrong).toBeDefined();
      expect(JSON.stringify(args).replace(/[\s-]/g, ''), wrong).not.toMatch(/M9AX|042788/);
    }
    for (const args of [{ vin: VIN }, { cars: [{ model: VIN }] }, { cars: [{ model: 'CR-V', vin: VIN }] }, { cars: `check ${VIN.toLowerCase()} please` }] as Record<string, unknown>[]) {
      expect(takeVin(args)?.toUpperCase()).toBe(VIN);
      expect(JSON.stringify(args).toUpperCase()).not.toContain(VIN);
    }
    const plain = { cars: [{ model: 'CR-V', year: 2021 }] };
    expect(takeVin(plain)).toBeUndefined();
    expect(plain).toEqual({ cars: [{ model: 'CR-V', year: 2021 }] });
  });
  it('decodes to a car and what is known of its version', () => {
    expect(readDecoded({ Results: [{ Make: 'HONDA', Model: 'CR-V', ModelYear: '2021', DriveType: 'AWD/All-Wheel Drive', ElectrificationLevel: 'Strong HEV (Hybrid Electric Vehicle)', DisplacementL: '2.0', Trim: 'EX' }] })).toEqual({ make: 'HONDA', model: 'CR-V', year: 2021, version: 'hybrid AWD 2.0L EX' });
    expect([readDecoded({ Results: [{ Make: 'HONDA', Model: '' }] }), readDecoded(null)]).toEqual([null, null]);
  });
});

it('compares the years around the one that was asked about', () => {
  expect(yearsAround(2018, 2, false, NOW)).toEqual([2015, 2016, 2017, 2018, 2019, 2020, 2021]);
  expect(yearsAround(2026, 4, false, NOW)).toEqual([2023, 2024, 2025, 2026, 2027]);
  expect(yearsAround(2018, 1, true, NOW)).toHaveLength(13);
  expect(yearsAround(1996, 1, false, NOW)[0]).toBe(1995);
});

// ------------------------------------------------------------------ the tool ---

type Answer = { status?: number; body?: unknown } | 'down' | 'hang';
/** Every agency, answering as documented, unless a test says otherwise for the addresses that hold a word. */
const agencies = (odd: Record<string, Answer> = {}) => {
  const calls: { url: string; body: string }[] = [];
  const say = (body: unknown, status = 200) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const usual = (url: URL): unknown => {
    const p = url.pathname;
    const q = url.searchParams;
    if (p.endsWith('/fuelprices')) return { regular: '3.00', midgrade: '3.40', premium: '3.80', diesel: '3.90', electric: '0.16' };
    if (p.endsWith('/menu/model')) return { menuItem: (q.get('make') === 'Honda' ? ['Accord', 'CR-V AWD', 'CR-V FWD', 'CR-V Hybrid AWD'] : ['Camry', 'RAV4', 'RAV4 Hybrid AWD', 'RAV4 Prime 4WD']).map((m) => ({ text: m, value: m })) };
    if (p.endsWith('/menu/options')) return { menuItem: { text: 'Auto, 4 cyl', value: /Hybrid/.test(q.get('model') ?? '') ? '2' : '1' } };
    if (/\/vehicle\/\d+$/.test(p)) return p.endsWith('/2') ? vehicle({ id: '2', city08: '41', highway08: '38', comb08: '40', city08U: '0', comb08U: '0' }) : vehicle({ id: '1' });
    if (/\/SafetyRatings\/modelyear\/\d+\/make\/[^/]+$/.test(p)) return { Results: ['CR-V', 'RAV4', 'RAV4 HYBRID'].map((Model) => ({ Model, VehicleId: 0 })) };
    if (/\/SafetyRatings\/modelyear\/.*\/model\//.test(p)) return { Results: [{ VehicleId: 11, VehicleDescription: 'Example SUV AWD' }, { VehicleId: 12, VehicleDescription: 'Example SUV FWD' }] };
    if (/\/SafetyRatings\/VehicleId\//.test(p)) return { Results: [{ VehicleId: 12, VehicleDescription: 'Example SUV FWD', OverallRating: '5' }] };
    if (p.endsWith('/products/vehicle/models')) return { results: ['CR-V', 'RAV4', 'RAV4 HYBRID'].map((model) => ({ model })) };
    if (p.endsWith('/recalls/recallsByVehicle')) return { results: [{ NHTSACampaignNumber: '21V000000', Component: 'FUEL SYSTEM, GASOLINE', ReportReceivedDate: '27/04/2021', Summary: 'Example.', Consequence: 'It can stall.', Remedy: 'Free repair.' }] };
    if (p.endsWith('/complaints/complaintsByVehicle')) return { count: 1, results: [{ odiNumber: 7, components: 'ENGINE', summary: 'The example engine made a noise at low speed and was replaced.', dateComplaintFiled: '02/20/2022' }] };
    if (/DecodeVINValuesBatch/.test(p)) return { Results: [{ Make: 'HONDA', Model: 'CR-V', ModelYear: '2021' }] };
    return undefined;
  };
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({ url, body: String(init?.body ?? '') });
    const hit = Object.entries(odd).find(([word]) => url.includes(word))?.[1];
    if (hit === 'down') throw new TypeError('fetch failed');
    if (hit === 'hang') return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)));
    if (hit) return say(hit.body ?? {}, hit.status);
    const body = usual(new URL(url));
    return body === undefined ? say({}, 404) : say(body);
  }));
  return calls;
};
const run = async (args: Record<string, unknown>, ctx = { location: { country: 'US' } }) => {
  const out = await makeCarTool(ctx).execute(args);
  return { out, args, data: out.artifacts?.[0]?.data as CarChooserArtifact | undefined };
};
const TWO = { cars: [{ make: 'Honda', model: 'CR-V', year: 2021 }, { make: 'Toyota', model: 'RAV4', year: 2021, version: 'hybrid' }] };

describe('compare_cars', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    __resetCarSources();
    __resetRecallSources();
    __resetProviderUsage();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('puts every agency’s figures on one card', async () => {
    const calls = agencies();
    const { out, data } = await run(structuredClone(TWO));
    expect(data!.cars.map((c) => c.id)).toEqual(['honda-crv-2021', 'toyota-rav4-2021-hybrid']);
    const [crv, rav] = data!.cars;
    expect(crv).toMatchObject({ use: { id: '1', fuel: 'regular' }, crash: { overall: 5 }, recalls: [{ number: '21V000000' }], countedAs: ['CR-V'] });
    // The hybrid was asked for, so it is the hybrid that is shown, at both agencies.
    expect(rav).toMatchObject({ use: { id: '2' }, countedAs: ['RAV4 Hybrid'] });
    expect(rav.use!.version).toContain('RAV4 Hybrid AWD');
    expect(crv.years).toHaveLength(7);
    expect(crv.checks.map((c) => c.state)).toEqual(['ok', 'ok', 'ok', 'ok']);
    expect(data!.prices).toMatchObject({ fuel: { regular: 3 }, power: 0.16, fuelFrom: { place: 'US average' } });
    expect(out.content).toContain('a year at 15,000 miles a year, 55% in town');
    expect(out.content).toMatch(/no car prices/i);
    expect(out.citations![0].url).toContain('fueleconomy.gov');
    // Every address goes to an agency with a budget of its own.
    for (const { url } of calls) expect(getConfiguredProviderBudget(providerForUrl(url)), url).not.toBeNull();
    expect(calls.length).toBeLessThan(50);
  });

  it('asks nobody twice', async () => {
    const calls = agencies();
    await run(structuredClone(TWO));
    const first = calls.length;
    await run(structuredClone(TWO));
    expect(calls).toHaveLength(first);
  });

  it('keeps a VIN out of the card, the answer, the arguments and every address', async () => {
    const calls = agencies();
    const { out, args, data } = await run({ vin: VIN });
    expect(data!.cars[0]).toMatchObject({ make: 'Honda', model: 'CR-V', year: 2021, fromVin: true });
    const front = VIN.slice(0, 11);
    for (const text of [JSON.stringify(out), JSON.stringify(args), ...calls.map((c) => c.url)]) expect(text).not.toContain(front);
    const sent = calls.filter((c) => c.body);
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe('https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVINValuesBatch/');
    // Only the part that says what the car is ever leaves.
    expect(sent[0].body).toContain(front);
    expect(sent[0].body).not.toContain(VIN.slice(0, 12));
    // What a refresh of the card sends again.
    expect(args).toEqual({ cars: [{ make: 'Honda', model: 'CR-V', year: 2021, from_vin: true }] });
  });
  it('holds no VIN when the decoder fails either', async () => {
    agencies({ DecodeVIN: 'down' });
    const { out, args } = await run({ vin: VIN });
    expect(out).toMatchObject({ failure: 'input', content: expect.stringContaining('did not answer') });
    expect(JSON.stringify([out, args])).not.toContain(VIN.slice(0, 11));
    const wrong = await run({ vin: '1M8GDM9A1KP042788' });
    expect(wrong.out.content).toContain('One character of that VIN is wrong');
    expect(JSON.stringify(wrong.args)).not.toContain('1M8GDM9A1');
  });

  it('says what is wrong with a VIN that is too short, and sends and keeps nothing of it', async () => {
    const calls = agencies();
    const { out, args } = await run({ cars: [`VIN ${VIN.slice(0, 16)}`] });
    expect(out).toMatchObject({ failure: 'input', content: expect.stringContaining('this one has 16') });
    expect(calls).toEqual([]);
    expect(JSON.stringify([out, args])).not.toContain(VIN.slice(0, 6));
  });

  describe('a pickup with a name for each cab', () => {
    const CABS = ['F-150 REGULAR CAB', 'F-150 SUPER CAB', 'F-150 SUPERCREW'];
    const f150: Record<string, Answer> = {
      '/SafetyRatings/modelyear/2021/make/FORD/model/F-150%20REGULAR%20CAB': { body: { Results: [{ VehicleId: 21, VehicleDescription: '2021 Ford F-150 REGULAR CAB PU/RC RWD' }] } },
      '/SafetyRatings/modelyear/2021/make/FORD/model/': { body: { Results: [{ VehicleId: 22, VehicleDescription: '2021 Ford F-150 PU/CC 4WD' }] } },
      '/SafetyRatings/modelyear/2021/make/FORD': { body: { Results: CABS.map((Model) => ({ Model })) } },
      '/SafetyRatings/VehicleId/21': { body: { Results: [{ VehicleId: 21, VehicleDescription: '2021 Ford F-150 REGULAR CAB PU/RC RWD', OverallRating: '4' }] } },
      '/SafetyRatings/VehicleId/22': { body: { Results: [{ VehicleId: 22, VehicleDescription: '2021 Ford F-150 PU/CC 4WD', OverallRating: '5' }] } },
      '/products/vehicle/models': { body: { results: CABS.map((model) => ({ model })) } },
      'recallsByVehicle?make=Ford&model=F-150%20REGULAR%20CAB': { body: { results: [{ NHTSACampaignNumber: '21V000077', Component: 'STEERING', ReportReceivedDate: '27/04/2021', Summary: 'Example.' }] } },
      recallsByVehicle: { body: { results: [] } }
    };
    it('shows the stars of the cab that was asked for', async () => {
      agencies(f150);
      const { data } = await run({ cars: [{ make: 'Ford', model: 'F-150', year: 2021, version: 'Super Crew' }] });
      expect(data!.cars[0].crash).toMatchObject({ id: '22', overall: 5 });
      expect(data!.cars[0].crash!.testedAs).toBeUndefined();
    });
    it('says whose stars they are when nobody said which cab, or that one was not tested', async () => {
      agencies(f150);
      const { data, out } = await run({ cars: [{ make: 'Ford', model: 'F-150', year: 2021 }] });
      expect(data!.cars[0].crash).toMatchObject({ overall: 5, testedAs: 'crew cab' });
      expect(out.content).toContain('5 of 5 stars for the crew cab');
      const { data: ext } = await run({ cars: [{ make: 'Ford', model: 'F-150', year: 2021, version: 'double cab' }] });
      expect(ext!.cars[0].crash!.testedAs).toBeDefined();
    });
    it('finds a recall under any of its names', async () => {
      agencies(f150);
      const { data } = await run({ cars: [{ make: 'Ford', model: 'F-150', year: 2021 }] });
      expect(data!.cars[0].recalls).toMatchObject([{ number: '21V000077' }]);
      expect(data!.cars[0].checks.find((c) => c.source === 'recalls')!.state).toBe('ok');
    });
    it('does not say "none" when one of its names could not be read', async () => {
      agencies({ ...f150, 'recallsByVehicle?make=Ford&model=F-150%20REGULAR%20CAB': 'down' });
      const { data, out } = await run({ cars: [{ make: 'Ford', model: 'F-150', year: 2021 }] });
      expect(data!.cars[0].checks.find((c) => c.source === 'recalls')!.state).toBe('part');
      expect(out.content).toContain('Recalls: only checked in part');
    });
    it('counts owner reports as "at least" when some of its names were not read', async () => {
      const calls = agencies(f150);
      const { data } = await run({ cars: [{ make: 'Ford', model: 'F-150', year: 2021, version: 'SuperCrew' }] });
      expect(data!.cars[0].countedAs![0]).toMatch(/supercrew/i);
      expect(data!.cars[0].years.find((y) => y.year === 2021)!.state).toBe('part');
      expect(calls.length).toBeLessThan(50);
    });
  });
  it('says when the average prices were read', async () => {
    agencies();
    const { data } = await run(structuredClone(TWO));
    expect(data!.prices.fuelFrom).toMatchObject({ place: 'US average', read: NOW.toISOString() });
  });

  it('names the agency that did not answer, and never says none', async () => {
    agencies({ '/recalls/': 'down', '/SafetyRatings/': { status: 503 } });
    const { out, data } = await run({ cars: [{ make: 'Honda', model: 'CR-V', year: 2021 }] });
    const [car] = data!.cars;
    expect(car.recalls).toBeUndefined();
    expect(car.crash).toBeUndefined();
    expect(Object.fromEntries(car.checks.map((c) => [c.source, c.state]))).toEqual({ use: 'ok', crash: 'missed', recalls: 'missed', reports: 'ok' });
    expect(out.content).toContain('NHTSA did not answer about crash tests.');
    expect(out.content).toContain('Recalls: could not check just now');
    expect(out.notice?.level).toBe('warn');
    expect(out.failed).toBeUndefined();
  });
  it('says so when nobody answered', async () => {
    agencies({ 'gov/': 'down' });
    const { out, data } = await run({ cars: [{ make: 'Honda', model: 'CR-V', year: 2021 }] });
    expect(out).toMatchObject({ failed: true, summary: 'None of the agencies answered' });
    expect(data!.cars[0].checks.every((c) => c.state === 'missed')).toBe(true);
    expect(data!.prices.missed).toHaveLength(1);
  });
  it('reads a wrong shape as no answer', async () => {
    agencies({ '/complaints/': { body: '<html>busy</html>' }, '/fuelprices': { body: { x: 1 } } });
    const { data } = await run({ cars: [{ make: 'Honda', model: 'CR-V', year: 2021 }] });
    expect(data!.cars[0].checks.find((c) => c.source === 'reports')!.state).toBe('missed');
    expect(data!.cars[0].years.every((y) => y.state === 'missed')).toBe(true);
    expect(data!.prices.fuel).toEqual({});
  });
  it('tells a car that is not listed from one that could not be checked', async () => {
    agencies();
    const { data, out } = await run({ cars: [{ make: 'Honda', model: 'Zephyrette', year: 2021 }] });
    expect(data!.cars[0].checks[0]).toEqual({ source: 'use', state: 'none', names: ['Accord', 'CR-V AWD', 'CR-V FWD', 'CR-V Hybrid AWD'] });
    expect(out.content).toContain('Official names for 2021 Honda: Accord');
    expect(out.content).toContain('FuelEconomy.gov lists no 2021 Honda Zephyrette.');
  });
  it('a year the agency turns the name down for is a year it is not listed', async () => {
    agencies({ 'modelYear=2019&': { status: 400, body: { message: 'x' } }, 'complaintsByVehicle?make=HONDA&model=CR-V&modelYear=2019': { status: 400 } });
    const { data } = await run(structuredClone(TWO));
    expect(data!.cars[0].years.find((y) => y.year === 2019)!.state).toBe('none');
    expect(data!.cars[0].years.find((y) => y.year === 2020)!.state).toBe('ok');
  });

  it('works for someone outside the US, with their own prices', async () => {
    agencies();
    const { data, out } = await run({ cars: [{ make: 'Honda', model: 'CR-V', year: 2021 }, 'Dacia Duster 2021'], fuel_price: 1.8, miles_per_year: 8000 }, { location: { country: 'DE' } });
    expect(data).toMatchObject({ outside: 'Germany', place: 'DE', prices: { fuel: {} }, driving: { miles: 8000 } });
    expect(data!.driving.fuel).toBeCloseTo(6.81, 2);
    expect(data!.cars[1]).toMatchObject({ make: '', model: 'Dacia Duster', year: 2021, years: [] });
    expect(out.content).toContain('They are in Germany.');
  });
  it('asks which make when it cannot tell, and which car when nothing was said', async () => {
    agencies();
    expect((await run({ cars: ['Zephyrette 2020'] })).out).toMatchObject({ failure: 'input', content: expect.stringContaining('Which make') });
    expect((await run({})).out).toMatchObject({ failure: 'input' });
  });
  it('takes the figures the person gave, inside what they can be', async () => {
    agencies();
    const { data } = await run({ ...structuredClone(TWO), miles_per_year: '9,000', city_percent: 80, fuel_price: '$3.50', power_price: 900 });
    expect(data!.driving).toEqual({ miles: 9000, city: 0.8, fuel: 3.5 });
  });
  it('ends when the person stops', async () => {
    agencies({ 'gov/': 'hang' });
    const stop = new AbortController();
    const work = makeCarTool().execute(structuredClone(TWO), stop.signal);
    setTimeout(() => stop.abort(), 20);
    await expect(work).rejects.toBeTruthy();
  });
});
