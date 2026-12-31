import { describe, expect, it } from 'vitest';
import { bodiesOf, bodyWords, carKey, carName, matchNames, niceModel, pickVersion, readCar, readYear, safetyMake, shortNames, traitsOf } from './names.js';

const NOW = new Date('2026-12-30T12:00:00Z');
const read = (raw: unknown) => readCar(raw, NOW);
/** The names that fit, in order. */
const fits = (asked: string, known: string[]) => matchNames(read(asked)!, known).map((m) => m.name);

describe('what was said', () => {
  it.each([
    ['2021 Honda CR-V', { make: 'Honda', model: 'CR-V', year: 2021 }],
    ['honda crv 2021', { make: 'Honda', model: 'crv', year: 2021 }],
    ['2021 Honda CR-V Hybrid AWD', { make: 'Honda', model: 'CR-V', year: 2021, version: 'Hybrid AWD' }],
    ['Chevy Silverado 1500 crew cab', { make: 'Chevrolet', model: 'Silverado 1500', version: 'crew cab' }],
    ['VW ID.4', { make: 'Volkswagen', model: 'ID.4' }],
    ['Land Rover Range Rover Sport 2020', { make: 'Land Rover', model: 'Range Rover Sport', year: 2020 }],
    ['2019 Ram 1500', { make: 'Ram', model: '1500', year: 2019 }],
    ['2008 Dodge Ram 1500', { make: 'Dodge', model: 'Ram 1500', year: 2008 }],
    ['Tesla Model 3 Long Range', { make: 'Tesla', model: 'Model 3', version: 'Long Range' }],
    ['Mini Cooper S', { make: 'MINI', model: 'Cooper S' }],
    ['Toyota Prius Prime', { make: 'Toyota', model: 'Prius Prime' }],
    ['RAV4 hybrid', { make: 'Toyota', model: 'RAV4', version: 'hybrid' }],
    ['Mercedes C-Class', { make: 'Mercedes-Benz', model: 'C-Class' }]
  ])('%s', (text, want) => expect(read(text)).toEqual(want));

  it('keeps what the caller put in its own place', () => {
    expect(read({ make: 'hyundai', model: 'Genesis Coupe', year: '2013' })).toEqual({ make: 'Hyundai', model: 'Genesis', year: 2013, version: 'Coupe' });
    expect(read({ make: 'Ford', model: 'Ford F-150', year: 2020, version: '3.5L EcoBoost' })).toEqual({ make: 'Ford', model: 'F-150', year: 2020, version: '3.5L EcoBoost' });
  });
  it('has no car in nothing, and no make for a name it does not know', () => {
    expect(read('')).toBeNull();
    expect(read('2021')).toBeNull();
    expect(read({ make: 'Honda' })).toBeNull();
    expect(read('Zephyrette 2020')).toEqual({ model: 'Zephyrette', year: 2020 });
  });
  it('takes only a year a car can have', () => {
    expect([readYear(1983, NOW), readYear(1984, NOW), readYear(2027, NOW), readYear(2028, NOW), readYear('2020', NOW), readYear('20', NOW)]).toEqual([undefined, 1984, 2027, undefined, 2020, undefined]);
  });
  it('drops anything that is not a name', () => expect(read('2020 Honda Civic <script>"`{}')!.model).not.toMatch(/[<>"`{}]/));
});

describe('the names of FuelEconomy.gov', () => {
  it('finds the versions of a plain name and leaves the other cars out', () => {
    expect(fits('Honda CR-V', ['Accord', 'CR-V AWD', 'CR-V FWD', 'CR-V Hybrid AWD', 'HR-V AWD'])).toEqual(['CR-V AWD', 'CR-V FWD', 'CR-V Hybrid AWD']);
    expect(fits('Toyota Corolla', ['Corolla', 'Corolla Cross AWD', 'Corolla Hatchback', 'Corolla Hybrid', 'GR Corolla'])).toEqual(['Corolla', 'Corolla Hatchback', 'Corolla Hybrid']);
    expect(fits('Nissan Rogue', ['Rogue AWD', 'Rogue Sport AWD'])).toEqual(['Rogue AWD']);
    expect(fits('Nissan Rogue Sport', ['Rogue AWD', 'Rogue Sport AWD'])).toEqual(['Rogue Sport AWD']);
    expect(fits('Jeep Cherokee', ['Cherokee 4WD', 'Grand Cherokee 4WD'])).toEqual(['Cherokee 4WD']);
    expect(fits('Ford Mustang', ['Mustang', 'Mustang Mach-E RWD', 'Mustang Convertible'])).toEqual(['Mustang', 'Mustang Convertible']);
    expect(fits('Hyundai Santa Fe', ['Santa Fe FWD', 'Santa Fe Sport FWD', 'Santa Fe XL AWD'])).toEqual(['Santa Fe FWD']);
    expect(fits('Toyota Prius', ['Prius', 'Prius Eco', 'Prius c', 'Prius Prime', 'Prius v'])).toEqual(['Prius', 'Prius Eco']);
  });
  it('knows the spellings that only look different', () => {
    expect(fits('Ford F-150', ['F150 Pickup 2WD', 'F150 Pickup 4WD', 'F-150 Lightning 4WD', 'F150 RAPTOR 4WD', 'Transit T150 Wagon'])).toEqual(['F150 Pickup 2WD', 'F150 Pickup 4WD']);
    expect(fits('Mazda Mazda3', ['3 4-Door 2WD', '3 5-Door 2WD', 'CX-3 2WD', 'CX-30 4WD', 'MX-5'])).toEqual(['3 4-Door 2WD', '3 5-Door 2WD']);
    expect(fits('Mazda 3', ['3 4-Door 2WD', 'CX-3 2WD'])).toEqual(['3 4-Door 2WD']);
    expect(fits('Chevrolet Silverado 1500', ['Silverado 2WD', 'Silverado 4WD', 'Silverado EV', 'Colorado 2WD'])).toEqual(['Silverado 2WD', 'Silverado 4WD']);
    expect(fits('Chevrolet Suburban', ['Suburban C1500 2WD', 'Suburban K1500 4WD', 'Tahoe C1500 2WD'])).toEqual(['Suburban C1500 2WD', 'Suburban K1500 4WD']);
    expect(fits('Chrysler Town & Country', ['Town and Country', '300'])).toEqual(['Town and Country']);
    expect(fits('Tesla Model Y', ['Model 3 RWD', 'Model Y Long Range AWD', 'Model Y Performance AWD'])).toEqual(['Model Y Performance AWD', 'Model Y Long Range AWD']);
    expect(fits('VW ID4', ['ID.4', 'ID.4 AWD Pro S', 'ID.Buzz'])).toEqual(['ID.4', 'ID.4 AWD Pro S']);
  });
  it('reads a line as its cars', () => {
    expect(fits('BMW 3 Series', ['330e Sedan', '330i Sedan', '330i xDrive Sedan', '430i Coupe', 'M3 Sedan', 'M340i Sedan', 'X3 xDrive30i'])).toEqual(['330e Sedan', '330i Sedan', 'M340i Sedan', '330i xDrive Sedan']);
    expect(fits('Mercedes C-Class', ['AMG C43 4matic', 'C300', 'C300 4matic', 'CLA250', 'E350'])).toEqual(['C300', 'C300 4matic', 'AMG C43 4matic']);
    expect(fits('Lexus RX', ['NX 300', 'RX 350', 'RX 350 AWD', 'RX 450h AWD', 'RC 350'])).toEqual(['RX 350', 'RX 350 AWD', 'RX 450h AWD']);
  });
  it('takes nothing when the car is not there', () => {
    expect(fits('Chevrolet Silverado 2500', ['Silverado 2WD', 'Silverado 4WD'])).toEqual([]);
    expect(fits('Ford F-250', ['F150 Pickup 2WD'])).toEqual([]);
    expect(fits('Toyota Prius c', ['Prius', 'Prius Prime'])).toEqual([]);
    expect(fits('Tesla Model S', ['Model 3 RWD', 'Model Y AWD'])).toEqual([]);
    expect(fits('Toyota Grand Highlander', ['Highlander AWD'])).toEqual([]);
    expect(fits('Honda Civic', [])).toEqual([]);
  });
});

describe('the names of the safety agency', () => {
  it('meets the same car under its own spelling', () => {
    expect(fits('Ford F150', ['F-150', 'F-250', 'F-150 LIGHTNING'])).toEqual(['F-150']);
    expect(fits('Mazda 3', ['MAZDA3', 'MAZDA6', 'CX-3'])).toEqual(['MAZDA3']);
    expect(fits('BMW 330i', ['3 SERIES', '4 SERIES', 'X3'])).toEqual(['3 SERIES']);
    expect(fits('Mercedes C300', ['C-CLASS', 'CLA', 'E-CLASS'])).toEqual(['C-CLASS']);
    expect(fits('Lexus RX 350', ['RX', 'NX'])).toEqual(['RX']);
    expect(fits('Chevrolet Silverado 2500', ['SILVERADO 1500', 'SILVERADO 2500HD'])).toEqual(['SILVERADO 2500HD']);
    expect(fits('Ram 1500', ['1500', '2500', 'PROMASTER'])).toEqual(['1500']);
    expect(fits('Mercedes GLC 300', ['GLC', 'GLE', 'GLB'])).toEqual(['GLC']);
  });
  it('shortens a name that says more than the agency does, and never into another car', () => {
    expect(fits('Honda Civic EX', ['CIVIC', 'CIVIC TYPE R'])).toEqual(['CIVIC']);
    expect(fits('Nissan Rogue Sport', ['ROGUE'])).toEqual([]);
    expect(fits('Jeep Grand Cherokee', ['CHEROKEE'])).toEqual([]);
  });
  it('writes the make its way', () => expect([safetyMake('Mercedes-Benz'), safetyMake('McLaren Automotive')]).toEqual(['MERCEDES-BENZ', 'MCLAREN']));
});

describe('which version', () => {
  const crv = ['CR-V AWD', 'CR-V FWD', 'CR-V Hybrid AWD'];
  it('is the one that was asked for', () => {
    expect(pickVersion('hybrid', crv, String)).toBe('CR-V Hybrid AWD');
    expect(pickVersion('AWD', crv, String)).toBe('CR-V AWD');
    expect(pickVersion('front wheel drive', crv, String)).toBe('CR-V FWD');
    expect(pickVersion('3.5 L', ['Auto (S10), 6 cyl, 2.7 L, Turbo', 'Auto (S10), 6 cyl, 3.5 L, Turbo'], String)).toBe('Auto (S10), 6 cyl, 3.5 L, Turbo');
  });
  it('is the body that was asked for, however the agency writes it', () => {
    const cabs = ['2021 Ford F-150 PU/RC RWD', '2021 Ford F-150 SUPER CAB PU/EC 4WD', '2021 Ford F-150 SUPERCREW PU/CC 4WD'];
    expect(pickVersion('SuperCrew', cabs, String)).toBe(cabs[2]);
    expect(pickVersion('Super Crew 4x4', cabs, String)).toBe(cabs[2]);
    expect(pickVersion('regular cab', cabs, String)).toBe(cabs[0]);
    const civic = ['2017 Honda Civic 2 DR FWD', '2017 Honda Civic 4 DR FWD', '2017 Honda Civic 5 HB FWD'];
    expect(['hatchback', 'sedan', 'coupe'].map((b) => pickVersion(b, civic, String))).toEqual([civic[2], civic[1], civic[0]]);
    expect(pickVersion('sedan', ['Civic 5Dr', 'Civic 4Dr'], String)).toBe('Civic 4Dr');
    expect([bodiesOf('TACOMA DOUBLE CAB PU/CC'), bodiesOf('CR-V SUV AWD'), bodiesOf(undefined)]).toEqual([['double cab', 'crew cab'], [], []]);
    expect([bodyWords('2012 Jeep Wrangler 4 DR SUV'), bodyWords('F-150 PU/RC'), bodyWords('Civic 5 HB')]).toEqual(['four-door', 'regular cab', 'hatchback']);
  });
  it('is never the hybrid, the diesel or the one with a plug when nobody said so', () => {
    expect(pickVersion(undefined, ['CR-V Hybrid AWD', 'CR-V AWD'], String)).toBe('CR-V AWD');
    expect(pickVersion('', ['Escape FWD PHEV', 'Escape FWD HEV', 'Escape FWD'], String)).toBe('Escape FWD');
    expect(pickVersion('hybrid', ['Escape FWD PHEV', 'Escape FWD HEV', 'Escape FWD'], String)).toBe('Escape FWD HEV');
    expect(pickVersion('plug-in', ['Escape FWD PHEV', 'Escape FWD HEV'], String)).toBe('Escape FWD PHEV');
  });
  it('has none among none', () => expect(pickVersion('awd', [], String)).toBeUndefined());
  it('reads the traits', () => expect([...traitsOf('RAV4 Plug-in Hybrid e-AWD')]).toEqual(['awd', 'phev']));
});

describe('how it reads', () => {
  it('is written as people write it', () => {
    expect(['crv', 'GRAND CHEROKEE', 'rav4', 'MODEL Y', 'f-150', '330i', 'MAZDA3', 'CR-V'].map(niceModel)).toEqual(['CR-V', 'Grand Cherokee', 'RAV4', 'Model Y', 'F-150', '330i', 'MAZDA3', 'CR-V']);
    expect(carName({ make: 'McLaren Automotive', model: 'GT', year: 2021 })).toBe('2021 McLaren GT');
  });
  it('is short, and never the same twice', () => {
    expect(shortNames([{ make: 'Honda', model: 'CR-V', year: 2021 }, { make: 'Toyota', model: 'RAV4', year: 2021 }])).toEqual(['CR-V', 'RAV4']);
    expect(shortNames([{ make: 'Honda', model: 'CR-V', year: 2019 }, { make: 'Honda', model: 'CR-V', year: 2021 }])).toEqual(['2019 CR-V', '2021 CR-V']);
    expect(shortNames([{ make: 'Honda', model: 'CR-V', year: 2021 }, { make: 'Honda', model: 'CR-V', year: 2021, version: 'hybrid' }])).toEqual(['CR-V', 'CR-V hybrid']);
    expect(new Set(shortNames([{ model: 'A' }, { model: 'A' }])).size).toBe(2);
  });
  it('has one key however it is typed', () => expect(carKey({ make: 'Honda', model: 'CR-V', year: 2021 })).toBe(carKey({ make: 'honda', model: 'crv', year: 2021 })));
});
