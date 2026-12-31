// Made-up cars for the gallery: no real make, model, rating, recall or report. The links go to the agencies' own front
// pages, because a made-up car has none. The driving set here stays in this page.
import React, { useMemo, useRef, useState } from 'react';
import type { CarChooserArtifact, CarItem, CarReport, CarYear } from '../../../apiTypes';
import type { Dataset, DatasetKind } from '../../../shared/board/data/types';
import { carKey } from '../../../shared/cars/names';
import { CarChooserCard } from '../artifacts/CarChooserCard';
import { DatasetPreviewContext, type DatasetPreview } from '../board/data/parts';

const checkedAt = new Date(Date.now() - 6 * 60_000).toISOString();
const YEAR = new Date().getFullYear() - 2;
const day = (back: number): string => new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10);
const EPA = 'https://www.fueleconomy.gov/';
const NHTSA = 'https://www.nhtsa.gov/';

/** A drawn car, side on, where the agency's photo of a real one would be. */
const drawing = (body: string, roof: string): string =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 110"><rect width="240" height="110" fill="#fff"/><ellipse cx="120" cy="92" rx="104" ry="5" fill="#000" opacity=".1"/><path d="M14 78c-3-14 1-24 14-28l34-6 ${roof} 26 6c12 3 16 12 14 28l-4 6H20z" fill="${body}"/><path d="M68 45l22-18h28v18zM124 27h24c10 3 18 9 25 18h-49z" fill="#dfe5e8"/><path d="M16 66h210" stroke="#000" stroke-opacity=".14" stroke-width="1.5"/><g fill="#24282b"><circle cx="58" cy="82" r="16"/><circle cx="184" cy="82" r="16"/></g><g fill="#c9ced1"><circle cx="58" cy="82" r="8"/><circle cx="184" cy="82" r="8"/></g></svg>`)}`;

const report = (id: string, parts: string[], text: string, back: number, more: Partial<CarReport> = {}): CarReport => ({ id, parts, text, date: day(back), url: NHTSA, ...more });
/** [years back from the car's own, total, parts, reports] */
type Row = [number, number, Record<string, number>, CarReport[]?];
const years = (rows: Row[], own = YEAR): CarYear[] =>
  rows.map(([back, total, parts, reports = []]): CarYear => ({ year: own - back, state: 'ok', total, parts, crashes: Math.round(total / 60), fires: Math.round(total / 190), hurt: Math.round(total / 90), reports })).sort((a, b) => a.year - b.year);

const car = (make: string, model: string, version: string | undefined, rest: Omit<CarItem, 'id' | 'make' | 'model' | 'year' | 'version' | 'checks'> & { year?: number; checks?: CarItem['checks'] }): CarItem => {
  const year = rest.year ?? YEAR;
  return { ...rest, make, model, year, ...(version ? { version } : {}), id: carKey({ make, model, year, ...(version ? { version } : {}) }), checks: rest.checks ?? (['use', 'crash', 'recalls', 'reports'] as const).map((source) => ({ source, state: 'ok' })) };
};

const PILGRIM = car('Aurelo', 'Pilgrim', undefined, {
  use: { id: '1', version: 'Pilgrim FWD, Auto (S8), 4 cyl, 2.0 L', url: EPA, fuel: 'regular', fuelName: 'Regular Gasoline', mpg: { city: 27, highway: 34, combined: 30 }, range: 396, size: 'Small Sport Utility Vehicle 2WD' },
  versions: [{ id: '1', name: 'Pilgrim FWD, Auto (S8), 4 cyl, 2.0 L' }, { id: '2', name: 'Pilgrim AWD, Auto (S8), 4 cyl, 2.0 L, Turbo' }],
  crash: { id: '1', name: `${YEAR} Aurelo Pilgrim SUV FWD`, url: NHTSA, overall: 5, front: 4, side: 5, rollover: 4, rolloverRisk: 17.4, seats: [{ label: 'Front, driver', stars: 5 }, { label: 'Front, passenger', stars: 4 }, { label: 'Side, driver', stars: 5 }, { label: 'Side, back seat', stars: 5 }], aids: [{ label: 'Forward collision warning', fit: 'standard' }, { label: 'Lane departure warning', fit: 'optional' }], photo: drawing('#8d9ba3', 'L88 24c18-4 44-4 60 0l28 20') },
  recalls: [
    { id: 'a', number: '00V-101', date: day(170), title: 'Fuel system, gasoline: delivery, fuel pump', url: NHTSA, hazard: 'A fuel pump that fails can stop the engine while driving, which raises the risk of a crash.' },
    { id: 'b', number: '00V-102', date: day(410), title: 'Back over prevention: rearview camera', url: NHTSA, hazard: 'The picture may not show when the car is in reverse.' }
  ],
  years: years([
    [7, 96, { engine: 22, electrical: 31, brakes: 12, transmission: 18, airbags: 6, steering: 5, other: 14 }],
    [6, 118, { engine: 30, electrical: 35, brakes: 14, transmission: 21, airbags: 7, steering: 9, other: 15 }],
    [5, 402, { engine: 214, electrical: 68, brakes: 24, transmission: 52, airbags: 11, steering: 14, other: 38 }, [
      report('r1', ['engine'], 'The engine lost power on the highway at 65 mph with no warning. The dealer found fuel mixed into the oil and said it was normal for this engine. It happened again two weeks later with my family in the car.', 400),
      report('r2', ['engine', 'electrical'], 'Oil level keeps rising and the cabin smells of fuel in winter. Three visits to the dealer and no fix.', 612),
      report('r3', ['electrical'], 'All the warning lights came on at once and the car would not start in a parking lot.', 230)
    ]],
    [4, 331, { engine: 171, electrical: 59, brakes: 29, transmission: 37, airbags: 9, steering: 12, other: 27 }, [report('r4', ['engine'], 'Lost power while joining the freeway. A truck had to brake hard behind me.', 520, { crash: true })]],
    [3, 104, { engine: 26, electrical: 37, brakes: 17, transmission: 12, airbags: 4, steering: 8, other: 11 }],
    [2, 71, { engine: 14, electrical: 24, brakes: 15, transmission: 7, airbags: 3, steering: 6, other: 9 }],
    [1, 52, { engine: 9, electrical: 16, brakes: 13, transmission: 5, airbags: 2, steering: 6, other: 6 }],
    [0, 24, { engine: 4, electrical: 9, brakes: 7, transmission: 1, airbags: 1, steering: 2, other: 3 }, [report('r5', ['brakes'], 'The brakes grab by themselves at low speed when nothing is in front of the car. It has happened four times on the same street.', 60), report('r6', ['electrical'], 'The center screen goes black while driving and comes back after a restart.', 95)]]
  ])
});
const LINDEN = car('Castra', 'Linden', 'Hybrid', {
  use: { id: '3', version: 'Linden Hybrid AWD, Auto (AV-S6), 4 cyl, 2.5 L', url: EPA, fuel: 'regular', fuelName: 'Regular Gasoline', mpg: { city: 41, highway: 38, combined: 40 }, range: 580, size: 'Small Sport Utility Vehicle 4WD' },
  crash: { id: '3', name: `${YEAR} Castra Linden Hybrid SUV AWD`, url: NHTSA, overall: 5, front: 5, side: 5, rollover: 4, rolloverRisk: 16.9, seats: [{ label: 'Front, driver', stars: 5 }, { label: 'Front, passenger', stars: 5 }], aids: [{ label: 'Forward collision warning', fit: 'standard' }], photo: drawing('#a9736a', 'L92 26c18-5 42-5 58 0l22 18') },
  recalls: [{ id: 'c', number: '00V-201', date: day(95), title: 'Seat belts: front: retractor', url: NHTSA, hazard: 'The belt may not hold a person in a crash.' }],
  years: years([
    [7, 44, { engine: 8, electrical: 11, brakes: 9, hybrid: 7, other: 9 }], [6, 49, { engine: 9, electrical: 12, brakes: 10, hybrid: 8, other: 10 }], [5, 131, { engine: 12, electrical: 24, brakes: 16, hybrid: 71, other: 14 }, [report('r7', ['hybrid'], 'The hybrid system warning came on after rain and the car went into limp mode. The dealer replaced a cable under the car.', 300)]],
    [4, 52, { engine: 8, electrical: 14, brakes: 12, hybrid: 10, other: 9 }], [3, 40, { engine: 5, electrical: 12, brakes: 11, hybrid: 4, other: 9 }], [2, 31, { engine: 3, electrical: 9, brakes: 9, hybrid: 3, other: 7 }], [1, 20, { engine: 2, electrical: 7, brakes: 6, hybrid: 1, other: 5 }], [0, 9, { electrical: 4, brakes: 3, other: 2 }]
  ])
});
const ARC = car('Novane', 'Arc', undefined, {
  use: { id: '4', version: 'Arc Long Range AWD, Auto (A1)', url: EPA, fuelName: 'Electricity', kwh: { city: 25, highway: 31, combined: 28 }, range: 310, size: 'Small Station Wagons' },
  recalls: [{ id: 'd', number: '00V-301', date: day(40), title: 'Electrical system: propulsion battery', url: NHTSA, hazard: 'A battery cell can overheat while charging, which raises the risk of a fire.', urgent: 'Park it outside and away from buildings until it is fixed.' }],
  years: years([[2, 88, { electrical: 41, assist: 27, brakes: 8, body: 14, other: 11 }], [1, 63, { electrical: 28, assist: 19, brakes: 7, body: 9, other: 8 }], [0, 30, { electrical: 14, assist: 9, brakes: 3, body: 5, other: 4 }, [report('r8', ['electrical'], 'It would not charge on a cold morning and showed three errors. The dealer kept it for nine days.', 44)]]]),
  checks: [{ source: 'use', state: 'ok' }, { source: 'crash', state: 'none' }, { source: 'recalls', state: 'ok' }, { source: 'reports', state: 'ok' }]
});

const PRICES: CarChooserArtifact['prices'] = {
  fuel: { regular: 3.18, midgrade: 3.68, premium: 4.02, diesel: 3.71 }, fuelFrom: { source: 'FuelEconomy.gov', url: EPA, place: 'US average' },
  power: 0.172, powerFrom: { source: 'U.S. Energy Information Administration', url: 'https://www.eia.gov/', place: 'US average for homes' }
};
const sample = (id: string, cars: CarItem[], more: Partial<CarChooserArtifact> = {}): CarChooserArtifact => ({ id: `sample-${id}`, cars, driving: {}, prices: PRICES, checkedAt, ...more });
const missing = (c: CarItem, ...gone: CarItem['checks'][number]['source'][]): CarItem => ({
  ...c, ...(gone.includes('use') ? { use: undefined, versions: undefined } : {}), ...(gone.includes('crash') ? { crash: undefined } : {}), ...(gone.includes('recalls') ? { recalls: undefined } : {}),
  years: gone.includes('reports') ? c.years.map((y) => ({ ...y, state: 'missed', total: 0, parts: {}, crashes: 0, fires: 0, hurt: 0, reports: [] })) : c.years,
  checks: c.checks.map((k) => (gone.includes(k.source) ? { ...k, state: 'missed', why: 'no answer in time' } : k))
});

export const CAR_SAMPLES = {
  three: sample('three', [PILGRIM, LINDEN, ARC]),
  two: sample('two', [PILGRIM, LINDEN], { driving: { miles: 14_000, city: 0.7 } }),
  one: sample('one', [PILGRIM]),
  half: sample('half', [missing(PILGRIM, 'reports', 'crash'), missing(LINDEN, 'recalls')], { prices: { fuel: PRICES.fuel, fuelFrom: PRICES.fuelFrom } }),
  down: sample('down', [missing(PILGRIM, 'use', 'crash', 'recalls', 'reports')], { prices: { fuel: {}, missed: ['FuelEconomy.gov did not answer about fuel prices.'] } }),
  abroad: sample('abroad', [
    PILGRIM,
    car('Orla', 'Brisk', '1.2', { recalls: [], years: [], checks: (['use', 'crash', 'recalls', 'reports'] as const).map((source) => ({ source, state: 'none' })) })
  ], { outside: 'Ireland', place: 'IE', money: 'EUR', prices: { fuel: {} } }),
  none: sample('none', [], { note: 'No car was found under “Aurelo Pilgrimm”. Check the spelling, or give the year too.' })
} satisfies Record<string, CarChooserArtifact>;

/** The card with a sample driving of its own around it. */
export const CarSample: React.FC<{ data: CarChooserArtifact }> = ({ data }) => {
  const [rows, setRows] = useState<unknown>(null);
  const latest = useRef(rows);
  latest.current = rows;
  const preview = useMemo<DatasetPreview>(
    () => ({
      read: (kind: DatasetKind) => (kind === 'driving' && latest.current ? ({ id: 'sample', kind, title: 'My driving', rev: 1, updatedAt: checkedAt, data: latest.current } as Dataset) : null),
      write: (_kind, next) => { latest.current = next; setRows(next); }
    }),
    // A new object for new rows, so every reader of the context sees them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows]
  );
  return <DatasetPreviewContext.Provider value={preview}><CarChooserCard data={data} /></DatasetPreviewContext.Provider>;
};

export const CAR_DEMOS: { title: string; type: string; category: 'Travel & life'; state?: true; node: React.ReactNode }[] = [
  { title: 'Car chooser (your miles and prices · which is cheapest and when it changes · years to avoid)', type: 'car_chooser', category: 'Travel & life', node: <CarSample data={CAR_SAMPLES.three} /> },
  { title: 'Car chooser · two cars, one a hybrid', type: 'car_chooser', category: 'Travel & life', state: true, node: <CarSample data={CAR_SAMPLES.two} /> },
  { title: 'Car chooser · one car: which years to avoid', type: 'car_chooser', category: 'Travel & life', state: true, node: <CarSample data={CAR_SAMPLES.one} /> },
  { title: 'Car chooser · an agency did not answer', type: 'car_chooser', category: 'Travel & life', state: true, node: <CarSample data={CAR_SAMPLES.half} /> },
  { title: 'Car chooser · nothing answered', type: 'car_chooser', category: 'Travel & life', state: true, node: <CarSample data={CAR_SAMPLES.down} /> },
  { title: 'Car chooser · outside the US, with prices you type', type: 'car_chooser', category: 'Travel & life', state: true, node: <CarSample data={CAR_SAMPLES.abroad} /> },
  { title: 'Car chooser · no such car', type: 'car_chooser', category: 'Travel & life', state: true, node: <CarSample data={CAR_SAMPLES.none} /> }
];
